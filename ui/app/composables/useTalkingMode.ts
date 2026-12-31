// Talking mode: a hands-free, always-listening voice screen. One mic stream, one VAD endpointer,
// one chat store, one controllable TTS player. The same engines chat already uses — no second stack.
import type { ChatMessage } from '~/api/chat'
import { transcribe } from '~/api/chat'
import { errMsg, whenConnected } from '~/api/shared'
import { moltis } from '~/core/rpc'
import { useChatStore } from '~/stores/chat'
import { fetchVoiceProviders, probeVoiceCapabilities, serverSttProvider, sttLocal, sttMode, ttsChain, ttsMode } from '~/composables/useVoiceCapabilities'
import { createSpeechPlayer } from '~/composables/usePipelinedSpeech'
import { dictationSupported, deviceSpeechSupported, microphonePermission, plainSpeech, speechTextFromMessage, speakOnDevice, startDictation } from '~/utils/speech'
import { VoiceFailover, isVoiceRetryable, sttAttempts, type VoiceProvider } from '~/utils/voice-chain'
import {
  fail, micFor, next, orbFor, phaseCopy, sendModeFor, thresholdForNoise, VAD_DEFAULT_THRESHOLD, VAD_INITIAL, VAD_PARAMS,
  visibleCaption, vadStep, withoutReasoning,
  type VoiceError, type VoiceEvent, type VoicePhase,
} from '~/utils/voice-state'

const BARS = 22
const CAPTIONS_KEY = 'moltis:voice-captions'
const SPEAKER_KEY = 'moltis:voice-speaker'
const CALIBRATION_MS = 1200
const FALLBACK_BASELINE = Array<number>(BARS).fill(0.06)

/** Settings → Voice VAD sensitivity (0..100): low makes speech start only when loud, high makes it easier. */
function vadThreshold(base: number): number {
  let sensitivity = 50
  try {
    const raw = localStorage.getItem('moltis_vad_sensitivity')
    if (raw !== null && raw !== '' && Number.isFinite(Number(raw))) sensitivity = Math.min(100, Math.max(0, Number(raw)))
  } catch { /* private mode */ }
  const factor = sensitivity <= 50 ? 1 + ((50 - sensitivity) / 50) * 1.5 : Math.max(0.35, 1 - ((sensitivity - 50) / 50) * 0.65)
  return Math.min(0.4, Math.max(0.02, base * factor))
}

