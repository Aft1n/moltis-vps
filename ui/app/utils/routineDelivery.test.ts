import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ROUTINE_ORIGINS_KEY, detectRoutinePrompt, extractRoutineResult, getRoutineOrigin, isMainRoutine,
  isRoutineActivity, isRoutineOriginSessionKey, isRoutinePromptText, isRoutineSessionKey,
  namedTarget, namedTargetName, newRoutineSessionName, parseRoutineOriginFromPrompt, planRetarget,
  planRoutineCreation, readRoutineOrigins, rederiveRoutinePrompts, routinePromptHash, routineSlug,
  setRoutineOrigin, stripOriginDelivery, summarizeRoutineRun, syncRoutineOriginsFromJobs, targetKind,
  targetLabel, targetSessionKey, withOriginDelivery,
} from './routineDelivery.ts'
import { buildRecap } from './ephemeral.ts'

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
  assert.match(delivered, /REQUIRED FINAL STEP/)
  assert.match(delivered, /sessions_send/)
  assert.match(delivered, /key "session:cyprus"/)
  assert.match(delivered, /Routine report: <your complete final report>/)
  assert.match(delivered, /Do not finish without calling sessions_send/)
  assert.equal(withOriginDelivery(delivered, 'session:cyprus'), delivered)
  assert.equal(stripOriginDelivery(delivered), prompt)
  assert.equal(withOriginDelivery(prompt, 'main'), prompt)
  assert.equal(withOriginDelivery(prompt, 'cron:routine-x'), prompt)
  assert.equal(withOriginDelivery(prompt, ''), prompt)
})

test('origin sync parses RPC-retargeted job text and rebuilds metadata', () => {
  const storage = memoryStorage()
  const job = {
    id: 'job-rpc',
    name: 'Solis routine',
    sessionTarget: { named: 'routine-solis-watertank' },
    payload: { kind: 'agentTurn', message: withOriginDelivery('Scan marketplaces.', 'session:93750355-0a76-4aa0-b7fb-2e1153669560') },
  }
  assert.equal(parseRoutineOriginFromPrompt(job.payload.message), 'session:93750355-0a76-4aa0-b7fb-2e1153669560')
  assert.equal(parseRoutineOriginFromPrompt('plain prompt'), null)
  const map = syncRoutineOriginsFromJobs([job], storage)
  assert.equal(map['job-rpc']?.originSessionKey, 'session:93750355-0a76-4aa0-b7fb-2e1153669560')
  assert.equal(map['job-rpc']?.targetSessionKey, 'cron:routine-solis-watertank')
  assert.equal(map['job-rpc']?.promptHead, 'Scan marketplaces.')
  assert.equal(map['job-rpc']?.promptHash, routinePromptHash('Scan marketplaces.'))
  assert.equal(getRoutineOrigin('job-rpc', storage)?.routineName, 'Solis routine')
  assert.equal(isRoutineOriginSessionKey('session:93750355-0a76-4aa0-b7fb-2e1153669560', storage), true)
})

