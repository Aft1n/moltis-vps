// Talking mode's phases are a small pure state machine so the screen can never show two
// contradictory things at once (a "Listening" orb with a "Thinking" label, or a dead stop button).
export type VoicePhase = 'idle' | 'listening' | 'transcribing' | 'sending' | 'thinking' | 'speaking' | 'error'

/** What happened, not what to do: `start` = mic pressed, `stop` = recorder stopped, ... */
export type VoiceEvent =
  | 'start'        // live capture began (gesture, granted permission, or resume after a reply)
  | 'stop'         // recording stopped with audio → transcribe (server STT)
  | 'dictate'      // browser dictation produced final text → send
  | 'transcribed'  // server STT returned text → send
  | 'sent'         // the send/steer call resolved
  | 'reply'        // a final reply exists → speak it
  | 'spoken'       // playback finished while the mic is muted
  | 'silent'       // the turn ended without speakable text
  | 'empty'        // nothing was recorded / heard
  | 'fallback'     // server STT unavailable → switch to browser dictation
  | 'barge'        // VAD caught speech over the agent's voice
  | 'mute'         // capture muted
  | 'unmute'       // capture resumed
  | 'resume'       // live capture resumes listening without a new turn
  | 'cancel'       // user cancelled everything
  | 'reset'        // error acknowledged
  | 'error'

const TRANSITIONS: Record<VoicePhase, Partial<Record<VoiceEvent, VoicePhase>>> = {
  idle: { start: 'listening', unmute: 'listening', resume: 'listening', reply: 'speaking', error: 'error' },
  listening: { stop: 'transcribing', dictate: 'sending', empty: 'idle', mute: 'idle', reply: 'speaking', cancel: 'idle', error: 'error' },
  transcribing: { transcribed: 'sending', fallback: 'listening', resume: 'listening', empty: 'idle', cancel: 'idle', error: 'error' },
  sending: { sent: 'thinking', reply: 'speaking', silent: 'idle', resume: 'listening', cancel: 'idle', error: 'error' },
  thinking: { reply: 'speaking', silent: 'idle', resume: 'listening', cancel: 'idle', error: 'error' },
  speaking: { start: 'listening', barge: 'listening', mute: 'speaking', unmute: 'speaking', spoken: 'idle', cancel: 'idle', error: 'error' },
  error: { start: 'listening', reset: 'idle', cancel: 'idle' },
}

/** Unknown or out-of-order events leave the phase alone; UI blips must not corrupt the flow. */
export function next(phase: VoicePhase, event: VoiceEvent): VoicePhase {
  return TRANSITIONS[phase][event] ?? phase
}

export function can(event: VoiceEvent, phase: VoicePhase): boolean {
  return TRANSITIONS[phase][event] !== undefined
}

export const PHASE_COPY: Record<VoicePhase, string> = {
  idle: 'Tap to talk',
  listening: 'Listening…',
  transcribing: 'Transcribing…',
  sending: 'Sending to the agent…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
  error: 'Something went wrong',
}

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error' | 'sleep'

/** Muted is a visible state of its own: a sleeping orb when there is nothing to hear. */
export function orbFor(phase: VoicePhase, muted = false): OrbState {
  if (phase === 'listening') return 'listening'
  if (phase === 'speaking') return 'speaking'
  if (phase === 'idle') return muted ? 'sleep' : 'idle'
  if (phase === 'error') return 'error'
  return 'thinking'
}

/** The status line, with mute as a first-class label rather than a small badge. */
export function phaseCopy(phase: VoicePhase, muted = false): string {
  if (muted && phase === 'speaking') return 'Mic off — listening to the agent'
  if (muted && phase === 'idle') return 'Mic off'
  return PHASE_COPY[phase]
}

export type VoiceErrorKind = 'mic' | 'stt' | 'tts' | 'send'

export interface VoiceError { kind: VoiceErrorKind; title: string; detail?: string }

/** One sentence the person can act on; never a stack trace and never a toast. */
export const ERROR_COPY: Record<VoiceErrorKind, string> = {
  mic: 'Microphone blocked — allow it in your browser',
  stt: 'Speech-to-text isn’t available here',
  tts: 'I couldn’t speak that — the reply is on screen',
  send: 'That didn’t reach the agent',
}

export function fail(kind: VoiceErrorKind, detail?: string): VoiceError {
  return { kind, title: ERROR_COPY[kind], detail: detail?.trim() || undefined }
}

export type MicAction = 'start' | 'mute' | 'unmute' | 'off' | 'busy'

export interface MicContext { live: boolean; muted: boolean; denied: boolean; sttNone: boolean }

/** The one mic button: start live capture, then it is purely a mute toggle. */
export function micFor(phase: VoicePhase, mic: MicContext): MicAction {
  if (mic.denied || mic.sttNone) return 'off'
  if (phase === 'error') return 'start'
  if (mic.live) return mic.muted ? 'unmute' : 'mute'
  if (phase === 'transcribing' || phase === 'sending' || phase === 'thinking') return 'busy'
  return 'start'
}

