// Talking mode's phases are a small pure state machine so the screen can never show two
// contradictory things at once (a "Listening" orb with a "Thinking" label, or a dead stop button).
export type VoicePhase = 'idle' | 'listening' | 'transcribing' | 'sending' | 'thinking' | 'speaking' | 'error'

/** What happened, not what to do: `start` = mic pressed, `stop` = recorder stopped, ... */
export type VoiceEvent =
  | 'start'        // mic pressed while idle / error / speaking (barge-in)
  | 'stop'         // recording stopped with audio → transcribe (server STT)
  | 'dictate'      // browser dictation produced final text → send
  | 'transcribed'  // server STT returned text → send
  | 'sent'         // the send call resolved
  | 'reply'        // a final reply exists → speak it
  | 'spoken'       // playback finished
  | 'silent'       // the turn ended without speakable text
  | 'empty'        // nothing was recorded / heard
  | 'fallback'     // server STT unavailable → switch to browser dictation
  | 'cancel'       // user cancelled everything
  | 'reset'        // error acknowledged
  | 'error'

const TRANSITIONS: Record<VoicePhase, Partial<Record<VoiceEvent, VoicePhase>>> = {
  idle: { start: 'listening', error: 'error' },
  listening: { stop: 'transcribing', dictate: 'sending', empty: 'idle', cancel: 'idle', error: 'error' },
  transcribing: { transcribed: 'sending', fallback: 'listening', empty: 'idle', cancel: 'idle', error: 'error' },
  sending: { sent: 'thinking', reply: 'speaking', silent: 'idle', cancel: 'idle', error: 'error' },
  thinking: { reply: 'speaking', silent: 'idle', cancel: 'idle', error: 'error' },
  speaking: { start: 'listening', spoken: 'idle', cancel: 'idle', error: 'error' },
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

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error'

export function orbFor(phase: VoicePhase): OrbState {
  if (phase === 'listening') return 'listening'
  if (phase === 'speaking') return 'speaking'
  if (phase === 'idle') return 'idle'
  if (phase === 'error') return 'error'
  return 'thinking'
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

export type MicAction = 'talk' | 'stop' | 'interrupt' | 'busy'

export function micFor(phase: VoicePhase): MicAction {
  if (phase === 'listening') return 'stop'
  if (phase === 'speaking') return 'interrupt'
  if (phase === 'idle' || phase === 'error') return 'talk'
  return 'busy'
}
