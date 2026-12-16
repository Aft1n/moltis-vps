import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ROUTINE_ORIGINS_KEY, extractRoutineResult, getRoutineOrigin, isMainRoutine,
  isRoutineActivity, isRoutineOriginSessionKey, isRoutineSessionKey,
  namedTarget, namedTargetName, newRoutineSessionName, planRetarget, planRoutineCreation,
  readRoutineOrigins, routineSlug, setRoutineOrigin, stripOriginDelivery, summarizeRoutineRun,
  targetKind, targetLabel, targetSessionKey, withOriginDelivery,
} from './routineDelivery.ts'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v) },
    removeItem: (k: string) => { data.delete(k) },
    dump: () => Object.fromEntries(data),
  }
}

test('session targets resolve to the session keys Moltis actually uses', () => {
  assert.equal(targetKind('main'), 'main')
  assert.equal(targetKind('isolated'), 'isolated')
  assert.equal(targetKind({ named: 'routine-morning' }), 'named')
  assert.equal(targetKind('session:abc'), 'unknown')
  assert.equal(targetSessionKey('main'), 'main')
  assert.equal(targetSessionKey('isolated'), null)
  assert.equal(targetSessionKey({ named: 'routine-morning' }), 'cron:routine-morning')
  assert.equal(targetSessionKey('session:abc'), null)
  assert.equal(namedTargetName({ named: 'routine-morning' }), 'routine-morning')
  assert.equal(targetLabel({ named: 'routine-morning' }), 'Routine chat · routine-morning')
  assert.equal(targetLabel('main'), 'Launchpad')
  assert.equal(isMainRoutine({ sessionTarget: 'main' }), true)
  assert.equal(isMainRoutine({ payload: { kind: 'systemEvent' } }), true)
  assert.equal(isMainRoutine({ sessionTarget: { named: 'routine-x' }, payload: { kind: 'agentTurn' } }), false)
})

test('routine activity marks cron sessions and incoming messages in recorded origin chats', () => {
  const storage = memoryStorage()
  setRoutineOrigin('job-1', { originSessionKey: 'session:cyprus', routineName: 'Morning report' }, storage)
  assert.equal(isRoutineSessionKey('cron:routine-solis'), true)
  assert.equal(isRoutineSessionKey('session:cyprus'), false)
  assert.equal(isRoutineOriginSessionKey('session:cyprus', storage), true)
  assert.equal(isRoutineOriginSessionKey('session:other', storage), false)
  assert.equal(isRoutineActivity('cron:routine-solis', false, storage), true)
  assert.equal(isRoutineActivity('session:cyprus', true, storage), true)
  assert.equal(isRoutineActivity('session:cyprus', false, storage), false)
  assert.equal(isRoutineActivity('session:other', true, storage), false)
})

test('routine session names are stable, safe and unique by suffix', () => {
  assert.equal(routineSlug('Daily Morning Report!'), 'daily-morning-report')
  assert.equal(routineSlug('  ☕  '), 'routine')
  assert.equal(newRoutineSessionName('Daily Morning Report', 'A1b2'), 'routine-daily-morning-report-a1b2')
  assert.equal(newRoutineSessionName('Cyprus / Solis tank', ''), 'routine-cyprus-solis-tank')
})

test('origin metadata round-trips through localStorage and survives bad data', () => {
  const storage = memoryStorage()
  setRoutineOrigin('job-1', { originSessionKey: 'session:cyprus', routineName: 'Morning report', targetSessionKey: 'cron:routine-morning' }, storage)
  assert.deepEqual(getRoutineOrigin('job-1', storage), {
    originSessionKey: 'session:cyprus',
    routineName: 'Morning report',
    targetSessionKey: 'cron:routine-morning',
    updatedAt: getRoutineOrigin('job-1', storage)?.updatedAt,
  })
  assert.equal(readRoutineOrigins(storage)['job-1']?.originSessionKey, 'session:cyprus')
  storage.setItem(ROUTINE_ORIGINS_KEY, 'not json')
  assert.deepEqual(readRoutineOrigins(storage), {})
  storage.setItem(ROUTINE_ORIGINS_KEY, JSON.stringify({ bad: { originSessionKey: 3 }, ok: { originSessionKey: 'main' } }))
  assert.deepEqual(Object.keys(readRoutineOrigins(storage)), ['ok'])
})

test('origin delivery instruction is only added for real non-main web chats and is idempotent', () => {
  const prompt = 'Check the water tank level.'
  const delivered = withOriginDelivery(prompt, 'session:cyprus')
  assert.match(delivered, /sessions_send/)
  assert.match(delivered, /key "session:cyprus"/)
  assert.equal(withOriginDelivery(delivered, 'session:cyprus'), delivered)
  assert.equal(stripOriginDelivery(delivered), prompt)
  assert.equal(withOriginDelivery(prompt, 'main'), prompt)
  assert.equal(withOriginDelivery(prompt, 'cron:routine-x'), prompt)
  assert.equal(withOriginDelivery(prompt, ''), prompt)
})

