import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildReminderJob, parseReminderText, reminderDeliveryInstruction, reminderPrompt, reminderQuickPicks,
} from './reminderParse.ts'
import { parseRoutineOriginFromPrompt, stripOriginDelivery } from './routineDelivery.ts'
import { briefingTimeFromExpr, buildBriefingPrompt, isBriefingJob } from './briefing.ts'

// Wednesday 16 Dec 2026, 10:00 local.
const NOW = new Date(2026, 11, 16, 10, 0, 0, 0).getTime()

test('quick picks resolve to local wall-clock times from a fixed now', () => {
  const picks = reminderQuickPicks(NOW)
  assert.deepEqual(picks.map((p) => p.id), ['1h', 'tonight', 'tomorrow'])
  assert.equal(picks[0]!.atMs, NOW + 3_600_000)
  assert.equal(picks[1]!.atMs, new Date(2026, 11, 16, 20, 0).getTime())
  assert.equal(picks[2]!.atMs, new Date(2026, 11, 17, 9, 0).getTime())

  // After 20:00, tonight becomes tomorrow evening rather than a past time.
  const late = new Date(2026, 11, 16, 22, 15).getTime()
  const latePicks = reminderQuickPicks(late)
  assert.equal(latePicks[1]!.atMs, new Date(2026, 11, 17, 20, 0).getTime())
  assert.ok(latePicks.every((p) => p.atMs > late))
})

test('parses common remind-me phrases into what and a future time', () => {
  const inHour = parseReminderText('remind me in 2 hours to call mom', NOW)
  assert.equal(inHour.isReminder, true)
  assert.equal(inHour.what, 'call mom')
  assert.equal(inHour.atMs, NOW + 2 * 3_600_000)

  const tomorrow = parseReminderText('Remind me tomorrow at 9:30 to send the invoice', NOW)
  assert.equal(tomorrow.what, 'send the invoice')
  assert.equal(tomorrow.atMs, new Date(2026, 11, 17, 9, 30).getTime())

  const tonight = parseReminderText('remind me tonight at 8pm about the laundry', NOW)
  assert.equal(tonight.what, 'the laundry')
  assert.equal(tonight.atMs, new Date(2026, 11, 16, 20, 0).getTime())

  const atFive = parseReminderText('remind me at 5pm to book the dentist', NOW)
  assert.equal(atFive.what, 'book the dentist')
  assert.equal(atFive.atMs, new Date(2026, 11, 16, 17, 0).getTime())

  // A clock time already past rolls to tomorrow.
  const morning = new Date(2026, 11, 16, 18, 0).getTime()
  const rolled = parseReminderText('remind me at 9am to stretch', morning)
  assert.equal(rolled.atMs, new Date(2026, 11, 17, 9, 0).getTime())

  const iso = parseReminderText('remind me on 2026-12-20 14:45 to renew the domain', NOW)
  assert.equal(iso.atMs, new Date(2026, 11, 20, 14, 45).getTime())
  assert.equal(iso.what, 'renew the domain')

  const notReminder = parseReminderText('call mom later', NOW)
  assert.equal(notReminder.isReminder, false)
  assert.equal(notReminder.atMs, null)
})

test('reminder job builder emits cron.add kind at with named target and origin delivery', () => {
  const atMs = NOW + 3_600_000
  const plan = buildReminderJob({ what: 'call mom', atMs, originSessionKey: 'session:test', nowMs: NOW, sessionName: 'routine-reminder-test' })
  assert.deepEqual(plan.schedule, { kind: 'at', at_ms: atMs })
  assert.equal(plan.deleteAfterRun, true)
  assert.equal(plan.enabled, true)
  assert.equal(plan.payload.kind, 'agentTurn')
  assert.equal(plan.payload.deliver, false)
  assert.deepEqual(plan.sessionTarget, { named: 'routine-reminder-test' })
  assert.equal(plan.origin.originSessionKey, 'session:test')
  assert.equal(plan.origin.targetSessionKey, 'cron:routine-reminder-test')
  assert.match(plan.name, /^Reminder: call mom/)
  assert.match(plan.payload.message, /call mom/)
  assert.match(plan.payload.message, /sessions_send.*session:test/)
  assert.equal(parseRoutineOriginFromPrompt(plan.payload.message), 'session:test')
  assert.ok(!stripOriginDelivery(plan.payload.message).includes('sessions_send'))
  // The prompt is short and the 52-char name cap keeps long reminder text readable.
  const long = buildReminderJob({ what: 'a'.repeat(120), atMs, originSessionKey: 'main', nowMs: NOW, sessionName: 'routine-reminder-long' })
  assert.ok(long.name.length <= 64)
  assert.equal(parseRoutineOriginFromPrompt(long.payload.message), 'main')
})

test('reminder builder rejects empty text and past times', () => {
  assert.throws(() => buildReminderJob({ what: '  ', atMs: NOW + 1000, nowMs: NOW }), /what to remind/)
  assert.throws(() => buildReminderJob({ what: 'x', atMs: NOW, nowMs: NOW }), /future/)
  assert.throws(() => buildReminderJob({ what: 'x', atMs: NOW - 1, nowMs: NOW }), /future/)
})

test('reminder prompt only adds delivery for real session keys', () => {
  assert.ok(!reminderPrompt('stretch', 'cron:routine-x').includes('sessions_send'))
  assert.ok(!reminderPrompt('stretch', '').includes('sessions_send'))
  assert.ok(reminderPrompt('stretch', 'main').includes(reminderDeliveryInstruction('main')))
})

test('morning briefing template reads time, stays calendar-less and names the city only when given', () => {
  assert.equal(isBriefingJob({ name: 'Morning briefing', system: false }), true)
  assert.equal(isBriefingJob({ name: 'Morning briefing', system: true }), false)
  assert.equal(isBriefingJob({ name: 'Weekly check-in', system: false }), false)
  assert.equal(briefingTimeFromExpr('15 8 * * *'), '08:15')
  assert.equal(briefingTimeFromExpr('bad'), '09:00')
  const noCity = buildBriefingPrompt()
  assert.match(noCity, /MEMORY\.md/)
  assert.match(noCity, /calendar/i)
  assert.match(noCity, /cron tool/)
  assert.doesNotMatch(noCity, /Weather for/)
  assert.match(buildBriefingPrompt('Limassol'), /Weather for Limassol/)
})
