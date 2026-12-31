// Pipelined text-to-speech: split a reply into sentences, synthesize the next while the current
// plays, and fall back to the device voice if a server voice fails mid-reply.
import { ref, watch, type Ref } from 'vue'
import { moltis } from '~/core/rpc'
import { deviceSpeechSupported, speakOnDevice } from '~/utils/speech'
import { VoiceFailover, ttsAttempts, type RawVoiceProvider, type VoiceProvider } from '~/utils/voice-chain'
import { nextCompleteSpeechChunk, splitSpeechChunks, SPEECH_MAX_CHARS } from '~/utils/speech-stream'

interface ConvertResult { audio?: string; mimeType?: string; content_type?: string }

// A silent WAV played on unlock: Safari only lets an Audio element start after a gesture.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='

export type SpeechStatus = 'played' | 'blocked' | 'stopped' | 'failed' | 'empty'

export interface SpeechResult {
  status: SpeechStatus
  /** True when the device voice spoke any part of the reply. */
  usedDevice?: boolean
  /** True when the device voice was attempted (and may have failed). */
  triedDevice?: boolean
  error?: unknown
}

export interface SpeechCallHooks {
  /** First audio (server or device) is about to play. */
  onStart?: () => void
  /** All enqueued chunks finished playing naturally. */
  onEnd?: () => void
  /** The browser refused playback without a gesture. */
  onBlocked?: () => void
  /** Provider failover advanced to another provider. */
  onFallback?: (provider: VoiceProvider) => void
  /** Playback switched to the device voice. */
  onDevice?: () => void
}

export interface SpeechCallOptions {
  hooks?: SpeechCallHooks
  /** Ordered providers; defaults to the server list + on-device. */
  chain?: () => Promise<VoiceProvider[]>
}

export interface SpeechPlayer {
  readonly playing: Ref<boolean>
  /** Must be called synchronously from a user gesture. */
  unlock(): void
  speakChunks(text: string, opts?: SpeechCallOptions): Promise<SpeechResult>
  speakWhileStreaming(getText: () => string, isDone: () => boolean, opts?: SpeechCallOptions): Promise<SpeechResult>
  stop(): void
  dispose(): void
}

interface SynthOk { kind: 'audio'; audio: string; mime: string }
interface SynthDevice { kind: 'device' }
interface SynthError { kind: 'error'; error: unknown }
type Synth = SynthOk | SynthDevice | SynthError

interface Session {
  gen: number
  chunks: string[]
  closed: boolean
  synthIndex: number
  playIndex: number
  synthBusy: boolean
  playBusy: boolean
  ready: Map<number, Synth>
  started: boolean
  deviceMode: boolean
  triedDevice: boolean
  failover: VoiceFailover | null
  provider: VoiceProvider | null
  lastError: unknown
  chain?: () => Promise<VoiceProvider[]>
  hooks: SpeechCallHooks
  stopWatch: (() => void) | null
  resolve: (result: SpeechResult) => void
  settled: boolean
}

function decodeAudio(b64: string, mime: string): Blob {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '=')
  const bytes = Uint8Array.from(atob(normalized), (c) => c.charCodeAt(0))
  return new Blob([bytes], { type: mime })
}

function playbackBlocked(e: unknown): boolean {
  const name = (e as { name?: string } | null)?.name
  return name === 'NotAllowedError' || name === 'SecurityError' || /not allowed|autoplay|gesture/i.test(String(e))
}

async function defaultChain(): Promise<VoiceProvider[]> {
  let raw: RawVoiceProvider[] = []
  if (typeof window !== 'undefined' && moltis.state.status === 'connected') {
    try {
      const all = await moltis.rpc<{ tts?: RawVoiceProvider[] }>('voice.providers.all', {}, 15_000)
      raw = all?.tts?.length ? all.tts : ((await moltis.rpc<RawVoiceProvider[]>('tts.providers', {}, 15_000).catch(() => [])) ?? [])
    } catch { raw = [] }
  }
  return ttsAttempts(raw)
}