/** Endpointing/steer decision at the moment an utterance finishes. */
export function sendModeFor(replying: boolean, msSinceSend: number): 'skip' | 'send' | 'steer' {
  if (Number.isFinite(msSinceSend) && msSinceSend < 500) return 'skip'
  return replying ? 'steer' : 'send'
}

export const VAD_PARAMS = { sustainMs: 300, silenceMs: 1500, minUtteranceMs: 500 }
export const VAD_DEFAULT_THRESHOLD = 0.06

/** Noise floor → threshold; the floor is the median RMS of the first ~1.2s of quiet. */
export function thresholdForNoise(noise: number): number {
  // Capped so a noisy calibration pass cannot lock normal speech out.
  return Math.min(0.2, Math.max(VAD_DEFAULT_THRESHOLD, noise * 2))
}

export interface VadState {
  above: boolean
  /** First sample of the current over-threshold run. */
  speechAt: number | null
  /** Speech lasted long enough to count (≥ sustainMs). */
  active: boolean
  /** When the current silence run began. */
  silenceAt: number | null
}

export const VAD_INITIAL: VadState = { above: false, speechAt: null, active: false, silenceAt: null }

export interface VadResult {
  state: VadState
  /** First frame over threshold — start buffering, do not act yet. */
  speechStart: boolean
  /** Sustained speech — barge-in is allowed. */
  speechActive: boolean
  /** Silence endpoint reached and the utterance was long enough. */
  utteranceEnd: boolean
  /** The run was a blip (too short to send). */
  discard: boolean
  /** Trailing silence for the "Sending in a moment…" hint. */
  silenceMs: number
}

/** Pure RMS endpointing: 300ms sustain, 1500ms silence endpoint, 500ms minimum utterance. */
export function vadStep(
  state: VadState,
  rms: number,
  now: number,
  params: { threshold: number; sustainMs?: number; silenceMs?: number; minUtteranceMs?: number } = { threshold: VAD_DEFAULT_THRESHOLD },
): VadResult {
  const sustainMs = params.sustainMs ?? VAD_PARAMS.sustainMs
  const silenceMs = params.silenceMs ?? VAD_PARAMS.silenceMs
  const minUtteranceMs = params.minUtteranceMs ?? VAD_PARAMS.minUtteranceMs
  const next: VadState = { ...state }
  const result: VadResult = { state: next, speechStart: false, speechActive: false, utteranceEnd: false, discard: false, silenceMs: 0 }
  if (rms >= params.threshold) {
    if (!next.above) {
      result.speechStart = true
      if (!next.active) next.speechAt ??= now
    }
    next.silenceAt = null
    if (!next.active && now - (next.speechAt ?? now) >= sustainMs) {
      next.active = true
      result.speechActive = true
    }
    next.above = true
    return result
  }
  if (next.active) {
    next.silenceAt ??= now
    const quiet = now - next.silenceAt
    result.silenceMs = quiet
    const spoken = (next.silenceAt ?? now) - (next.speechAt ?? next.silenceAt ?? now)
    if (quiet >= 300 && spoken < minUtteranceMs) {
      result.discard = true
    } else if (quiet >= silenceMs) {
      result.utteranceEnd = true
    }
    if (result.discard || result.utteranceEnd) {
      next.speechAt = null
      next.silenceAt = null
      next.active = false
    }
  } else if (next.speechAt !== null) {
    // Went quiet before the utterance was sustained: a blip, not speech.
    next.silenceAt ??= now
    if (now - next.silenceAt >= 300) {
      result.discard = true
      next.speechAt = null
      next.silenceAt = null
      next.active = false
    }
  }
  next.above = false
  return result
}

/** The model id without its `@reasoning-<effort>` suffix: talking mode always runs reasoning off. */
export function withoutReasoning(model: string): string {
  const at = model.lastIndexOf('@reasoning-')
  return at >= 0 ? model.slice(0, at) : model
}

export interface CaptionCandidates {
  /** Live browser-dictation text. */
  interim?: string
  /** Latest user message. */
  user?: string
  /** Latest assistant message, already made speakable. */
  assistant?: string
  /** Which side said the latest thing; after a reply the assistant caption lingers until you speak. */
  lastRole?: 'user' | 'assistant'
}

/** At most one short caption: your words while you talk, mine once I answer (until you speak again). */
export function captionFor(phase: VoicePhase, c: CaptionCandidates): string {
  if (phase === 'error') return ''
  const interim = (c.interim || '').trim()
  const user = (c.user || '').trim()
  const assistant = (c.assistant || '').trim()
  if (phase === 'listening' || phase === 'transcribing' || phase === 'sending' || phase === 'thinking') {
    if (interim) return interim
    return c.lastRole === 'assistant' ? assistant : user
  }
  return assistant || user
}

/** Caption visibility is the eye toggle; off leaves only the orb and the status line. */
export function visibleCaption(enabled: boolean, phase: VoicePhase, c: CaptionCandidates): string {
  return enabled ? captionFor(phase, c) : ''
}
