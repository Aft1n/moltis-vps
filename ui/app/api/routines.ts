// Routines: scheduled cron jobs + the periodic heartbeat. RPC names/params mirror the native CronsPage.
import { ref, shallowRef } from 'vue'
import { api } from '~/core/api'
import { useMoltis } from '~/composables/useMoltis'
import { isUnsupportedTargetError, planRoutineCreation, setRoutineOrigin, syncRoutineOriginsFromJobs, targetSessionKey, type RoutineSessionTarget } from '~/utils/routineDelivery'
import { buildReminderJob, type ReminderJobPlan } from '~/utils/reminderParse'
import { asArray, errMsg, useGon } from './shared'

export interface CronSchedule {
  kind: 'cron' | 'every' | 'at' | string
  expr?: string
  tz?: string
  at_ms?: number
  every_ms?: number
}

export interface CronPayload {
  kind: 'systemEvent' | 'agentTurn' | string
  text?: string
  message?: string
  model?: string
  deliver?: boolean
  channel?: string
  to?: string
}

export interface CronJob {
  id: string
  name: string
  enabled: boolean
  system?: boolean
  schedule: CronSchedule
  payload: CronPayload
  sessionTarget?: RoutineSessionTarget | string
  deleteAfterRun?: boolean
  state?: { lastStatus?: string; nextRunAtMs?: number; lastRunAtMs?: number; lastError?: string }
  sandbox?: { enabled?: boolean; image?: string | null }
}

export interface CronStatus {
  running: boolean
  jobCount: number
  enabledCount: number
  nextRunAtMs?: number
}

export interface CronRun {
  jobId?: string
  startedAtMs: number
  finishedAtMs?: number
  status: string
  durationMs: number
  error?: string
  output?: string
  sessionKey?: string
  inputTokens?: number
  outputTokens?: number
}

export interface HeartbeatConfig {
  enabled?: boolean
  every?: string
  model?: string | null
  prompt?: string | null
  ack_max_chars?: number
  deliver?: boolean
  channel?: string | null
  to?: string | null
  active_hours?: { start?: string; end?: string; timezone?: string }
  /** v2 per-turn tool visibility/choice; preserved on save even without dedicated fields. */
  tool_controls?: Record<string, unknown>
  wake_cooldown?: string
  agent_id?: string
  sandbox_enabled?: boolean
  sandbox_image?: string | null
}

export interface HeartbeatStatus {
  promptSource?: 'config' | 'heartbeat_md' | 'default' | string
  job?: CronJob | null
}

export interface ChannelAccount { account_id: string; name?: string; status: string }

/** Fields accepted by `cron.add` and by a `cron.update` patch. */
export interface CronJobInput {
  name: string
  schedule: CronSchedule
  payload: CronPayload
  sessionTarget: RoutineSessionTarget | string
  deleteAfterRun: boolean
  enabled: boolean
  sandbox: { enabled: boolean; image: string | null }
}

export interface CreateForChatInput {
  name: string
  schedule: CronSchedule
  prompt: string
  model?: string
  deliver?: boolean
  channel?: string
  to?: string
  deleteAfterRun?: boolean
  enabled?: boolean
  sandbox?: { enabled: boolean; image: string | null }
  originSessionKey?: string | null
  deliverToOrigin?: boolean
  sessionName?: string
}

const UNIT_MS: Record<string, number> = { seconds: 1000, minutes: 60_000, hours: 3_600_000 }
export const INTERVAL_UNITS = ['seconds', 'minutes', 'hours'] as const
export type IntervalUnit = typeof INTERVAL_UNITS[number]

/** "HH:MM" -> [hour, minute]. */
function splitTime(time: string): [number, number] {
  const [h = 9, m = 0] = time.split(':').map((n) => parseInt(n, 10))
  return [Number.isFinite(h) ? h : 9, Number.isFinite(m) ? m : 0]
}

/** Cron expression for the friendly presets. `custom` returns the raw expression. */
export function cronExpr(preset: string, time = '09:00', expr = ''): string {
  const [h, m] = splitTime(time)
  switch (preset) {
    case 'every5m': return '*/5 * * * *'
    case 'every15m': return '*/15 * * * *'
    case 'hourly': return '0 * * * *'
    case 'daily': return `${m} ${h} * * *`
    case 'weekdays': return `${m} ${h} * * 1-5`
    case 'weekly': return `${m} ${h} * * 1`
    case 'monthly': return `${m} ${h} 1 * *`
    default: return expr
  }
}