export function useTalkingMode(sessionKey: string) {
  const chat = useChatStore()
  const view = computed(() => chat.views[sessionKey])
  const status = computed(() => chat.statusOf(sessionKey))

  const phase = ref<VoicePhase>('idle')
  const error = ref<VoiceError | null>(null)
  const interim = ref('')
  const levels = ref<number[]>(FALLBACK_BASELINE)
  const level = ref(0)
  const elapsedMs = ref(0)
  const note = ref('')
  const pendingSend = ref(false)
  const permission = ref<'granted' | 'denied' | 'prompt' | 'unknown'>('unknown')
  const live = ref(false)
  const muted = ref(false)
  const recording = ref(false)
  const captionsEnabled = ref(true)
  try { if (localStorage.getItem(CAPTIONS_KEY) === '0') captionsEnabled.value = false } catch { /* private mode */ }
  const speakerEnabled = ref(true)
  try { if (localStorage.getItem(SPEAKER_KEY) === '0') speakerEnabled.value = false } catch { /* private mode */ }
  const unlockPending = ref(false)
  const speakerOffNote = ref(false)

  let stream: MediaStream | null = null
  let audioCtx: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let vadRaf = 0
  let vadState = { ...VAD_INITIAL }
  let threshold = VAD_DEFAULT_THRESHOLD
  let calibrating = true
  let calibrationStart = 0
  let calibrationSamples: number[] = []
  let recorder: MediaRecorder | null = null
  let chunks: Blob[] = []
  let utteranceSend = false
  let dictation: { stop: () => void } | null = null
  let dictationTimer: ReturnType<typeof setTimeout> | undefined
  let clock: number | undefined
  const speech = createSpeechPlayer()
  let unlocked = false
  // Messages before this index belong to earlier turns; anything at/after it is our reply.
  let replyFloor = -1
  let spokenReply = ''
  let speechSeq = 0
  let lastSendAt = 0
  let steering = false
  let disposed = false
  let pendingSpeechMsg: ChatMessage | null = null
  const dictationFallback = ref(false)

  const canRecord = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
  const deviceDictation = computed(() => dictationFallback.value || sttMode.value !== 'server' || !canRecord)

  const mic = computed(() => micFor(phase.value, {
    live: live.value,
    muted: muted.value,
    denied: permission.value === 'denied',
    sttNone: sttMode.value === 'none',
  }))
  const orb = computed(() => orbFor(phase.value, muted.value))
  const elapsed = computed(() => `${(elapsedMs.value / 1000).toFixed(1)}s`)
  const lastAssistant = computed(() => view.value?.messages.findLast((m) => m.role === 'assistant' && m.text.trim()))
  const lastUser = computed(() => view.value?.messages.findLast((m) => m.role === 'user'))
  const lastRole = computed(() => view.value?.messages.findLast((m) => m.role === 'user' || m.role === 'assistant')?.role)
  // One caption, never reasoning or tool output: the mic side until I speak, then my reply.
  const caption = computed(() => visibleCaption(captionsEnabled.value, phase.value, {
    interim: interim.value,
    user: lastUser.value?.text,
    assistant: plainSpeech(lastAssistant.value?.text || ''),
    lastRole: lastRole.value === 'assistant' ? 'assistant' : 'user',
  }))

  const statusText = computed(() => {
    if (error.value) return error.value.title
    if (speakerOffNote.value && (phase.value === 'listening' || phase.value === 'idle')) return 'Reply — speaker off'
    if (phase.value === 'idle' && !live.value) {
      if (sttMode.value === 'none') return 'Voice input isn’t available here — type in chat instead'
      if (ttsMode.value === 'none') return 'Tap to talk — replies will show as text'
      return 'Tap to talk'
    }
    return phaseCopy(phase.value, muted.value)
  })
  const statusDetail = computed(() => {
    if (error.value) return error.value.detail
    if (unlockPending.value) return 'Audio was blocked — tap Unlock audio.'
    if (pendingSend.value) return 'Sending in a moment…'
    if (muted.value && phase.value !== 'idle') return 'Mic off.'
    if (live.value) return note.value || undefined
    if (sttMode.value !== 'none' && ttsMode.value === 'none') return 'This device has no voice output, so I’ll answer on screen.'
    return note.value || undefined
  })

  function releaseMic() {
    cancelAnimationFrame(vadRaf)
    vadRaf = 0
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    audioCtx?.close().catch(() => {})
    audioCtx = null
    analyser = null
    vadState = { ...VAD_INITIAL }
  }

  function stopClock() {
    clearInterval(clock)
    clock = undefined
    recording.value = false
  }

  function startClock() {
    stopClock()
    const from = performance.now()
    elapsedMs.value = 0
    recording.value = true
    clock = window.setInterval(() => { elapsedMs.value = performance.now() - from }, 100)
  }

  function finishSpeaking() {
    if (phase.value !== 'speaking') return
    pendingSend.value = false
    vadState = { ...VAD_INITIAL }
    if (live.value && !muted.value) {
      phase.value = next(phase.value, 'start')
      if (deviceDictation.value && !dictation) void beginDictation()
      return
    }
    phase.value = next(phase.value, 'spoken')
  }

  function stopSpeech() {
    speechSeq++
    speech.stop()
    try { window.speechSynthesis?.cancel() } catch { /* no synth */ }
  }

  function speakError() {
    speech.stop()
    error.value = fail('tts')
    phase.value = next(phase.value, 'error')
  }

  function voiceUnavailable() {
    speech.stop()
    pendingSpeechMsg = null
    unlockPending.value = false
    speakerOffNote.value = false
    error.value = { kind: 'tts', title: 'Voice unavailable', detail: 'The reply is on screen.' }
    backToListening()
  }

  function backToListening() {
    if (phase.value === 'speaking') phase.value = next(phase.value, live.value && !muted.value ? 'start' : 'spoken')
    else phase.value = next(phase.value, live.value && !muted.value ? 'resume' : 'silent')
  }

  function handleBlocked(msg: ChatMessage) {
    pendingSpeechMsg = msg
    unlockPending.value = true
    note.value = 'Audio was blocked — tap Unlock audio to hear the reply.'
    backToListening()
  }

  /** Speak the reply while it streams: complete sentences start as soon as they arrive. */
  async function speakMessage(msg: ChatMessage) {
    spokenReply = msg.id
    speakerOffNote.value = false
    pendingSpeechMsg = null
    unlockPending.value = false
    const seq = ++speechSeq
    vadState = { ...VAD_INITIAL }
    await probeVoiceCapabilities()
    if (seq !== speechSeq || !speakerEnabled.value) return
    const find = () => byFloor().findLast((m) => m.role === 'assistant' && m.id === msg.id)
    const currentText = () => speechTextFromMessage(find()?.text || msg.text || '')
    const isDone = () => {
      const m = find()
      return !m || !m.streaming
    }
    const result = await speech.speakWhileStreaming(currentText, isDone, {
      chain: ttsChain,
      hooks: {
        onStart: () => { phase.value = next(phase.value, 'reply') },
        onFallback: (provider) => { note.value = `TTS fallback: ${provider.label}` },
        onEnd: () => { finishSpeaking() },
      },
    })
    if (seq !== speechSeq || !speakerEnabled.value) return
    if (result.status === 'blocked') {
      handleBlocked(msg)
      return
    }
    if (result.status === 'played' || result.status === 'stopped') return
    if (result.status === 'empty') {
      phase.value = next(phase.value, 'reply')
      finishSpeaking()
      return
    }
    if (result.status === 'failed') {
      if (result.error && !isVoiceRetryable(result.error)) {
        speakError()
        return
      }
      if (deviceSpeechSupported() && !result.triedDevice) {
        phase.value = next(phase.value, 'reply')
        try {
          await speakOnDevice(currentText())
          finishSpeaking()
        } catch {
          voiceUnavailable()
        }
        return
      }
      voiceUnavailable()
    }
  }

  function byFloor(): ChatMessage[] {
    const list = view.value?.messages ?? []
    return replyFloor >= 0 ? list.slice(replyFloor) : []
  }

  /** Start speaking a reply as soon as it has text; the player flushes the rest when it settles. */
  function settleReply() {
    if (steering) return
    const after = byFloor()
    const msg = after.findLast((m) => m.role === 'assistant')
    if (msg && !msg.aborted && msg.text.trim()) {
      if (msg.id !== spokenReply) {
        if (!speakerEnabled.value) {
          spokenReply = msg.id
          speakerOffNote.value = true
          pendingSpeechMsg = null
          unlockPending.value = false
          phase.value = next(phase.value, live.value && !muted.value ? 'resume' : 'silent')
          return
        }
        void speakMessage(msg)
        return
      }
      return
    }
    if (status.value.replying || msg?.streaming) return
    const failure = after.findLast((m) => m.role === 'error')
    if (failure) {
      error.value = fail('send', failure.text)
      phase.value = next(phase.value, 'error')
      return
    }
    if (phase.value === 'thinking') phase.value = next(phase.value, live.value && !muted.value ? 'resume' : 'silent')
  }

  async function sendText(text: string, source: 'dictate' | 'transcribed') {
    const clean = text.trim()
    interim.value = ''
    if (!clean) {
      if (live.value) phase.value = next(phase.value, 'resume')
      return
    }
    const mode = sendModeFor(status.value.replying, lastSendAt ? Date.now() - lastSendAt : Infinity)
    if (mode === 'skip') {
      if (live.value) phase.value = next(phase.value, 'resume')
      return
    }
    lastSendAt = Date.now()
    phase.value = next(phase.value, source)
    error.value = null
    note.value = ''
    speakerOffNote.value = false
    unlockPending.value = false
    pendingSpeechMsg = null
    replyFloor = view.value?.messages.length ?? 0
    // Talking mode is reasoning-off: the base model id, for this call only (Off = no suffix).
    const model = withoutReasoning(chat.model || '')
    const input = {
      text: clean,
      sessionKey,
      ...(model ? { model } : {}),
    }
    if (mode === 'steer') steering = true
    try {
      if (mode === 'steer') await chat.steer(input)
      else await chat.send(input)
      phase.value = next(phase.value, 'sent')
      steering = false
      settleReply()
    } catch (e) {
      error.value = fail('send', errMsg(e))
      phase.value = next(phase.value, 'error')
    } finally {
      steering = false
    }
  }

  async function handleBlob(blob: Blob) {
    // Ordered client chain: primary server STT → configured fallbacks → browser dictation.
    const voice = await fetchVoiceProviders()
    let chain = sttAttempts(voice.stt)
    if (!chain.some((p) => !p.device) && sttMode.value === 'server') {
      chain = [{ id: '', label: serverSttProvider.value || 'Server STT', configured: true, local: sttLocal.value, enabled: true, preferred: true }, ...chain]
    }
    if (!chain.some((p) => !p.device)) {
      if (dictationSupported()) {
        dictationFallback.value = true
        note.value = 'STT fallback: On-device'
        phase.value = next(phase.value, 'fallback')
        void beginDictation()
        return
      }
      error.value = fail('stt')
      phase.value = next(phase.value, 'error')
      return
    }

    const failover = new VoiceFailover(chain)
    let provider: VoiceProvider | null = failover.start()
    let lastError: unknown
    while (provider) {
      if (provider.device) break
      try {
        const opts = provider.id ? { provider: provider.id } : {}
        const { text } = await transcribe(blob, opts)
        await sendText(text, 'transcribed')
        return
      } catch (e) {
        lastError = e
        const detail = errMsg(e, 'Try again, or type it in chat.')
        if (/no speech|no transcript/i.test(detail)) {
          note.value = 'I didn’t catch any speech — still listening.'
          phase.value = next(phase.value, live.value ? 'resume' : 'empty')
          return
        }
        if (!isVoiceRetryable(e)) {
          error.value = fail('stt', detail)
          phase.value = next(phase.value, 'error')
          return
        }
        const nextStep = failover.nextProvider(e)
        if (!nextStep) break
        note.value = `STT fallback: ${nextStep.label}`
        provider = nextStep
      }
    }

    if (dictationSupported()) {
      dictationFallback.value = true
      note.value = 'STT fallback: On-device'
      phase.value = next(phase.value, 'fallback')
      void beginDictation()
      return
    }
    error.value = fail('stt', errMsg(lastError, 'No speech-to-text provider answered.'))
    phase.value = next(phase.value, 'error')
  }

  function stopDictation() {
    clearTimeout(dictationTimer)
    dictation?.stop()
    dictation = null
    interim.value = ''
  }

  function restartDictation() {
    clearTimeout(dictationTimer)
    dictationTimer = setTimeout(() => {
      if (!disposed && live.value && !muted.value && phase.value === 'listening' && !dictation) void beginDictation()
    }, 400)
  }

  async function beginDictation() {
    if (disposed || dictation || muted.value || !live.value) return
    if (!dictationSupported()) {
      error.value = fail('stt', 'Use Chrome, Edge or Safari over HTTPS, or turn on a server transcriber.')
      phase.value = next(phase.value, 'error')
      return
    }
    try {
      dictation = startDictation({
        onText: (text) => { interim.value = text },
        onEnd: (text, err) => {
          dictation = null
          if (disposed || muted.value) return
          if (err === 'not-allowed' || err === 'service-not-allowed') {
            error.value = fail('mic', 'Allow microphone access for this site.')
            phase.value = next(phase.value, 'error')
            return
          }
          if (err && err !== 'no-speech' && err !== 'aborted') {
            error.value = fail('stt', err)
            phase.value = next(phase.value, 'error')
            return
          }
          if (!text.trim()) {
            interim.value = ''
            if (phase.value === 'listening') restartDictation()
            return
          }
          void sendText(text, 'dictate')
        },
      })
    } catch (e) {
      dictation = null
      error.value = fail('stt', errMsg(e))
      phase.value = next(phase.value, 'error')
    }
  }

  function startUtterance() {
    if (!stream || recorder || deviceDictation.value) return
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : ''
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 24_000 } : undefined)
      chunks = []
      utteranceSend = false
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
      recorder.onstop = finishUtterance
      recorder.start()
      startClock()
    } catch {
      recorder = null
      stopClock()
    }
  }

  function stopUtterance(send: boolean) {
    if (!recorder || recorder.state === 'inactive') return
    utteranceSend = send
    if (send && phase.value === 'listening') phase.value = next(phase.value, 'stop')
    stopClock()
    try { recorder.stop() } catch { /* already stopped */ }
  }

  function finishUtterance() {
    const type = recorder?.mimeType || 'audio/webm'
    const blob = new Blob(chunks, { type })
    chunks = []
    recorder = null
    stopClock()
    if (!utteranceSend || blob.size < 1500) {
      utteranceSend = false
      if (phase.value === 'transcribing') phase.value = next(phase.value, live.value ? 'resume' : 'empty')
      return
    }
    utteranceSend = false
    if (phase.value !== 'transcribing') return
    void handleBlob(blob)
  }

  function cancelUtterance() {
    if (!recorder || recorder.state === 'inactive') { recorder = null; return }
    utteranceSend = false
    stopClock()
    try { recorder.stop() } catch { /* already stopped */ }
  }

  function bargeIn() {
    if (muted.value || !live.value || phase.value !== 'speaking') return
    stopSpeech()
    phase.value = next(phase.value, 'barge')
    note.value = 'Go ahead — I’m listening'
    pendingSend.value = false
    if (deviceDictation.value) void beginDictation()
    else if (!recorder) startUtterance()
  }

  function onSpeechStart() {
    speakerOffNote.value = false
    unlockPending.value = false
    pendingSpeechMsg = null
    if (error.value?.kind === 'tts') error.value = null
    if (muted.value || deviceDictation.value || recorder) return
    if (phase.value === 'listening' || phase.value === 'speaking') startUtterance()
  }

  function onSpeechDiscard() {
    pendingSend.value = false
    if (recorder) stopUtterance(false)
  }

  function onUtteranceEnd() {
    pendingSend.value = false
    if (phase.value === 'listening' && recorder) stopUtterance(true)
  }

  function startVad() {
    cancelAnimationFrame(vadRaf)
    if (!analyser) return
    const data = new Uint8Array(analyser.frequencyBinCount)
    const tick = () => {
      if (disposed || !analyser || muted.value || !live.value) {
        vadRaf = 0
        return
      }
      analyser.getByteTimeDomainData(data)
      let sum = 0
      for (const v of data) {
        const s = (v - 128) / 128
        sum += s * s
      }
      const rms = Math.sqrt(sum / data.length)
      level.value = Math.min(1, rms * 6)
      levels.value = [...levels.value.slice(1), Math.max(0.06, level.value)]
      const now = performance.now()
      // Endpointing runs during calibration too, so speech in the first second is never lost.
      if (calibrating) {
        calibrationSamples.push(rms)
        if (now - calibrationStart >= CALIBRATION_MS && calibrationSamples.length) {
          const sorted = [...calibrationSamples].sort((a, b) => a - b)
          // 20th percentile approximates the quiet floor even if someone starts talking early.
          threshold = vadThreshold(thresholdForNoise(sorted[Math.floor(sorted.length * 0.2)] ?? 0))
          calibrating = false
        }
      }
      const result = vadStep(vadState, rms, now, { threshold, ...VAD_PARAMS })
      vadState = result.state
      if (deviceDictation.value) {
        if (result.speechActive) bargeIn()
      } else {
        if (phase.value === 'listening' && result.silenceMs >= 300) pendingSend.value = true
        if (result.speechStart) {
          pendingSend.value = false
          note.value = ''
          onSpeechStart()
        }
        if (result.speechActive) bargeIn()
        if (result.discard) onSpeechDiscard()
        if (result.utteranceEnd) onUtteranceEnd()
      }
      vadRaf = requestAnimationFrame(tick)
    }
    vadRaf = requestAnimationFrame(tick)
  }

  async function acquireMic(): Promise<boolean> {
    if (stream) return true
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      if (disposed) {
        stream.getTracks().forEach((t) => t.stop())
        stream = null
        return false
      }
    } catch (e) {
      const name = (e as DOMException).name
      if (name === 'NotAllowedError' || name === 'SecurityError') permission.value = 'denied'
      error.value = fail('mic', name === 'NotFoundError' ? 'No microphone found.' : errMsg(e))
      phase.value = next(phase.value, 'error')
      return false
    }
    stream.getAudioTracks().forEach((t) => { t.enabled = !muted.value })
    try {
      audioCtx = new AudioContext()
      analyser = audioCtx.createAnalyser()
      analyser.fftSize = 512
      audioCtx.createMediaStreamSource(stream).connect(analyser)
      void audioCtx.resume().catch(() => {})
      calibrating = true
      calibrationStart = performance.now()
      calibrationSamples = []
      threshold = vadThreshold(VAD_DEFAULT_THRESHOLD)
      vadState = { ...VAD_INITIAL }
    } catch {
      audioCtx = null
      analyser = null
    }
    startVad()
    return true
  }

  function unlockPlayer() {
    if (unlocked || typeof window === 'undefined') return
    unlocked = true
    speech.unlock()
  }

  function canStartVoice(): boolean {
    if (sttMode.value === 'none') return false
    return (sttMode.value === 'server' && canRecord) || dictationSupported()
  }

  async function waitForCapabilities() {
    // Probe can no-op while the socket is still connecting; give it a moment, then fall back.
    if (moltis.state.status !== 'connected') {
      await Promise.race([whenConnected(), new Promise((resolve) => setTimeout(resolve, 2000))])
    }
    await probeVoiceCapabilities()
  }

  async function start() {
    await waitForCapabilities()
    if (disposed) return
    error.value = null
    note.value = ''
    if (permission.value === 'denied') {
      error.value = fail('mic')
      phase.value = next(phase.value, 'error')
      return
    }
    if (!canStartVoice()) {
      error.value = fail('stt', 'Use chat to type, or turn on a transcriber in Settings → Voice.')
      phase.value = next(phase.value, 'error')
      return
    }
    unlockPlayer()
    if (phase.value === 'speaking') stopSpeech()
    phase.value = next(phase.value, 'start')
    if (!(await acquireMic())) return
    live.value = true
    permission.value = 'granted'
    if (deviceDictation.value) void beginDictation()
  }

  /** Mount entry: granted permission starts hands-free; otherwise wait for a visible gesture. */
  async function enterLive() {
    disposed = false
    await waitForCapabilities()
    if (disposed) return
    const p = await microphonePermission()
    if (disposed) return
    permission.value = p
    if (sttMode.value === 'none') {
      error.value = fail('stt', 'Use chat to type, or turn on a transcriber in Settings → Voice.')
      phase.value = 'error'
      return
    }
    if (p === 'denied') {
      error.value = fail('mic')
      phase.value = 'error'
      return
    }
    if (p === 'granted') await start()
  }

  function mute() {
    if (!live.value || muted.value) return
    muted.value = true
    pendingSend.value = false
    note.value = ''
    stopDictation()
    cancelUtterance()
    stream?.getAudioTracks().forEach((t) => { t.enabled = false })
    cancelAnimationFrame(vadRaf)
    vadRaf = 0
    level.value = 0
    levels.value = FALLBACK_BASELINE
    if (phase.value === 'listening') phase.value = next(phase.value, 'mute')
  }

  function unmute() {
    if (!live.value || !muted.value) return
    muted.value = false
    stream?.getAudioTracks().forEach((t) => { t.enabled = true })
    void audioCtx?.resume().catch(() => {})
    vadState = { ...VAD_INITIAL }
    startVad()
    if (phase.value === 'idle') {
      phase.value = next(phase.value, 'unmute')
      pendingSend.value = false
    }
    if (phase.value === 'listening' && deviceDictation.value && !dictation) void beginDictation()
  }

  function toggleMic() {
    if (mic.value === 'start') void start()
    else if (mic.value === 'mute') mute()
    else if (mic.value === 'unmute') unmute()
  }

  function toggleCaptions() {
    captionsEnabled.value = !captionsEnabled.value
    try { localStorage.setItem(CAPTIONS_KEY, captionsEnabled.value ? '1' : '0') } catch { /* private mode */ }
  }

  function toggleSpeaker() {
    speakerEnabled.value = !speakerEnabled.value
    try { localStorage.setItem(SPEAKER_KEY, speakerEnabled.value ? '1' : '0') } catch { /* private mode */ }
    if (!speakerEnabled.value) {
      pendingSpeechMsg = null
      unlockPending.value = false
      stopSpeech()
      if (phase.value === 'speaking') {
        speakerOffNote.value = true
        phase.value = next(phase.value, live.value && !muted.value ? 'start' : 'spoken')
      }
    } else {
      speakerOffNote.value = false
      if (error.value?.kind === 'tts') error.value = null
    }
  }

  function unlockAudio() {
    resumeAudio()
    const msg = pendingSpeechMsg
    pendingSpeechMsg = null
    unlockPending.value = false
    note.value = ''
    if (msg && speakerEnabled.value) void speakMessage(msg)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    stopDictation()
    cancelUtterance()
    stopClock()
    releaseMic()
    stopSpeech()
    speech.dispose()
    phase.value = 'idle'
    live.value = false
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', resumeAudio)
      window.removeEventListener('keydown', resumeAudio)
    }
  }

  // Safari may start the AudioContext suspended after an auto-start; any gesture may resume it.
  const resumeAudio = () => { void audioCtx?.resume().catch(() => {}) }
  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', resumeAudio, { passive: true })
    window.addEventListener('keydown', resumeAudio)
  }

  // Tracks the current reply's assistant text even when tool messages trail it.
  const replySignal = computed(() => {
    const msg = byFloor().findLast((m) => m.role === 'assistant')
    return msg ? `${msg.id}:${msg.streaming ? '1' : '0'}:${msg.aborted ? '1' : '0'}:${msg.text.length}` : ''
  })
  watch(
    [() => view.value?.messages.length, replySignal, () => status.value.replying],
    () => {
      if (phase.value === 'sending' || phase.value === 'thinking' || phase.value === 'speaking' || (muted.value && phase.value === 'idle')) settleReply()
    },
  )

  return {
    messages: computed(() => view.value?.messages ?? []),
    phase, caption, captionsEnabled, speakerEnabled, unlockPending, levels, level, elapsed, recording,
    mic, orb, statusText, statusDetail, live, muted,
    enterLive, toggleMic, toggleCaptions, toggleSpeaker, unlockAudio, dispose,
  }
}
