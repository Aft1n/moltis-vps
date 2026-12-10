// Deterministic self-check + transitions table for talking mode. Run: bun scripts/voice-state-check.ts
import assert from 'node:assert/strict'
import {
  ERROR_COPY, PHASE_COPY, VAD_INITIAL, VAD_PARAMS, can, captionFor, fail, micFor, next, orbFor, phaseCopy,
  sendModeFor, thresholdForNoise, vadStep, visibleCaption, withoutReasoning,
  type VoiceEvent, type VoicePhase,
} from '../app/utils/voice-state.ts'

function walk(start: VoicePhase, events: VoiceEvent[]): VoicePhase[] {
  const seen = [start]
  for (const e of events) seen.push(next(seen.at(-1)!, e))
  return seen
}

// ── the three real flows ─────────────────────────────────────
const server = walk('idle', ['start', 'stop', 'transcribed', 'sent', 'reply', 'spoken'])
assert.deepEqual(server, ['idle', 'listening', 'transcribing', 'sending', 'thinking', 'speaking', 'idle'])

const dictation = walk('idle', ['start', 'dictate', 'sent', 'reply', 'spoken'])
assert.deepEqual(dictation, ['idle', 'listening', 'sending', 'thinking', 'speaking', 'idle'])

const quiet = walk('idle', ['start', 'dictate', 'sent', 'silent'])
assert.deepEqual(quiet, ['idle', 'listening', 'sending', 'thinking', 'idle'])

// Hands-free: after a reply the mic is still live, so speaking resumes listening.
const liveResume = walk('speaking', ['start', 'dictate', 'sent', 'reply', 'start'])
assert.deepEqual(liveResume, ['speaking', 'listening', 'sending', 'thinking', 'speaking', 'listening'])

// Barge-in while speaking goes straight to listening.
assert.equal(next('speaking', 'barge'), 'listening')
assert.equal(next('speaking', 'start'), 'listening')
// Unlocking blocked audio replays from listening/idle without passing through thinking.
assert.equal(next('listening', 'reply'), 'speaking')
assert.equal(next('idle', 'reply'), 'speaking')
// Mute during capture parks in idle; mute during playback keeps the agent talking.
assert.equal(next('listening', 'mute'), 'idle')
assert.equal(next('speaking', 'mute'), 'speaking')
assert.equal(next('speaking', 'unmute'), 'speaking')
assert.equal(next('idle', 'unmute'), 'listening')

// ── cancel / error / retry are closed loops ─────────────────
const CANCELLABLE: VoicePhase[] = ['listening', 'transcribing', 'sending', 'thinking', 'speaking', 'error']
for (const p of CANCELLABLE) assert.equal(next(p, 'cancel'), 'idle', `cancel from ${p}`)
const ERRORABLE: VoicePhase[] = ['idle', 'listening', 'transcribing', 'sending', 'thinking', 'speaking']
for (const p of ERRORABLE) assert.equal(next(p, 'error'), 'error', `error from ${p}`)
assert.equal(next('error', 'start'), 'listening')
assert.equal(next('error', 'reset'), 'idle')
// Live "skip" and transcription fallbacks return to listening.
for (const p of ['transcribing', 'sending', 'thinking'] as VoicePhase[]) assert.equal(next(p, 'resume'), 'listening')

// ── labels + affordances agree with the state ───────────────
assert.equal(micFor('idle', { live: false, muted: false, denied: false, sttNone: false }), 'start')
assert.equal(micFor('idle', { live: true, muted: false, denied: false, sttNone: false }), 'mute')
assert.equal(micFor('listening', { live: true, muted: false, denied: false, sttNone: false }), 'mute')
assert.equal(micFor('speaking', { live: true, muted: true, denied: false, sttNone: false }), 'unmute')
assert.equal(micFor('idle', { live: true, muted: true, denied: false, sttNone: false }), 'unmute')
assert.equal(micFor('idle', { live: false, muted: false, denied: true, sttNone: false }), 'off')
assert.equal(micFor('idle', { live: false, muted: false, denied: false, sttNone: true }), 'off')
assert.equal(micFor('error', { live: true, muted: false, denied: false, sttNone: false }), 'start')
assert.equal(orbFor('idle'), 'idle')
assert.equal(orbFor('idle', true), 'sleep')
assert.equal(orbFor('listening'), 'listening')
assert.equal(orbFor('transcribing'), 'thinking')
assert.equal(orbFor('sending'), 'thinking')
assert.equal(orbFor('thinking'), 'thinking')
assert.equal(orbFor('speaking'), 'speaking')
assert.equal(orbFor('speaking', true), 'speaking')
assert.equal(orbFor('error'), 'error')
assert.equal(can('start', 'listening'), false)
assert.equal(phaseCopy('speaking', true), 'Mic off — listening to the agent')
assert.equal(phaseCopy('idle', true), 'Mic off')
assert.equal(phaseCopy('listening'), 'Listening…')
assert.equal(fail('mic').title, ERROR_COPY.mic)
assert.equal(fail('send', '  503  ').detail, '503')

// ── talking mode is reasoning-off, and captions show one side at a time ──
const reasoning = 'custom-opendesign::deepseek-v4.1-flash-eco@reasoning-high'
const base = withoutReasoning(reasoning)
assert.equal(base, 'custom-opendesign::deepseek-v4.1-flash-eco')
assert.equal(withoutReasoning('openai::gpt-5.6@reasoning-minimal'), 'openai::gpt-5.6')
assert.equal(withoutReasoning('x'), 'x')
assert.equal(base.includes('@reasoning'), false)