test('creation plans a named routine target and records its origin', () => {
  const plan = planRoutineCreation({ name: 'Morning report', prompt: 'Summarise the tank.', originSessionKey: 'session:cyprus', sessionName: 'routine-tank' })
  assert.deepEqual(plan.sessionTarget, namedTarget('routine-tank'))
  assert.equal(plan.origin.originSessionKey, 'session:cyprus')
  assert.equal(plan.origin.targetSessionKey, 'cron:routine-tank')
  assert.match(plan.message, /sessions_send.*session:cyprus/)
  const launchpad = planRoutineCreation({ name: 'Weekly', prompt: 'Review.', originSessionKey: 'main', deliverToOrigin: false })
  assert.equal(launchpad.origin.originSessionKey, 'main')
  assert.equal(launchpad.message, 'Review.')
})

test('retargeting converts a Launchpad systemEvent into a named agentTurn', () => {
  const plan = planRetarget({
    id: 'j1',
    name: 'Daily morning report',
    sessionTarget: 'main',
    payload: { kind: 'systemEvent', text: 'Report the water tank level.' },
  }, 'session:cyprus')
  assert.deepEqual(plan.sessionTarget, namedTarget(plan.sessionName))
  assert.match(plan.sessionName, /^routine-daily-morning-report-/)
  assert.equal(plan.payload.kind, 'agentTurn')
  assert.equal(plan.payload.deliver, false)
  assert.match(plan.payload.message, /^Report the water tank level\./)
  assert.match(plan.payload.message, /sessions_send.*session:cyprus/)
  assert.equal(plan.origin.originSessionKey, 'session:cyprus')

  const agent = planRetarget({
    id: 'j2',
    name: 'Existing routine',
    sessionTarget: { named: 'routine-existing' },
    payload: { kind: 'agentTurn', message: 'Do work', model: 'm', deliver: true, channel: 'tg', to: '42' },
  }, 'main', { deliverToOrigin: false })
  assert.equal(agent.sessionName, 'routine-existing')
  assert.equal(agent.payload.message, 'Do work')
  assert.equal(agent.payload.model, 'm')
  assert.equal(agent.payload.channel, 'tg')
  assert.equal(agent.payload.to, '42')
})

test('routine results map GenUI blocks to compact facts and a sparkline', () => {
  const output = [
    'Tank level is steady.',
    '```ui',
    JSON.stringify({
      blocks: [
        { type: 'stat', label: 'Water level', value: '78%', hint: 'up 2%' },
        { type: 'chart', title: 'Weekly level', series: [{ label: 'Tank', values: [70, 72, 75, 78] }] },
        { type: 'table', columns: ['Day', 'Level'], rows: [['Mon', '70%'], ['Tue', '72%']] },
        { type: 'cards', cards: [{ title: 'No action needed', text: 'Refill in 3 days.' }] },
      ],
    }),
    '```',
  ].join('\n')
  const result = extractRoutineResult(output)
  assert.deepEqual(result.facts.slice(0, 3), ['Water level: 78%', 'Weekly level', '2 rows · 2 cols'])
  assert.deepEqual(result.spark, [70, 72, 75, 78])
  assert.equal(result.hasUi, true)
})

test('plain-text results become a clean excerpt capped at 200 characters', () => {
  const long = `**Report**: ${'the tank is fine and the garden is watered. '.repeat(12)}`
  const result = extractRoutineResult(long)
  assert.equal(result.facts.length, 0)
  assert.equal(result.hasUi, false)
  assert.ok(result.excerpt.length <= 200)
  assert.ok(!result.excerpt.includes('**'))
  assert.equal(extractRoutineResult('system event injected').excerpt, '')
})

test('run summaries choose the right session to open and keep Launchpad clean', () => {
  const named = summarizeRoutineRun(
    { id: 'j1', name: 'Morning report', sessionTarget: { named: 'routine-tank' }, payload: { kind: 'agentTurn' } },
    { startedAtMs: 100, status: 'ok', output: 'Tank at 78%.', sessionKey: 'cron:routine-tank' },
    { originSessionKey: 'session:cyprus', routineName: 'Morning report' },
  )
  assert.equal(named.isMainTarget, false)
  assert.equal(named.openSessionKey, 'cron:routine-tank')
  assert.equal(named.excerpt, 'Tank at 78%.')

  const legacyMain = summarizeRoutineRun(
    { id: 'j2', name: 'Daily report', sessionTarget: 'main', payload: { kind: 'systemEvent' } },
    { startedAtMs: 200, status: 'ok', output: 'system event injected' },
    { originSessionKey: 'session:cyprus', routineName: 'Daily report' },
  )
  assert.equal(legacyMain.isMainTarget, true)
  assert.equal(legacyMain.openSessionKey, 'session:cyprus')
  assert.equal(legacyMain.excerpt, '')
  assert.equal(legacyMain.facts.length, 0)

  const unlinkedMain = summarizeRoutineRun(
    { id: 'j3', name: 'Old routine', sessionTarget: 'main', payload: { kind: 'systemEvent' } },
    { startedAtMs: 300, status: 'error', error: 'boom' },
    null,
  )
  assert.equal(unlinkedMain.openSessionKey, null)
  assert.equal(unlinkedMain.status, 'error')
  assert.equal(unlinkedMain.excerpt, 'boom')
})
