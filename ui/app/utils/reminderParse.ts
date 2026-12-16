// One-shot reminders: natural-time parsing, quick picks, and the cron.add payload builder.
// Mirrors the routine-origin pattern: a named routine chat runs the turn and sends its answer
// back to the chat that created the reminder via sessions_send.
import {
  namedTarget, newRoutineSessionName, ROUTINE_DELIVERY_MARKER, routinePromptHash, routinePromptHead,
  type RoutineOrigin, type RoutineSessionTarget,
} from './routineDelivery.ts'

const MINUTE = 60_000
const HOUR = 3_600_000

export type QuickPickId = '1h' | 'tonight' | 'tomorrow'
export interface ReminderQuickPick { id: QuickPickId; label: string; atMs: number }
export interface ParsedReminder { isReminder: boolean; what: string; atMs: number | null; whenText: string }

export interface ReminderJobPlan {
  name: string
  schedule: { kind: 'at'; at_ms: number }
  payload: { kind: 'agentTurn'; message: string; deliver: false }
  sessionTarget: RoutineSessionTarget
  deleteAfterRun: true
  enabled: true
  sandbox: { enabled: false; image: null }
  sessionName: string
  origin: RoutineOrigin
}

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** Local wall-clock time `daysAhead` days from `nowMs`, at hour:minute, as epoch ms. */
export function localDateAt(nowMs: number, daysAhead: number, hour: number, minute = 0): number {
  const d = new Date(nowMs)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + daysAhead, hour, minute, 0, 0).getTime()
}

/** Quick picks shown in the reminder sheet. All times are local wall-clock. */
export function reminderQuickPicks(nowMs = Date.now()): ReminderQuickPick[] {
  const todayEvening = localDateAt(nowMs, 0, 20, 0)
  const tonight = todayEvening > nowMs + MINUTE ? todayEvening : localDateAt(nowMs, 1, 20, 0)
  return [
    { id: '1h', label: 'In 1 hour', atMs: nowMs + HOUR },
    { id: 'tonight', label: 'Tonight', atMs: tonight },
    { id: 'tomorrow', label: 'Tomorrow 9:00', atMs: localDateAt(nowMs, 1, 9, 0) },
  ]
}

function parseClock(hourRaw: string, minuteRaw: string | undefined, ampmRaw: string | undefined): { hour: number; minute: number } | null {
  let hour = parseInt(hourRaw, 10)
  const minute = minuteRaw ? parseInt(minuteRaw, 10) : 0
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute < 0 || minute > 59) return null
  const ampm = ampmRaw?.toLowerCase()
  if (ampm) {
    if (hour < 1 || hour > 12) return null
    if (ampm === 'pm' && hour !== 12) hour += 12
    if (ampm === 'am' && hour === 12) hour = 0
  } else if (hour > 23) {
    return null
  }
  return { hour, minute }
}

function afterTime(baseMs: number, hour: number, minute: number): number {
  return localDateAt(baseMs, 0, hour, minute)
}

