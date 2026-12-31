import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VAD_DEFAULT_THRESHOLD, VAD_INITIAL, VAD_PARAMS, vadStep, type VadState } from './voice-state.ts'

const T = VAD_DEFAULT_THRESHOLD
const P = { threshold: T, ...VAD_PARAMS }

function feed(state: VadState, rms: number, from: number, to: number, step = 20) {
  let s = state
  const events: { t: number; kind: 'start' | 'active' | 'discard' | 'end'; silenceMs: number }[] = []
  for (let t = from; t <= to; t += step) {
    const r = vadStep(s, rms, t, P)
    s = r.state
    if (r.speechStart) events.push({ t, kind: 'start', silenceMs: r.silenceMs })
    if (r.speechActive) events.push({ t, kind: 'active', silenceMs: r.silenceMs })
    if (r.discard) events.push({ t, kind: 'discard', silenceMs: r.silenceMs })
    if (r.utteranceEnd) events.push({ t, kind: 'end', silenceMs: r.silenceMs })
  }
  return { state: s, events }
}

test('default endpoint is 1000ms', () => {
  assert.equal(VAD_PARAMS.silenceMs, 1000)
  assert.equal(VAD_PARAMS.sustainMs, 300)
  assert.equal(VAD_PARAMS.minUtteranceMs, 500)
})

test('short blip is discarded, not sent', () => {
  const r1 = feed(VAD_INITIAL, 0.005, 0, 400)
  const r2 = feed(r1.state, 0.3, 420, 700) // 280ms of speech: never sustained
  const r3 = feed(r2.state, 0.005, 720, 1600)
  const all = [...r1.events, ...r2.events, ...r3.events]
  assert.equal(all.some((e) => e.kind === 'discard'), true)
  assert.equal(all.some((e) => e.kind === 'end'), false)
})

test('sustained but too-short utterance is discarded after 300ms of quiet', () => {
  const r1 = feed(VAD_INITIAL, 0.3, 0, 400) // sustained at 300ms
  const r2 = feed(r1.state, 0.005, 420, 900)
  const discard = r2.events.find((e) => e.kind === 'discard')
  assert.equal(discard?.t, 720) // quiet from 420 → discard at 420 + 300
  assert.equal(r2.events.some((e) => e.kind === 'end'), false)
})

test('sustained speech endpoints after 1000ms of silence', () => {
  const r1 = feed(VAD_INITIAL, 0.3, 0, 500) // 500ms+ speech: start at 0, active at 300
  const speech = feed(r1.state, 0.3, 520, 800) // 800ms of speech total
  const quiet = feed(speech.state, 0.005, 820, 2200)
  const end = quiet.events.find((e) => e.kind === 'end')
  assert.ok(end, 'expected an utteranceEnd')
  assert.equal(end!.t, 1820) // silence started at 820 → 820 + 1000
  assert.equal(end!.silenceMs >= 1000, true)
  const start = r1.events.find((e) => e.kind === 'start')
  const active = r1.events.find((e) => e.kind === 'active')
  assert.equal(start?.t, 0)
  assert.equal(active?.t, 300)
})

test('a brief pause under 1000ms does not cut off mid-sentence', () => {
  const a = feed(VAD_INITIAL, 0.3, 0, 700)
  const pause = feed(a.state, 0.005, 720, 1620) // 900ms pause
  assert.equal(pause.events.some((e) => e.kind === 'end'), false)
  assert.equal(pause.events.some((e) => e.kind === 'discard'), false)
  const resume = feed(pause.state, 0.3, 1640, 2000)
  assert.equal(resume.events.some((e) => e.kind === 'end'), false)
  const end = feed(resume.state, 0.005, 2020, 3100).events.find((e) => e.kind === 'end')
  assert.equal(end?.t, 3020)
})