export interface SchedulePreset { value: string; label: string }
export const SCHEDULE_PRESETS: SchedulePreset[] = [
  { value: 'every5m', label: 'Every 5 minutes' },
  { value: 'every15m', label: 'Every 15 minutes' },
  { value: 'hourly', label: 'Every hour' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekly', label: 'Every Monday' },
  { value: 'monthly', label: 'Monthly on the 1st' },
  { value: 'custom', label: 'Custom cron expression' },
]
/** Presets that need a time-of-day picker. */
export const TIMED_PRESETS = ['daily', 'weekdays', 'weekly', 'monthly']
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const pad = (n: number) => String(n).padStart(2, '0')

/** Human sentence for a cron expression; falls back to the raw expression when unusual. */
export function describeCron(expr: string, tz?: string): string {
  const f = expr.trim().split(/\s+/)
  let text = expr
  if (f.length === 5) {
    const [mi = '', ho = '', dom = '', mo = '', dow = ''] = f
    const minuteNum = /^\d+$/.test(mi) ? parseInt(mi, 10) : null
    const hourNum = /^\d+$/.test(ho) ? parseInt(ho, 10) : null
    if (mi === '*' && ho === '*' && dom === '*' && mo === '*' && dow === '*') text = 'Every minute'
    else if (mi.startsWith('*/') && ho === '*' && dom === '*' && mo === '*' && dow === '*') text = `Every ${mi.slice(2)} minutes`
    else if (minuteNum != null && ho === '*' && dom === '*' && mo === '*' && dow === '*') text = `Every hour at :${pad(minuteNum)}`
    else if (minuteNum != null && hourNum != null && mo === '*') {
      const at = `${pad(hourNum)}:${pad(minuteNum)}`
      if (dom === '*' && dow === '*') text = `Every day at ${at}`
      else if (dom === '*' && dow === '1-5') text = `Weekdays at ${at}`
      else if (dom === '*' && /^\d$/.test(dow)) text = `Every ${WEEKDAYS[parseInt(dow, 10) % 7] ?? 'day'} at ${at}`
      else if (dom === '*' && dow === '0,6') text = `Weekends at ${at}`
      else if (/^\d+$/.test(dom)) text = `Monthly on the ${ordinal(parseInt(dom, 10))} at ${at}`
    }
  }
  return tz ? `${text} (${tz})` : text
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0] || 'th')
}

function describeEvery(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Invalid interval'
  const units: Array<[number, string]> = [[86_400_000, 'day'], [3_600_000, 'hour'], [60_000, 'minute'], [1000, 'second']]
  for (const [size, label] of units) {
    if (ms >= size) {
      const n = ms / size
      return `Every ${Number.isInteger(n) ? n : n.toFixed(1)} ${label}${n === 1 ? '' : 's'}`
    }
  }
  return 'Every few seconds'
}

/** One friendly line for any schedule, used in lists. */
export function describeSchedule(s: CronSchedule | undefined): string {
  if (!s) return 'No schedule'
  if (s.kind === 'cron') return describeCron(s.expr || '', s.tz)
  if (s.kind === 'every') return describeEvery(s.every_ms ?? 0)
  if (s.kind === 'at' && s.at_ms) return `Once, ${new Date(s.at_ms).toLocaleString()}`
  return JSON.stringify(s)
}

export function everyMs(value: number, unit: string): number {
  return Math.max(1, Math.round(value)) * (UNIT_MS[unit] ?? 60_000)
}