test('routine prompt detection folds cron prompts, sessions_send reports and old systemEvent prompts', () => {
  const storage = memoryStorage()
  const origin = 'session:93750355-0a76-4aa0-b7fb-2e1153669560'
  syncRoutineOriginsFromJobs([
    {
      id: 'job-solis',
      name: 'Solis routine',
      sessionTarget: { named: 'routine-solis-watertank' },
      payload: { kind: 'agentTurn', message: withOriginDelivery('Scan marketplaces for a Solis tank.', origin) },
    },
    {
      id: 'job-main',
      name: 'Old Launchpad report',
      sessionTarget: 'main',
      payload: { kind: 'systemEvent', text: 'Morning task: scan the second-hand marketplaces of Europe for a tank.' },
    },
  ], storage)

  assert.deepEqual(detectRoutinePrompt(withOriginDelivery('Scan marketplaces for a Solis tank.', origin), 'cron:routine-solis-watertank', storage), { kind: 'prompt', routineName: 'Solis routine' })
  assert.deepEqual(detectRoutinePrompt('Routine report: nothing new today.', origin, storage), { kind: 'report', routineName: 'Solis routine' })
  assert.deepEqual(detectRoutinePrompt('[From: Routine: Solis routine]\n\nRoutine report: nothing new today.', origin, storage), { kind: 'report', routineName: 'Solis routine' })
  assert.deepEqual(detectRoutinePrompt('Morning task: scan the second-hand marketplaces of Europe for a tank.', 'main', storage), { kind: 'prompt', routineName: 'Old Launchpad report' })
  assert.deepEqual(detectRoutinePrompt('Events occurred since your last check. Review them.\n\n- Cron job fired [cron:abc]', 'main', storage), { kind: 'prompt', routineName: 'Old Launchpad report' })
  assert.deepEqual(detectRoutinePrompt('anything at all', 'cron:routine-x', storage), { kind: 'prompt', routineName: undefined })
  assert.equal(detectRoutinePrompt('normal user message', origin, storage), null)
  assert.equal(detectRoutinePrompt('normal user message', 'main', storage), null)

  // Real origin shape: sessions_send with a long [From: ...] context and a Routine report body.
  const liveOriginMessage = `[From: Morning marketplace scan for Solis Grind & Infuse Compact (Typ 1018) replacement water tank]\n\nRoutine report: **Solis 1018 water-tank scan**\n\nNothing new.`
  assert.deepEqual(detectRoutinePrompt(liveOriginMessage, origin, storage), { kind: 'report', routineName: 'Solis routine' })
  // Older sessions_send message into a known origin without the Routine report prefix still folds.
  assert.deepEqual(detectRoutinePrompt('[From: routine]\n\nNothing new.', origin, storage), { kind: 'report', routineName: 'Solis routine' })
  // Legacy systemEvent in main: user role, no marker, matching by normalized hash/head keeps the routine name.
  assert.deepEqual(detectRoutinePrompt('  MORNING TASK:   scan the second-hand marketplaces of Europe for a tank. ', 'main', storage), { kind: 'prompt', routineName: 'Old Launchpad report' })
  // Wrapped cron prefixes fold.
  assert.deepEqual(detectRoutinePrompt('[Cron: morning scan]\n\nCheck the tank.', 'main', storage), { kind: 'prompt', routineName: 'Old Launchpad report' })
  // A long prompt in a cron:* session with no marker still folds.
  assert.deepEqual(detectRoutinePrompt('x'.repeat(600), 'cron:routine-legacy', storage), { kind: 'prompt', routineName: undefined })
  assert.equal(isRoutinePromptText('Morning task: scan the second-hand marketplaces of Europe for a tank.', storage), true)
  assert.equal(extractRoutineResult('Morning task: scan the second-hand marketplaces of Europe for a tank.', storage).excerpt, '')

  const cached: Array<{ role: string; text: string; routinePrompt?: { kind: 'prompt' | 'report'; routineName?: string } }> = [
    { role: 'user', text: 'Morning task: scan the second-hand marketplaces of Europe for a tank.' },
    { role: 'user', text: 'normal user message' },
    { role: 'assistant', text: 'answer' },
  ]
  const rederived = rederiveRoutinePrompts(cached, 'main', storage)
  assert.equal(rederived[0]?.routinePrompt?.kind, 'prompt')
  assert.equal(rederived[0]?.routinePrompt?.routineName, 'Old Launchpad report')
  assert.equal(rederived[1]?.routinePrompt, undefined)

  const recap = buildRecap([
    { role: 'user', text: 'Routine report: hidden', routinePrompt: { kind: 'report' } },
    { role: 'assistant', text: 'The tank is steady.' },
  ], 2)
  assert.deepEqual(recap.lines, ['Assistant: The tank is steady.'])
})

test('edited prompt after a run still folds via prompt signature history', () => {
  const storage = memoryStorage()
  syncRoutineOriginsFromJobs([
    { id: 'job-edit', name: 'Tank scan', sessionTarget: 'main', payload: { kind: 'systemEvent', text: 'Original long prompt about the tank.' } },
  ], storage)
  // Job prompt is edited later; old runs in main still carry the original prompt.
  syncRoutineOriginsFromJobs([
    { id: 'job-edit', name: 'Tank scan', sessionTarget: 'main', payload: { kind: 'systemEvent', text: 'Edited prompt with different opening words.' } },
  ], storage)
  assert.deepEqual(detectRoutinePrompt('Original long prompt about the tank.', 'main', storage), { kind: 'prompt', routineName: 'Tank scan' })
  assert.deepEqual(detectRoutinePrompt('Edited prompt with different opening words.', 'main', storage), { kind: 'prompt', routineName: 'Tank scan' })
})

test('first user message of each run in a routine-targeted session folds even without a text match', () => {
  const storage = memoryStorage()
  setRoutineOrigin('job-target', { originSessionKey: '', routineName: 'Daily report', targetSessionKey: 'session:custom-target' }, storage)
  const msgs: Array<{ role: string; text?: string; routinePrompt?: { kind: 'prompt' | 'report'; routineName?: string } }> = [
    { role: 'user', text: 'Any custom prompt text' },
    { role: 'user', text: 'Another consecutive user line' },
    { role: 'assistant', text: 'Report reply' },
    { role: 'user', text: 'Next run prompt' },
    { role: 'assistant', text: 'Next reply' },
  ]
  const out = rederiveRoutinePrompts(msgs, 'session:custom-target', storage)
  assert.equal(out[0]?.routinePrompt?.kind, 'prompt')
  assert.equal(out[0]?.routinePrompt?.routineName, 'Daily report')
  assert.equal(out[1]?.routinePrompt, undefined)
  assert.equal(out[3]?.routinePrompt?.kind, 'prompt')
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
  assert.equal(named.openSessionKey, 'session:cyprus')
  assert.equal(named.routineSessionKey, 'cron:routine-tank')
  assert.equal(named.excerpt, 'Tank at 78%.')

  const noOrigin = summarizeRoutineRun(
    { id: 'j1b', name: 'No origin', sessionTarget: { named: 'routine-tank' }, payload: { kind: 'agentTurn' } },
    { startedAtMs: 100, status: 'ok', output: 'Tank at 78%.', sessionKey: 'cron:routine-tank' },
    null,
  )
  assert.equal(noOrigin.openSessionKey, 'cron:routine-tank')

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