/** Parse "remind me …" text into a what/time suggestion. Never throws. */
export function parseReminderText(input: string, nowMs = Date.now()): ParsedReminder {
  const text = (input || '').trim()
  const isReminder = /\bremind me\b/i.test(text)
  if (!isReminder) return { isReminder: false, what: text, atMs: null, whenText: '' }

  let rest = text.replace(/^.*?\bremind me\b/i, '').trim()
  let atMs: number | null = null
  let whenText = ''
  const take = (re: RegExp, compute: (m: RegExpMatchArray) => number | null) => {
    if (atMs !== null) return
    const m = rest.match(re)
    if (!m) return
    const value = compute(m)
    if (value === null || !Number.isFinite(value)) return
    atMs = value
    whenText = m[0].trim()
    rest = `${rest.slice(0, m.index ?? 0)} ${rest.slice((m.index ?? 0) + m[0].length)}`.trim()
  }

  // in 30 minutes / in 2 hours / in 1 day
  take(/\bin\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d)\b/i, (m) => {
    const n = parseFloat(m[1] || '')
    const unit = (m[2] || '').toLowerCase()
    const ms = unit.startsWith('h') ? HOUR : unit.startsWith('d') ? 24 * HOUR : MINUTE
    return Number.isFinite(n) && n > 0 ? nowMs + Math.round(n * ms) : null
  })

  // 2026-12-17 09:00 (optional time)
  take(/\b(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?\b/, (m) => {
    const y = parseInt(m[1] || '', 10)
    const mo = parseInt(m[2] || '', 10) - 1
    const d = parseInt(m[3] || '', 10)
    const h = m[4] !== undefined ? parseInt(m[4], 10) : 9
    const mi = m[5] !== undefined ? parseInt(m[5], 10) : 0
    const dt = new Date(y, mo, d, h, mi, 0, 0)
    return Number.isNaN(dt.valueOf()) ? null : dt.getTime()
  })

  // tomorrow at 9 / tomorrow 09:30 / tomorrow
  take(/\btomorrow\b(?:\s+at)?(?:\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/i, (m) => {
    if (m[1] === undefined) return localDateAt(nowMs, 1, 9, 0)
    const clock = parseClock(m[1], m[2], m[3])
    return clock ? localDateAt(nowMs, 1, clock.hour, clock.minute) : null
  })

  // tonight at 8pm / tonight
  take(/\btonight\b(?:\s+at)?(?:\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/i, (m) => {
    const clock = m[1] !== undefined ? parseClock(m[1], m[2], m[3]) : { hour: 20, minute: 0 }
    if (!clock) return null
    const today = afterTime(nowMs, clock.hour, clock.minute)
    return today > nowMs ? today : localDateAt(nowMs, 1, clock.hour, clock.minute)
  })

  // today at 5pm / today
  take(/\btoday\b(?:\s+at)?(?:\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/i, (m) => {
    const clock = m[1] !== undefined ? parseClock(m[1], m[2], m[3]) : { hour: 9, minute: 0 }
    return clock ? afterTime(nowMs, clock.hour, clock.minute) : null
  })

  // at 5pm / at 17:30
  take(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i, (m) => {
    const clock = parseClock(m[1] || '', m[2], m[3])
    if (!clock) return null
    const today = afterTime(nowMs, clock.hour, clock.minute)
    return today > nowMs ? today : localDateAt(nowMs, 1, clock.hour, clock.minute)
  })

  let what = rest
    .replace(/^(?:on|at|in|by)\s+/i, '')
    .replace(/^(?:to|about|that|:|-|,|\s)+/i, '')
    .replace(/^(?:to|about|that|:|-|,|\s)+/i, '')
    .replace(/^[,:;\-–—\s]+|[,:;\-–—\s]+$/g, '')
    .trim()
  // "remind me" alone carries no action; the sheet still asks for one.
  if (/^(?:to|about|that)$/i.test(what)) what = ''
  return { isReminder: true, what, atMs, whenText }
}

function truncateName(what: string): string {
  const clean = what.replace(/\s+/g, ' ').trim()
  return clean.length > 52 ? `${clean.slice(0, 51).trimEnd()}…` : clean
}

export function reminderDeliveryInstruction(originSessionKey: string): string {
  const key = originSessionKey.trim()
  return `${ROUTINE_DELIVERY_MARKER} REQUIRED FINAL STEP. Before you finish, call the sessions_send tool with key "${key}" and message with your short reminder text. Do not finish without calling sessions_send.`
}

export function reminderPrompt(what: string, originSessionKey?: string | null): string {
  const base = `Send a short, friendly reminder about: ${what.trim()}\nKeep it to one or two sentences.`
  const key = (originSessionKey || '').trim()
  return key && !key.startsWith('cron:') ? `${base}${reminderDeliveryInstruction(key)}` : base
}

export function buildReminderJob(input: {
  what: string
  atMs: number
  originSessionKey?: string | null
  nowMs?: number
  sessionName?: string
  sessionTarget?: RoutineSessionTarget
}): ReminderJobPlan {
  const what = input.what.replace(/\s+/g, ' ').trim()
  if (!what) throw new Error('Tell me what to remind you about.')
  if (!Number.isFinite(input.atMs) || input.atMs <= (input.nowMs ?? Date.now())) {
    throw new Error('Pick a time in the future.')
  }
  const originSessionKey = (input.originSessionKey || 'main').trim() || 'main'
  const name = `Reminder: ${truncateName(what)}`
  const sessionName = input.sessionName?.trim() || newRoutineSessionName(`reminder ${what}`)
  const message = reminderPrompt(what, originSessionKey)
  return {
    name,
    schedule: { kind: 'at', at_ms: Math.round(input.atMs) },
    payload: { kind: 'agentTurn', message, deliver: false },
    sessionTarget: input.sessionTarget ?? namedTarget(sessionName),
    deleteAfterRun: true,
    enabled: true,
    sandbox: { enabled: false, image: null },
    sessionName,
    origin: {
      originSessionKey,
      routineName: name,
      targetSessionKey: `cron:${sessionName}`,
      promptHead: routinePromptHead(message),
      promptHash: routinePromptHash(message),
      updatedAt: input.nowMs ?? Date.now(),
    },
  }
}