export function formatWhen(ms?: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** ISO value for `<input type="datetime-local">` from epoch ms. */
export function toLocalInput(ms?: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

export function useRoutines() {
  const { rpc, on, onReady } = useMoltis()
  const { gon } = useGon()

  const jobs = shallowRef<CronJob[]>([])
  const status = shallowRef<CronStatus | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const heartbeat = ref<HeartbeatConfig>({})
  const heartbeatStatus = shallowRef<HeartbeatStatus | null>(null)
  const heartbeatRuns = shallowRef<CronRun[]>([])
  const heartbeatLoading = ref(false)

  const channelAccounts = shallowRef<ChannelAccount[]>([])
  const sandboxImages = shallowRef<string[]>([])
  const optionsLoaded = ref(false)

  async function refresh() {
    loading.value = true
    try {
      const [list, st] = await Promise.all([
        rpc('cron.list', {}),
        rpc('cron.status', {}).catch(() => null),
      ])
      jobs.value = asArray<CronJob>(list, 'jobs')
      syncRoutineOriginsFromJobs(jobs.value)
      status.value = (st as CronStatus | null) ?? null
      error.value = null
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }

  async function refreshHeartbeat() {
    heartbeatLoading.value = true
    try {
      const st = await rpc<HeartbeatStatus>('heartbeat.status', {})
      heartbeatStatus.value = st ?? null
      await refreshHeartbeatRuns()
    } catch { /* heartbeat status is optional */ }
    finally {
      heartbeatLoading.value = false
    }
  }

  async function refreshHeartbeatRuns() {
    try {
      const res = await rpc('heartbeat.runs', { limit: 10 }).catch(() => null)
      heartbeatRuns.value = asArray<CronRun>(res, 'runs')
    } catch { /* history is optional */ }
  }

  /** Load auto-complete options for channels and sandbox images (once per page). */
  async function loadOptions() {
    if (optionsLoaded.value) return
    optionsLoaded.value = true
    try {
      const res = await rpc('channels.status', {})
      const channels = asArray<ChannelAccount>(res, 'channels')
      channelAccounts.value = channels.filter((c) => c.status === 'connected')
    } catch { /* channels are optional */ }
    try {
      const res = await api<{ images?: Array<{ tag: string }> }>('/api/images/cached')
      sandboxImages.value = (res?.images ?? []).map((i) => i.tag)
    } catch { /* cached images are optional */ }
  }

  async function create(input: CronJobInput): Promise<CronJob | null> {
    const job = await rpc<CronJob | null>('cron.add', { ...input })
    await refresh()
    return job ?? null
  }

  async function update(id: string, patch: Partial<CronJobInput>): Promise<CronJob | null> {
    const job = await rpc<CronJob | null>('cron.update', { id, patch })
    await refresh()
    return job ?? null
  }

  async function createForChat(input: CreateForChatInput): Promise<{ job: CronJob; isolated: boolean }> {
    const plan = planRoutineCreation({
      name: input.name,
      prompt: input.prompt,
      originSessionKey: input.originSessionKey,
      sessionName: input.sessionName,
      deliverToOrigin: input.deliverToOrigin,
    })
    const payload: CronPayload = {
      kind: 'agentTurn',
      message: plan.message,
      ...(input.model ? { model: input.model } : {}),
      deliver: input.deliver === true,
      ...(input.deliver && input.channel ? { channel: input.channel } : {}),
      ...(input.deliver && input.to ? { to: input.to } : {}),
    }
    const base = {
      name: input.name,
      schedule: input.schedule,
      payload,
      deleteAfterRun: input.deleteAfterRun ?? false,
      enabled: input.enabled ?? true,
      sandbox: input.sandbox ?? { enabled: false, image: null },
    }
    let isolated = false
    let job: CronJob | null = null
    try {
      job = await rpc<CronJob>('cron.add', { ...base, sessionTarget: plan.sessionTarget })
    } catch (e) {
      // Older servers without named targets reject the object form; isolated still runs the turn.
      if (!isUnsupportedTargetError(errMsg(e))) throw e
      isolated = true
      job = await rpc<CronJob>('cron.add', { ...base, sessionTarget: 'isolated' })
    }
    if (job?.id) {
      setRoutineOrigin(job.id, {
        ...plan.origin,
        targetSessionKey: isolated ? targetSessionKey(job.sessionTarget) : plan.origin.targetSessionKey,
      })
    }
    await refresh()
    return { job: job ?? { id: '', name: input.name, enabled: base.enabled, schedule: input.schedule, payload }, isolated }
  }

  /** Create a one-shot "at" reminder job, following the named-routine + origin delivery pattern. */
  async function createReminder(input: { what: string; atMs: number; originSessionKey?: string | null }): Promise<{ job: CronJob; isolated: boolean }> {
    const plan: ReminderJobPlan = buildReminderJob(input)
    const base = {
      name: plan.name,
      schedule: plan.schedule,
      payload: plan.payload,
      deleteAfterRun: plan.deleteAfterRun,
      enabled: plan.enabled,
      sandbox: plan.sandbox,
    }
    let isolated = false
    let job: CronJob | null = null
    try {
      job = await rpc<CronJob>('cron.add', { ...base, sessionTarget: plan.sessionTarget })
    } catch (e) {
      if (!isUnsupportedTargetError(errMsg(e))) throw e
      isolated = true
      job = await rpc<CronJob>('cron.add', { ...base, sessionTarget: 'isolated' })
    }
    if (job?.id) {
      setRoutineOrigin(job.id, {
        ...plan.origin,
        targetSessionKey: isolated ? null : plan.origin.targetSessionKey,
      })
    }
    await refresh()
    return { job: job ?? { id: '', name: plan.name, enabled: true, schedule: plan.schedule, payload: plan.payload }, isolated }
  }

  async function remove(id: string) {
    await rpc('cron.remove', { id })
    await refresh()
  }

  async function runNow(id: string) {
    await rpc('cron.run', { id, force: true })
    await refresh()
  }

  async function setEnabled(id: string, enabled: boolean) {
    await rpc('cron.update', { id, patch: { enabled } })
    await refresh()
  }

  async function runs(id: string, limit?: number): Promise<CronRun[]> {
    const res = await rpc('cron.runs', { id, ...(limit ? { limit } : {}) })
    return asArray<CronRun>(res, 'runs')
  }

  async function saveHeartbeat(config: HeartbeatConfig) {
    await rpc('heartbeat.update', { ...config })
    heartbeat.value = { ...config }
    await Promise.all([refreshHeartbeat(), refresh()])
  }

  async function runHeartbeat() {
    await rpc('heartbeat.run', {}, 300_000)
    await Promise.all([refreshHeartbeat(), refresh()])
  }

  function loadHeartbeatConfig() {
    const cfg = gon.value?.heartbeat_config as unknown as HeartbeatConfig | null | undefined
    heartbeat.value = cfg ? { ...cfg } : {}
  }

  on('cron', () => { void refresh() })
  onReady(() => { void refresh() })

  return {
    jobs, status, loading, error, refresh,
    heartbeat, heartbeatStatus, heartbeatRuns, heartbeatLoading,
    refreshHeartbeat, refreshHeartbeatRuns, loadHeartbeatConfig, saveHeartbeat, runHeartbeat,
    channelAccounts, sandboxImages, loadOptions,
    create, createForChat, createReminder, update, remove, runNow, setEnabled, runs,
  }
}
