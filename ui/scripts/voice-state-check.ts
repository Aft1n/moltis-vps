// Deterministic self-check + transitions table for talking mode. Run: bun scripts/voice-state-check.ts
import assert from 'node:assert/strict'
import {
  ERROR_COPY, PHASE_COPY, can, fail, micFor, next, orbFor, type VoiceEvent, type VoicePhase,
} from '../app/utils/voice-state.ts'

// Four flows below need the same accumulation, so one helper is warranted.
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

// A final that wins the race against the send promise still ends up speaking, once.
const earlyFinal = walk('sending', ['reply', 'sent', 'spoken'])
assert.deepEqual(earlyFinal, ['sending', 'speaking', 'speaking', 'idle'])

// Barge-in: tap while speaking goes straight to listening; confirm never leaves speaking.
assert.equal(next('speaking', 'start'), 'listening')
assert.equal(next('speaking', 'dictate'), 'speaking')

// ── cancel / error / retry are closed loops ─────────────────
const CANCELLABLE: VoicePhase[] = ['listening', 'transcribing', 'sending', 'thinking', 'speaking', 'error']
for (const p of CANCELLABLE) assert.equal(next(p, 'cancel'), 'idle', `cancel from ${p}`)
const ERRORABLE: VoicePhase[] = ['idle', 'listening', 'transcribing', 'sending', 'thinking', 'speaking']
for (const p of ERRORABLE) assert.equal(next(p, 'error'), 'error', `error from ${p}`)
assert.equal(next('error', 'start'), 'listening')  // tapping the mic retries the permission
assert.equal(next('error', 'reset'), 'idle')

// ── nonsense events are no-ops, never corruption ────────────
for (const p of Object.keys(PHASE_COPY) as VoicePhase[]) {
  assert.equal(next(p, 'spoken'), p === 'speaking' ? 'idle' : p)
  assert.equal(next(p, 'dictate'), p === 'listening' ? 'sending' : p)
}

// ── labels + affordances agree with the phase ───────────────
assert.equal(micFor('idle'), 'talk')
assert.equal(micFor('listening'), 'stop')
assert.equal(micFor('speaking'), 'interrupt')
for (const p of ['transcribing', 'sending', 'thinking'] as VoicePhase[]) assert.equal(micFor(p), 'busy')
assert.equal(orbFor('idle'), 'idle')
assert.equal(orbFor('listening'), 'listening')
assert.equal(orbFor('transcribing'), 'thinking')
assert.equal(orbFor('sending'), 'thinking')
assert.equal(orbFor('thinking'), 'thinking')
assert.equal(orbFor('speaking'), 'speaking')
assert.equal(orbFor('error'), 'error')
assert.equal(can('start', 'listening'), false)
assert.equal(fail('mic').title, ERROR_COPY.mic)
assert.equal(fail('send', '  503  ').detail, '503')

// ── table (the thing a human reads in review) ───────────────
const EVENTS: VoiceEvent[] = ['start', 'stop', 'dictate', 'transcribed', 'sent', 'reply', 'spoken', 'silent', 'empty', 'fallback', 'cancel', 'reset', 'error']
const PHASES: VoicePhase[] = ['idle', 'listening', 'transcribing', 'sending', 'thinking', 'speaking', 'error']
const cell = (s: string, n: number) => s.padEnd(n)
console.log('\n' + cell("phase", 14) + cell("label", 22) + 'mic')
for (const p of PHASES) console.log(cell(p, 14) + cell(PHASE_COPY[p], 22) + micFor(p))
console.log('\n' + cell("from", 14) + EVENTS.map((e) => cell(e, 14)).join(''))
for (const p of PHASES) console.log(cell(p, 14) + EVENTS.map((e) => cell(next(p, e) === p ? '—' : next(p, e), 14)).join(''))
console.log('\npaths:')
console.log('  server:    ' + walk('idle', ['start', 'stop', 'transcribed', 'sent', 'reply', 'spoken']).join(' → '))
console.log('  dictation: ' + walk('idle', ['start', 'dictate', 'sent', 'reply', 'spoken']).join(' → '))
console.log('  quiet:     ' + walk('idle', ['start', 'dictate', 'sent', 'silent']).join(' → '))
console.log('  barge-in:  speaking → start → listening')
console.log('\n✓ voice-state self-check passed')
