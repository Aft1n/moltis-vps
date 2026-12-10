// Talking mode: one microphone, one state machine. Recording + server STT (or browser dictation)
// in, chat store in the middle, one controllable TTS player out. The same engines chat already uses:
// no second voice stack, just phases and a player that barge-in can stop.
import type { ChatMessage } from '~/api/chat'
import { transcribe } from '~/api/chat'
import { errMsg } from '~/api/shared'
import { moltis } from '~/core/rpc'
import { useChatStore } from '~/stores/chat'
import { probeVoiceCapabilities, serverTtsConfigured, sttMode, sttUnavailable, ttsMode } from '~/composables/useVoiceCapabilities'
import { dictationSupported, deviceSpeechSupported, microphonePermission, plainSpeech, speakOnDevice, startDictation } from '~/utils/speech'
import { fail, micFor, next, orbFor, PHASE_COPY, type VoiceError, type VoiceEvent, type VoicePhase } from '~/utils/voice-state'

const BARS = 22
// A silent WAV played on the first tap: Safari only lets an Audio element start after a gesture.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='

interface ConvertResult { audio?: string; mimeType?: string; content_type?: string }

export function useTalkingMode(sessionKey: string) {
  const chat = useChatStore()
  const view = computed(() => chat.views[sessionKey])
  const status = computed(() => chat.statusOf(sessionKey))

  const phase = ref<VoicePhase>('idle')
  const error = ref<VoiceError | null>(null)
  const interim = ref('')
  const speakingText = ref('')
  const levels = ref<number[]>(Array(BARS).fill(0.06))
  const level = ref(0)
  const elapsedMs = ref(0)
  const note = ref('')

  const phaseEvent = (event: VoiceEvent) => (phase.value = next(phase.value, event))

  let recorder: MediaRecorder | null = null
  let stream: MediaStream | null = null
  let audioCtx: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let chunks: Blob[] = []
  let cancelled = false
  let dictation: { stop: () => void } | null = null
  let clock: number | undefined
  let raf = 0
  let player: HTMLAudioElement | null = null
  let ownedUrl: string | null = null
  // Messages before this index belong to earlier turns; anything at/after it is our reply.
  let replyFloor = -1
  let spokenReply = ''
  let speechSeq = 0

  const canRecord = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

  const mic = computed(() => micFor(phase.value))
  const orb = computed(() => orbFor(phase.value))
  const elapsed = computed(() => `${(elapsedMs.value / 1000).toFixed(1)}s`)
  const lastAssistant = computed(() => view.value?.messages.findLast((m) => m.role === 'assistant' && m.text.trim()))
  const lastUser = computed(() => view.value?.messages.findLast((m) => m.role === 'user'))

  const statusText = computed(() => {
    if (error.value) return error.value.title
    if (phase.value === 'idle') {
      if (sttMode.value === 'none') return 'Voice input isn’t available here — type in chat instead'
      if (ttsMode.value === 'none') return 'Tap to talk — replies will show as text'
    }
    return PHASE_COPY[phase.value]
  })
  const statusDetail = computed(() => {
    if (error.value) return error.value.detail
    if (phase.value !== 'idle') return note.value || undefined
    if (sttMode.value !== 'none' && ttsMode.value === 'none') return 'This device has no voice output, so I’ll answer on screen.'
    return note.value || undefined
  })

  function releaseCapture() {
    cancelAnimationFrame(raf)
    stream?.getTracks().forEach((t) => t.stop())
    audioCtx?.close().catch(() => {})
    stream = null
    audioCtx = null
    analyser = null
    raf = 0
  }

  function stopClock() {
    clearInterval(clock)
    clock = undefined
  }

  function startClock() {
    stopClock()
    const from = performance.now()
    elapsedMs.value = 0
    let wave = 0
    clock = window.setInterval(() => {
      elapsedMs.value = performance.now() - from
      if (!dictation) return
      // Browser dictation exposes no level, so the wave pulses instead of lying flat.
      const v = 0.12 + Math.abs(Math.sin((wave += 1) / 5)) * 0.6
      levels.value = [...levels.value.slice(1), v]
      level.value = v
    }, 100)
  }

  function releaseAudio() {
    if (!player) return
    player.onended = null
    player.onerror = null
    player.pause()
    player.removeAttribute('src')
    player.load()
    if (ownedUrl) URL.revokeObjectURL(ownedUrl)
    ownedUrl = null
  }

  function finishSpeaking() {
    releaseAudio()
    if (phase.value === 'speaking') phaseEvent('spoken')
  }

  function stopSpeech() {
    speechSeq++
    try { window.speechSynthesis?.cancel() } catch { /* no synth */ }
    releaseAudio()
    speakingText.value = ''
  }

  /** Stop every source of sound/capture without changing phase (callers pick the transition). */
  function stopAll() {
    cancelled = true
    dictation?.stop()
    dictation = null
    if (recorder?.state === 'recording') recorder.stop()
    releaseCapture()
    stopClock()
    stopSpeech()
  }

  function speakError() {
    releaseAudio()
    error.value = fail('tts')
    phaseEvent('error')
  }

  function playAudioUrl(url: string, owned: boolean) {
    releaseAudio()
    if (!player) {
      player = new Audio()
      player.preload = 'auto'
    }
    ownedUrl = owned ? url : null
    player.volume = 1 // the unlock pass played silence at volume 0
    player.src = url
    player.onended = finishSpeaking
    player.onerror = () => speakError()
    void player.play().catch(() => speakError())
  }

  /** Same decoding as `playAudio` in api/settings, but through the element we can pause. */
  function playBase64(b64: string, mime: string) {
    const normalized = b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '=')
    const bytes = Uint8Array.from(atob(normalized), (c) => c.charCodeAt(0))
    playAudioUrl(URL.createObjectURL(new Blob([bytes], { type: mime })), true)
  }

  async function speakText(msg: ChatMessage) {
    spokenReply = msg.id
    speakingText.value = plainSpeech(msg.text)
    const seq = ++speechSeq
    phaseEvent('reply')
    await probeVoiceCapabilities()
    if (seq !== speechSeq || phase.value !== 'speaking') return
    if (msg.audio) {
      playAudioUrl(msg.audio, false)
      return
    }
    if (serverTtsConfigured.value) {
      try {
        const res = await moltis.rpc<ConvertResult>('tts.convert', { text: plainSpeech(msg.text) }, 120_000)
        if (seq !== speechSeq || phase.value !== 'speaking') return
        if (res?.audio) {
          playBase64(res.audio, res.mimeType || res.content_type || 'audio/mpeg')
          return
        }
      } catch { /* fall through to the device engine */ }
    }
    if (deviceSpeechSupported()) {
      if (seq !== speechSeq) return
      await speakOnDevice(msg.text)
      finishSpeaking()
      return
    }
    speakError()
  }

  /** The turn's authoritative assistant text, once it has stopped streaming. */
  function settleReply() {
    const after = byFloor()
    const msg = after.findLast((m) => m.role === 'assistant')
    if (msg && !msg.streaming && !msg.aborted && msg.text.trim() && msg.id !== spokenReply) {
      void speakText(msg)
      return
    }
    if (status.value.replying || msg?.streaming) return
    const failure = after.findLast((m) => m.role === 'error')
    if (failure) {
      error.value = fail('send', failure.text)
      phaseEvent('error')
      return
    }
    if (phase.value === 'thinking') phaseEvent('silent')
  }

  function byFloor(): ChatMessage[] {
    const list = view.value?.messages ?? []
    return replyFloor >= 0 ? list.slice(replyFloor) : []
  }

  async function sendText(text: string, source: 'dictate' | 'transcribed', audioFilename?: string) {
    const clean = text.trim()
    interim.value = ''
    if (!clean) {
      phaseEvent('empty')
      return
    }
    phaseEvent(source)
    error.value = null
    note.value = ''
    replyFloor = view.value?.messages.length ?? 0
    try {
      await chat.send({
        text: clean,
        sessionKey,
        ...(audioFilename ? { voice: { audioFilename } } : {}),
      })
      phaseEvent('sent')
      settleReply()
    } catch (e) {
      error.value = fail('send', errMsg(e))
      phaseEvent('error')
    }
  }

  async function handleBlob(blob: Blob) {
    try {
      const { text, filename } = await transcribe(sessionKey, blob)
      await sendText(text, 'transcribed', filename || undefined)
    } catch (e) {
      if (sttUnavailable(e) && dictationSupported()) {
        note.value = 'Server transcriber unavailable — switching to on-device dictation.'
        phaseEvent('fallback')
        void beginDictation()
        return
      }
      const detail = errMsg(e, 'Try again, or type it in chat.')
      if (/no speech|no transcript/i.test(detail)) {
        note.value = 'I didn’t catch any speech — tap and try again.'
        phaseEvent('empty')
        return
      }
      error.value = fail('stt', detail)
      phaseEvent('error')
    }
  }

  async function beginDictation() {
    if (!dictationSupported()) {
      error.value = fail('stt', 'Use Chrome, Edge or Safari over HTTPS, or turn on a server transcriber.')
      phaseEvent('error')
      return
    }
    const permission = await microphonePermission()
    if (permission === 'denied') {
      error.value = fail('mic')
      phaseEvent('error')
      return
    }
    try {
      dictation = startDictation({
        onText: (text) => { interim.value = text },
        onEnd: (text, err) => {
          dictation = null
          stopClock()
          if (cancelled) return
          if (err === 'not-allowed' || err === 'service-not-allowed') {
            error.value = fail('mic', 'Allow microphone access for this site.')
            phaseEvent('error')
            return
          }
          if (err && err !== 'no-speech' && err !== 'aborted') {
            error.value = fail('stt', err)
            phaseEvent('error')
            return
          }
          if (!text.trim()) {
            interim.value = ''
            note.value = 'I didn’t catch that — tap and try again.'
            phaseEvent('empty')
            return
          }
          void sendText(text, 'dictate')
        },
      })
      startClock()
      note.value = ''
    } catch (e) {
      dictation = null
      error.value = fail('stt', errMsg(e))
      phaseEvent('error')
    }
  }

  function finishRecording() {
    const type = recorder?.mimeType || 'audio/webm'
    const blob = new Blob(chunks, { type })
    chunks = []
    recorder = null
    releaseCapture()
    stopClock()
    if (cancelled || blob.size < 1500) {
      phaseEvent('empty')
      return
    }
    void handleBlob(blob)
  }

  async function beginRecording() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch (e) {
      const name = (e as DOMException).name
      error.value = fail('mic', name === 'NotFoundError' ? 'No microphone found.' : errMsg(e))
      phaseEvent('error')
      return
    }
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : ''
    recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
    chunks = []
    cancelled = false
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    recorder.onstop = finishRecording
    recorder.start()
    startClock()
    note.value = ''
    audioCtx = new AudioContext()
    analyser = audioCtx.createAnalyser()
    analyser.fftSize = 512
    audioCtx.createMediaStreamSource(stream).connect(analyser)
    const data = new Uint8Array(analyser.frequencyBinCount)
    const meter = () => {
      if (!analyser) return
      analyser.getByteTimeDomainData(data)
      let peak = 0
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128)
      const lvl = Math.min(1, peak * 2.2)
      levels.value = [...levels.value.slice(1), Math.max(0.06, lvl)]
      level.value = lvl
      raf = requestAnimationFrame(meter)
    }
    meter()
  }

  function unlockPlayer() {
    if (player || typeof window === 'undefined') return
    player = new Audio(SILENCE)
    player.volume = 0
    void player.play().catch(() => {})
  }

  function start() {
    error.value = null
    note.value = ''
    cancelled = false
    if (sttMode.value === 'none') {
      error.value = fail('stt', 'Use chat to type, or turn on a transcriber in Settings → Voice.')
      phaseEvent('error')
      return
    }
    unlockPlayer()
    if (phase.value === 'speaking') stopSpeech()
    phaseEvent('start')
    elapsedMs.value = 0
    interim.value = ''
    speakingText.value = ''
    note.value = 'Waiting for microphone…'
    if (sttMode.value === 'server' && canRecord) {
      void beginRecording()
      return
    }
    if (dictationSupported()) {
      void beginDictation()
      return
    }
    error.value = fail('stt', 'This browser can’t record audio and has no dictation.')
    phaseEvent('error')
  }

  function stopListening() {
    if (phase.value !== 'listening') return
    if (recorder && recorder.state === 'recording') {
      stopClock()
      phaseEvent('stop')
      recorder.stop()
      return
    }
    if (dictation) {
      dictation.stop()
      dictation = null
      stopClock()
      return
    }
    phaseEvent('empty')
  }

  function toggle() {
    if (mic.value === 'stop') {
      stopListening()
      return
    }
    if (mic.value !== 'busy') start()
  }

  function cancel() {
    stopAll()
    interim.value = ''
    error.value = null
    note.value = ''
    phaseEvent('cancel')
  }

  function dispose() {
    stopAll()
    phase.value = 'idle'
  }

  watch(
    [() => view.value?.messages.length, () => view.value?.messages.at(-1)?.text, () => status.value.replying],
    () => { if (phase.value === 'sending' || phase.value === 'thinking') settleReply() },
  )

  return {
    messages: computed(() => view.value?.messages ?? []),
    phase, interim, speakingText, levels, level, elapsed,
    mic, orb, statusText, statusDetail, lastAssistant, lastUser,
    start, stop: stopListening, toggle, cancel, dispose,
  }
}