export function createSpeechPlayer(): SpeechPlayer {
  const playing = ref(false)
  let el: HTMLAudioElement | null = null
  let generation = 0
  let session: Session | null = null
  let currentUrl: string | null = null
  let audioStop: (() => void) | null = null
  let deviceSpeaking = false

  function ensureElement(): HTMLAudioElement {
    if (!el) {
      el = new Audio()
      el.preload = 'auto'
      el.style.display = 'none'
      if (typeof document !== 'undefined' && document.body) document.body.append(el)
    }
    return el
  }

  function stopAudio() {
    const a = el
    if (a) {
      a.onended = null
      a.onerror = null
      a.pause()
      a.removeAttribute('src')
      a.load()
    }
    if (currentUrl) {
      URL.revokeObjectURL(currentUrl)
      currentUrl = null
    }
    const stop = audioStop
    audioStop = null
    stop?.()
  }

  function settle(s: Session, result: SpeechResult) {
    if (s.settled) return
    s.settled = true
    s.stopWatch?.()
    s.stopWatch = null
    if (session === s) session = null
    if (!session) playing.value = false
    s.resolve(result)
  }

  function stop() {
    generation++
    if (session) settle(session, { status: 'stopped' })
    stopAudio()
    if (deviceSpeaking) {
      deviceSpeaking = false
      try { window.speechSynthesis?.cancel() } catch { /* no synth */ }
    }
    playing.value = false
  }

  function unlock() {
    if (typeof window === 'undefined') return
    stop()
    const a = ensureElement()
    a.volume = 0
    a.src = SILENCE
    void a.play().catch(() => {})
  }

  function createSession(opts: SpeechCallOptions): { s: Session; promise: Promise<SpeechResult> } {
    stop()
    const gen = ++generation
    const { promise, resolve } = Promise.withResolvers<SpeechResult>()
    const s: Session = {
      gen, chunks: [], closed: false, synthIndex: 0, playIndex: 0, synthBusy: false, playBusy: false,
      ready: new Map(), started: false, deviceMode: false, triedDevice: false, failover: null, provider: null,
      lastError: undefined, chain: opts.chain, hooks: opts.hooks ?? {}, stopWatch: null, resolve, settled: false,
    }
    session = s
    playing.value = true
    return { s, promise }
  }

  function finishFailed(s: Session, error: unknown) {
    if (s.settled || s.gen !== generation) return
    playing.value = false
    settle(s, { status: 'failed', error, triedDevice: s.triedDevice, usedDevice: s.triedDevice })
  }

  function finishPlayed(s: Session) {
    if (s.settled || s.gen !== generation) return
    playing.value = false
    s.hooks.onEnd?.()
    settle(s, { status: 'played', usedDevice: s.triedDevice })
  }

  function playAudio(audio: string, mime: string, gen: number): Promise<'ended' | 'failed' | 'blocked' | 'stopped'> {
    if (gen !== generation) return Promise.resolve('stopped')
    const a = ensureElement()
    if (currentUrl) {
      URL.revokeObjectURL(currentUrl)
      currentUrl = null
    }
    const url = URL.createObjectURL(decodeAudio(audio, mime))
    currentUrl = url
    a.volume = 1
    a.src = url
    const { promise, resolve } = Promise.withResolvers<'ended' | 'failed' | 'blocked' | 'stopped'>()
    let done = false
    const finish = (r: 'ended' | 'failed' | 'blocked' | 'stopped') => {
      if (done) return
      done = true
      a.onended = null
      a.onerror = null
      if (audioStop === stopSelf) audioStop = null
      if (currentUrl === url) {
        URL.revokeObjectURL(url)
        currentUrl = null
      }
      resolve(r)
    }
    const stopSelf = () => finish('stopped')
    audioStop = stopSelf
    a.onended = () => finish('ended')
    a.onerror = () => finish('failed')
    a.play().then(() => {}, (e) => finish(playbackBlocked(e) ? 'blocked' : 'failed'))
    return promise
  }

  async function synthesize(s: Session, chunk: string): Promise<Synth> {
    if (!s.failover) {
      const chain = await (s.chain ?? defaultChain)()
      if (s.settled || s.gen !== generation) return { kind: 'error', error: new Error('stopped') }
      s.failover = new VoiceFailover(chain)
      s.provider = s.failover.start()
    }
    let retriesAfterStart = 0
    while (s.provider) {
      if (s.settled || s.gen !== generation) return { kind: 'error', error: new Error('stopped') }
      if (s.provider.device) return { kind: 'device' }
      const provider = s.provider
      try {
        const params: Record<string, unknown> = { text: chunk }
        if (provider.id) params.provider = provider.id
        const res = await moltis.rpc<ConvertResult>('tts.convert', params, 120_000)
        if (s.settled || s.gen !== generation) return { kind: 'error', error: new Error('stopped') }
        if (!res?.audio) throw new Error('TTS returned no audio')
        return { kind: 'audio', audio: res.audio, mime: res.mimeType || res.content_type || 'audio/mpeg' }
      } catch (e) {
        s.lastError = e
        const next = s.failover.nextProvider(e)
        if (!next) return { kind: 'error', error: e }
        s.provider = next
        s.hooks.onFallback?.(next)
        if (next.device) return { kind: 'device' }
        if (s.started && ++retriesAfterStart > 1) {
          return deviceSpeechSupported() ? { kind: 'device' } : { kind: 'error', error: e }
        }
      }
    }
    return { kind: 'error', error: s.lastError }
  }

  function speakDeviceRemaining(s: Session, fromIndex: number) {
    if (s.settled || s.gen !== generation) return
    s.deviceMode = true
    s.triedDevice = true
    stopAudio()
    s.playBusy = false
    s.synthBusy = false
    s.playIndex = fromIndex
    s.synthIndex = Math.max(s.synthIndex, fromIndex)
    s.ready.clear()
    s.hooks.onDevice?.()
    pump(s)
  }

  async function flushDevice(s: Session) {
    if (s.settled || s.gen !== generation) return
    if (!s.closed || s.playBusy) return
    const rest = s.chunks.slice(s.playIndex).join(' ').trim()
    s.playIndex = s.chunks.length
    if (!rest) {
      if (s.started) finishPlayed(s)
      else settle(s, { status: 'empty' })
      return
    }
    if (!deviceSpeechSupported()) {
      finishFailed(s, s.lastError ?? new Error('This device has no built-in speech'))
      return
    }
    s.playBusy = true
    if (!s.started) {
      s.started = true
      s.hooks.onStart?.()
    }
    deviceSpeaking = true
    try {
      await speakOnDevice(rest)
      deviceSpeaking = false
      if (s.settled || s.gen !== generation) return
      s.playBusy = false
      finishPlayed(s)
    } catch (e) {
      deviceSpeaking = false
      if (s.settled || s.gen !== generation) return
      s.playBusy = false
      finishFailed(s, e)
    }
  }

  function handleSynthError(s: Session, error: unknown) {
    s.lastError = error
    if (s.started && deviceSpeechSupported()) {
      // Audio already began: never drop the end of the reply.
      speakDeviceRemaining(s, Math.max(s.playIndex, s.synthIndex - 1))
      return
    }
    finishFailed(s, error)
  }

  async function playResult(s: Session, index: number, synth: Synth) {
    if (s.settled || s.gen !== generation) return
    if (synth.kind === 'device') {
      s.playBusy = false
      speakDeviceRemaining(s, index)
      return
    }
    if (synth.kind === 'error') {
      s.playBusy = false
      handleSynthError(s, synth.error)
      return
    }
    if (!s.started) {
      s.started = true
      s.hooks.onStart?.()
    }
    const r = await playAudio(synth.audio, synth.mime, s.gen)
    if (s.settled || s.gen !== generation) return
    if (r === 'stopped') {
      s.playBusy = false
      return
    }
    if (r === 'blocked') {
      s.playBusy = false
      s.hooks.onBlocked?.()
      playing.value = false
      settle(s, { status: 'blocked' })
      return
    }
    if (r === 'failed') {
      s.playBusy = false
      if (deviceSpeechSupported()) speakDeviceRemaining(s, index)
      else finishFailed(s, s.lastError ?? new Error('audio playback failed'))
      return
    }
    s.playIndex = index + 1
    s.playBusy = false
    pump(s)
  }

  function pump(s: Session) {
    if (s.settled || s.gen !== generation) return
    if (s.deviceMode) {
      if (s.closed && !s.playBusy) void flushDevice(s)
      return
    }
    if (s.closed && s.synthIndex >= s.chunks.length && s.playIndex >= s.chunks.length && !s.synthBusy && !s.playBusy) {
      if (!s.started) {
        playing.value = false
        settle(s, { status: 'empty' })
      } else {
        finishPlayed(s)
      }
      return
    }
    if (!s.playBusy && s.ready.has(s.playIndex)) {
      const synth = s.ready.get(s.playIndex)!
      s.ready.delete(s.playIndex)
      s.playBusy = true
      void playResult(s, s.playIndex, synth)
    }
    // One-chunk lookahead: synthesize chunk N+1 while chunk N plays.
    if (!s.synthBusy && s.synthIndex < s.chunks.length && s.synthIndex - s.playIndex <= 1) {
      const i = s.synthIndex++
      s.synthBusy = true
      const chunk = s.chunks[i]!
      void synthesize(s, chunk).then((result) => {
        if (s.settled || s.gen !== generation) return
        s.synthBusy = false
        if (s.deviceMode) return
        if (result.kind === 'error') {
          handleSynthError(s, result.error)
          return
        }
        s.ready.set(i, result)
        pump(s)
      })
    }
  }

  function enqueue(s: Session, chunk: string) {
    if (s.settled || s.gen !== generation) return
    const text = chunk.trim()
    if (!text) return
    s.chunks.push(text)
    pump(s)
  }

  function speakChunks(text: string, opts: SpeechCallOptions = {}): Promise<SpeechResult> {
    const { s, promise } = createSession(opts)
    const chunks = splitSpeechChunks(text, SPEECH_MAX_CHARS)
    for (const chunk of chunks) s.chunks.push(chunk)
    s.closed = true
    pump(s)
    return promise
  }

  function speakWhileStreaming(getText: () => string, isDone: () => boolean, opts: SpeechCallOptions = {}): Promise<SpeechResult> {
    const { s, promise } = createSession(opts)
    let spokenPrefix = ''
    function scan(final: boolean) {
      if (s.settled) return
      const text = getText() || ''
      if (!text.trim()) {
        if (final) {
          s.closed = true
          pump(s)
        }
        return
      }
      let offset = spokenPrefix && text.startsWith(spokenPrefix) ? spokenPrefix.length : 0
      if (spokenPrefix && !text.startsWith(spokenPrefix)) spokenPrefix = ''
      for (let guard = 0; guard < 100; guard++) {
        const { chunk, nextOffset } = nextCompleteSpeechChunk(text, offset, SPEECH_MAX_CHARS, final)
        if (chunk) {
          enqueue(s, chunk)
          offset = nextOffset
          spokenPrefix = text.slice(0, offset)
          if (final && offset >= text.length) break
        } else {
          if (nextOffset > offset) {
            offset = nextOffset
            spokenPrefix = text.slice(0, offset)
          }
          break
        }
      }
      if (final) {
        s.closed = true
        pump(s)
      }
    }
    const stopWatch = watch(
      [getText, isDone],
      () => {
        if (s.settled) return
        scan(isDone())
      },
      { immediate: true },
    )
    if (s.settled) stopWatch()
    else s.stopWatch = stopWatch
    return promise
  }

  function dispose() {
    stop()
    el?.remove()
    el = null
  }

  return { playing, unlock, speakChunks, speakWhileStreaming, stop, dispose }
}

let shared: SpeechPlayer | null = null

/** Shared player for chat Read aloud, auto-read and Quick Ask (talking mode owns its own). */
export function sharedSpeechPlayer(): SpeechPlayer {
  if (!shared) shared = createSpeechPlayer()
  return shared
}
