// Morning briefing routine template: a calm, calendar-less daily summary built from memory,
// open reminders and (only when the user gave a city) weather.
import type { CronJob } from '~/api/routines'

export const BRIEFING_NAME = 'Morning briefing'

export function isBriefingJob(job: Pick<CronJob, 'name' | 'system'>): boolean {
  return !job.system && /morning\s+brief/i.test(job.name || '')
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

export function briefingTimeFromExpr(expr: string | undefined, fallback = '09:00'): string {
  const parts = (expr || '').trim().split(/\s+/)
  if (parts.length !== 5) return fallback
  const minute = /^\d+$/.test(parts[0] || '') ? parseInt(parts[0] || '0', 10) : NaN
  const hour = /^\d+$/.test(parts[1] || '') ? parseInt(parts[1] || '0', 10) : NaN
  if (!Number.isFinite(minute) || !Number.isFinite(hour) || hour > 23 || minute > 59) return fallback
  return `${pad(hour)}:${pad(minute)}`
}

/** Concise prompt for the daily briefing turn. No calendar exists, so it must not be invented. */
export function buildBriefingPrompt(city?: string): string {
  const place = (city || '').trim()
  const weatherLine = place
    ? `- Weather for ${place}: today's condition and high/low.`
    : '- Weather: skip it unless I have told you my city in memory; never guess a location.'
  return [
    'Write my morning briefing in a calm, concise way (5 lines or fewer, one or two sentences each).',
    '- Greet me with today\'s weekday and date.',
    '- Use MEMORY.md and what you know about me for priorities and anything important today. Do not invent facts or events.',
    `- Use the cron tool (action "list") to check my open one-shot reminders ("at" jobs) for today; mention those still upcoming.`,
    weatherLine,
    '- I have NOT connected a calendar: do not claim to have checked one and do not invent appointments.',
    '- End with one small, practical suggestion for the day.',
    'Keep it short enough to read over coffee.',
  ].join('\n')
}

export function briefingPromptForEdit(job: Pick<CronJob, 'payload'>): string {
  const raw = job.payload?.kind === 'agentTurn' ? job.payload.message || job.payload.text || '' : job.payload?.text || job.payload?.message || ''
  return raw
}