const c = { interim: 'half a thought', user: 'what you said', assistant: 'my reply', lastRole: 'assistant' as const }
assert.equal(captionFor('listening', c), 'half a thought')
assert.equal(captionFor('transcribing', c), 'half a thought')
assert.equal(captionFor('listening', { user: 'old question', assistant: 'last answer', lastRole: 'assistant' }), 'last answer')
assert.equal(captionFor('listening', { user: 'new words', assistant: 'last answer', lastRole: 'user' }), 'new words')
assert.equal(captionFor('sending', { user: 'what you said', assistant: 'old reply' }), 'what you said')
assert.equal(captionFor('thinking', { user: 'what you said', assistant: 'old reply' }), 'what you said')
assert.equal(captionFor('speaking', c), 'my reply')
assert.equal(captionFor('idle', c), 'my reply')
assert.equal(captionFor('error', c), '')
assert.equal(captionFor('listening', {}), '')
assert.equal(visibleCaption(false, 'listening', c), '')
assert.equal(visibleCaption(false, 'speaking', c), '')
assert.equal(visibleCaption(true, 'speaking', c), 'my reply')

// ── auto-send: steer while a reply runs, skip a double send ──
assert.equal(sendModeFor(false, Infinity), 'send')
assert.equal(sendModeFor(true, Infinity), 'steer')
assert.equal(sendModeFor(true, 200), 'skip')
assert.equal(sendModeFor(false, 200), 'skip')
assert.equal(sendModeFor(true, 600), 'steer')
assert.equal(sendModeFor(false, 500), 'send')

// ── calibrated VAD: sustain, endpoint, short-gap ignore, one send ──
const T = 0.06
const P = { threshold: T, ...VAD_PARAMS }
let vad = { ...VAD_INITIAL }
const events: string[] = []
function feed(rms: number, from: number, to: number, step = 20) {
  for (let t = from; t <= to; t += step) {
    const r = vadStep(vad, rms, t, P)
    vad = r.state
    if (r.speechStart) events.push(`start@${t}`)
    if (r.speechActive) events.push(`active@${t}`)
    if (r.discard) events.push(`discard@${t}`)
    if (r.utteranceEnd) events.push(`end@${t}`)
  }
}
feed(0.005, 0, 500)                    // silence: nothing
feed(0.3, 600, 1000)                   // 400ms of speech: start at 600, active at 900
feed(0.005, 1020, 2600)                // 1500ms silence after 400ms speech → short → discard
assert.deepEqual(events, ['start@600', 'active@900', 'discard@1320'])
assert.equal(events.filter((e) => e.startsWith('end@')).length, 0)

events.length = 0
vad = { ...VAD_INITIAL }
feed(0.005, 0, 200)
feed(0.3, 220, 820)                    // 600ms speech
feed(0.005, 840, 1000)                 // 160ms gap (<300): ignored
feed(0.3, 1020, 1200)                  // resumes; silence timer keeps resetting
feed(0.005, 1220, 2800)                // endpoint at 1220+1500=2720
const firstEnd = events.filter((e) => e.startsWith('end@')).length
assert.equal(firstEnd, 1)
feed(0.005, 2800, 3600)                // continuing silence must not re-fire
assert.equal(events.filter((e) => e.startsWith('end@')).length, 1)

assert.equal(thresholdForNoise(0.001), 0.06)
assert.equal(thresholdForNoise(0.05), 0.1)
assert.equal(thresholdForNoise(0.5), 0.2)

// ── table (the thing a human reads in review) ───────────────
const EVENTS: VoiceEvent[] = ['start', 'stop', 'dictate', 'transcribed', 'sent', 'reply', 'spoken', 'silent', 'empty', 'fallback', 'barge', 'mute', 'unmute', 'resume', 'cancel', 'reset', 'error']
const PHASES: VoicePhase[] = ['idle', 'listening', 'transcribing', 'sending', 'thinking', 'speaking', 'error']
const cell = (s: string, n: number) => s.padEnd(n)
console.log('\n' + cell('phase', 14) + cell('label', 30) + cell('mic(off)', 12) + cell('mic(live)', 12) + cell('mic(muted)', 12) + 'orb')
for (const p of PHASES) {
  console.log(
    cell(p, 14) + cell(phaseCopy(p), 30)
    + cell(micFor(p, { live: false, muted: false, denied: false, sttNone: false }), 12)
    + cell(micFor(p, { live: true, muted: false, denied: false, sttNone: false }), 12)
    + cell(micFor(p, { live: true, muted: true, denied: false, sttNone: false }), 12)
    + orbFor(p),
  )
}
console.log('\n' + cell('from', 14) + EVENTS.map((e) => cell(e, 14)).join(''))
for (const p of PHASES) console.log(cell(p, 14) + EVENTS.map((e) => cell(next(p, e) === p ? '—' : next(p, e), 14)).join(''))
console.log('\nflows:')
console.log('  server:    ' + walk('idle', ['start', 'stop', 'transcribed', 'sent', 'reply', 'spoken']).join(' → '))
console.log('  live:      ' + walk('speaking', ['barge', 'dictate', 'sent', 'reply', 'start']).join(' → '))
console.log('  mute:      listening → mute → idle ; idle → unmute → listening')
console.log('  endpoint:  ' + events.join(' ') + ' (one end, resets on resumed speech)')
console.log('  send:      replying → steer, else send; <500ms since last → skip')
console.log('  threshold: noise 0.001 → ' + thresholdForNoise(0.001) + ', noise 0.05 → ' + thresholdForNoise(0.05) + ', noise 0.5 → ' + thresholdForNoise(0.5))
console.log('  reasoning: ' + reasoning + ' → ' + base)
console.log('\n✓ voice-state self-check passed')
