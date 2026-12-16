<script setup lang="ts">
import { errMsg } from '~/api/shared'
import { useModels, modelLabel } from '~/api/models'
import {
  INTERVAL_UNITS, SCHEDULE_PRESETS, TIMED_PRESETS,
  cronExpr, describeSchedule, everyMs, formatWhen, toLocalInput,
  useRoutines,
  type CronJob, type CronJobInput, type CronRun, type CronSchedule, type HeartbeatConfig,
} from '~/api/routines'
import {
  getRoutineOrigin, isUnsupportedTargetError, namedTarget, namedTargetName, newRoutineSessionName,
  setRoutineOrigin, stripOriginDelivery, targetKind, targetLabel, targetSessionKey, withOriginDelivery,
} from '~/utils/routineDelivery'
import { BRIEFING_NAME, buildBriefingPrompt } from '~/utils/briefing'
import { browserTimezone } from '~/utils/reminderParse'
import ReminderUpcoming from '~/components/reminders/ReminderUpcoming.vue'

const route = useRoute()
const originSessionKey = computed(() => (typeof route.query.session === 'string' ? route.query.session : ''))

const toast = useToast()
const { confirm } = useConfirm()
const {
  jobs, status, loading, error, refresh,
  create, update, remove, runNow, setEnabled, runs,
  heartbeat, heartbeatStatus, heartbeatRuns, heartbeatLoading,
  refreshHeartbeat, loadHeartbeatConfig, saveHeartbeat, runHeartbeat,
  channelAccounts, sandboxImages, loadOptions,
} = useRoutines()
const { choices } = useModels()

const tab = ref('jobs')
const visibleJobs = computed(() => jobs.value.filter((j) => !j.system))
const tabs = computed(() => [
  { value: 'jobs', label: 'Routines', icon: 'lucide:alarm-clock', count: visibleJobs.value.length },
  { value: 'heartbeat', label: 'Heartbeat', icon: 'lucide:activity' },
])

/* ── Job form ─────────────────────────────────────────────── */
interface JobForm {
  id?: string
  name: string
  enabled: boolean
  schedKind: string
  preset: string
  time: string
  expr: string
  tz: string
  interval: string
  unit: string
  at: string
  payloadKind: string
  message: string
  model: string
  sessionTarget: string
  sessionName: string
  execution: string
  sandboxImage: string
  deleteAfterRun: boolean
  deliver: boolean
  channel: string
  to: string
}

function emptyForm(): JobForm {
  return {
    name: '', enabled: true, schedKind: 'cron', preset: 'daily', time: '09:00', expr: '', tz: '',
    interval: '30', unit: 'minutes', at: '', payloadKind: 'agentTurn', message: '', model: '',
    sessionTarget: 'routine', sessionName: '', execution: 'sandbox', sandboxImage: '', deleteAfterRun: false,
    deliver: false, channel: '', to: '',
  }
}

const form = ref<JobForm | null>(null)
const sheetOpen = computed({ get: () => !!form.value, set: (v) => { if (!v) form.value = null } })
const saving = ref(false)
const formError = ref('')

function formFromJob(job: CronJob): JobForm {
  const f = emptyForm()
  f.id = job.id
  f.name = job.name
  f.enabled = job.enabled
  f.schedKind = job.schedule.kind === 'every' ? 'every' : job.schedule.kind === 'at' ? 'at' : 'cron'
  const expr = job.schedule.expr || ''
  f.expr = expr
  f.tz = job.schedule.tz || ''
  f.preset = presetFromExpr(expr)
  const parts = expr.trim().split(/\s+/)
  if (parts.length === 5 && /^\d+$/.test(parts[0] || '') && /^\d+$/.test(parts[1] || ''))
    f.time = `${String(parseInt(parts[1] ?? '0', 10)).padStart(2, '0')}:${String(parseInt(parts[0] ?? '0', 10)).padStart(2, '0')}`
  const ms = job.schedule.kind === 'every' ? job.schedule.every_ms || 60_000 : 60_000
  if (ms >= 3_600_000 && ms % 3_600_000 === 0) { f.unit = 'hours'; f.interval = String(ms / 3_600_000) }
  else if (ms >= 60_000 && ms % 60_000 === 0) { f.unit = 'minutes'; f.interval = String(ms / 60_000) }
  else { f.unit = 'seconds'; f.interval = String(Math.max(1, Math.round(ms / 1000))) }
  f.at = toLocalInput(job.schedule.at_ms)
  f.payloadKind = job.payload.kind === 'agentTurn' ? 'agentTurn' : 'systemEvent'
  f.message = stripOriginDelivery(job.payload.text || job.payload.message || '')
  f.model = job.payload.model || ''
  const kind = targetKind(job.sessionTarget)
  f.sessionTarget = kind === 'main' ? 'main' : kind === 'named' ? 'routine' : 'isolated'
  f.sessionName = namedTargetName(job.sessionTarget) || ''
  f.execution = job.sandbox?.enabled === false ? 'host' : 'sandbox'
  f.sandboxImage = job.sandbox?.image || ''
  f.deleteAfterRun = !!job.deleteAfterRun
  f.deliver = job.payload.deliver === true
  f.channel = job.payload.channel || ''
  f.to = job.payload.to || ''
  return f
}

function presetFromExpr(expr: string): string {
  const p = expr.trim().split(/\s+/)
  if (p.length !== 5) return 'custom'
  if (p[0] === '*/5' && p.slice(1).every((x) => x === '*')) return 'every5m'
  if (p[0] === '*/15' && p.slice(1).every((x) => x === '*')) return 'every15m'
  if (p[0] === '0' && p[1] === '*' && p[2] === '*' && p[3] === '*' && p[4] === '*') return 'hourly'
  if (/^\d+$/.test(p[0] || '') && /^\d+$/.test(p[1] || '') && p[3] === '*') {
    if (p[2] === '*' && p[4] === '*') return 'daily'
    if (p[2] === '*' && p[4] === '1-5') return 'weekdays'
    if (p[2] === '*' && p[4] === '1') return 'weekly'
    if (p[4] === '*') return 'monthly'
  }
  return 'custom'
}

function newJob() {
  form.value = emptyForm()
  formError.value = ''
}
function fillBriefingTemplate() {
  if (!form.value) return
  form.value.name = BRIEFING_NAME
  form.value.schedKind = 'cron'
  form.value.preset = 'daily'
  form.value.time = '09:00'
  form.value.tz = browserTimezone()
  form.value.payloadKind = 'agentTurn'
  form.value.message = buildBriefingPrompt()
  form.value.sessionTarget = 'routine'
  form.value.deleteAfterRun = false
}
function editJob(job: CronJob) {
  form.value = formFromJob(job)
  formError.value = ''
}

const formSchedule = computed<CronSchedule>(() => {
  const f = form.value
  if (!f) return { kind: 'cron', expr: '' }
  if (f.schedKind === 'every') return { kind: 'every', every_ms: everyMs(Number(f.interval) || 1, f.unit) }
  if (f.schedKind === 'at') return { kind: 'at', at_ms: f.at ? new Date(f.at).getTime() : 0 }
  return { kind: 'cron', expr: f.preset === 'custom' ? f.expr : cronExpr(f.preset, f.time), tz: f.tz || undefined }
})
const preview = computed(() => {
  const f = form.value
  if (!f) return ''
  if (f.schedKind === 'at' && !f.at) return 'Pick a date and time'
  const text = describeSchedule(formSchedule.value)
  return text || 'No schedule yet'
})
const timedPreset = computed(() => !!form.value && TIMED_PRESETS.includes(form.value.preset))
const modelOptions = computed(() => choices.value.map((m) => ({ value: m.id, label: modelLabel(m), hint: m.provider })))
const imageOptions = computed(() => sandboxImages.value.map((tag) => ({ value: tag, label: tag })))
const channelOptions = computed(() => channelAccounts.value.map((c) => ({ value: c.account_id, label: c.name || c.account_id })))

function setPayloadKind(value: string | number | null | undefined) {
  if (!form.value) return
  const kind = String(value ?? 'systemEvent')
  form.value.payloadKind = kind
  form.value.sessionTarget = kind === 'systemEvent' ? 'main' : (form.value.sessionTarget === 'main' ? 'routine' : form.value.sessionTarget)
}
function setSessionTarget(value: string | number | null | undefined) {
  if (!form.value) return
  const target = String(value ?? 'routine')
  form.value.sessionTarget = target
  if (target === 'main') form.value.payloadKind = 'systemEvent'
  else if (form.value.payloadKind === 'systemEvent') form.value.payloadKind = 'agentTurn'
}

async function saveJob() {
  const f = form.value
  if (!f) return
  if (!f.name.trim()) { formError.value = 'Give this routine a name.'; return }
  if (!f.message.trim()) { formError.value = 'Add the message or prompt it should run.'; return }
  if (f.schedKind === 'cron' && f.preset === 'custom' && !f.expr.trim()) { formError.value = 'Enter a cron expression.'; return }
  if (f.schedKind === 'at' && !f.at) { formError.value = 'Pick when it should run.'; return }
  const existingOrigin = f.id ? getRoutineOrigin(f.id) : null
  const originKey = originSessionKey.value || existingOrigin?.originSessionKey || ''
  const sessionName = f.sessionTarget === 'routine' ? (f.sessionName.trim() || newRoutineSessionName(f.name.trim())) : ''
  const baseMessage = f.message.trim()
  const payload = f.payloadKind === 'agentTurn'
    ? {
        kind: 'agentTurn',
        message: f.sessionTarget === 'main' ? baseMessage : withOriginDelivery(baseMessage, originKey),
        ...(f.model ? { model: f.model } : {}),
        deliver: f.deliver,
        ...(f.deliver && f.channel ? { channel: f.channel } : {}),
        ...(f.deliver && f.to.trim() ? { to: f.to.trim() } : {}),
      }
    : { kind: 'systemEvent', text: stripOriginDelivery(baseMessage) }
  const input: CronJobInput = {
    name: f.name.trim(),
    schedule: formSchedule.value,
    payload,
    sessionTarget: f.sessionTarget === 'routine' ? namedTarget(sessionName) : f.sessionTarget,
    deleteAfterRun: f.deleteAfterRun,
    enabled: f.enabled,
    sandbox: { enabled: f.execution === 'sandbox', image: f.execution === 'sandbox' ? f.sandboxImage || null : null },
  }
  saving.value = true
  try {
    let saved: CronJob | null = null
    try {
      saved = f.id ? await update(f.id, input) : await create(input)
    } catch (e) {
      // Feature-detect named targets: older servers fall back to an isolated routine.
      if (typeof input.sessionTarget === 'object' && isUnsupportedTargetError(errMsg(e))) {
        input.sessionTarget = 'isolated'
        saved = f.id ? await update(f.id, input) : await create(input)
      } else throw e
    }
    const id = f.id || saved?.id
    if (id) {
      setRoutineOrigin(id, {
        originSessionKey: originKey,
        routineName: input.name,
        targetSessionKey: targetSessionKey(input.sessionTarget),
        updatedAt: Date.now(),
      })
    }
    if (sessionName) f.sessionName = sessionName
    toast.success(f.id ? 'Routine updated' : 'Routine created')
    form.value = null
  } catch (e) {
    toast.error("Couldn't save the routine", errMsg(e))
  } finally {
    saving.value = false
  }
}

async function toggleJob(job: CronJob) {
  try { await setEnabled(job.id, !job.enabled) } catch (e) { toast.error("Couldn't change the routine", errMsg(e)) }
}
async function runJob(job: CronJob) {
  try { await runNow(job.id); toast.success('Running now', job.name) } catch (e) { toast.error("Couldn't run it", errMsg(e)) }
}
async function deleteJob(job: CronJob) {
  if (!await confirm({ title: `Delete “${job.name}”?`, text: 'This routine and its history will be gone.', confirmLabel: 'Delete', danger: true })) return
  try { await remove(job.id); toast.success('Deleted') } catch (e) { toast.error("Couldn't delete it", errMsg(e)) }
}

const history = ref<{ name: string; runs: CronRun[] | null } | null>(null)
const historyOpen = computed({ get: () => !!history.value, set: (v) => { if (!v) history.value = null } })
async function openHistory(job: CronJob) {
  history.value = { name: job.name, runs: null }
  try { history.value = { name: job.name, runs: await runs(job.id) } }
  catch (e) { toast.error("Couldn't load history", errMsg(e)) }
}

/* ── Heartbeat ────────────────────────────────────────────── */
interface HeartbeatForm {
  enabled: boolean
  every: string
  model: string
  prompt: string
  ackMax: string
  deliver: boolean
  channel: string
  to: string
  ahStart: string
  ahEnd: string
  ahTz: string
  sandboxEnabled: boolean
  sandboxImage: string
}
const hb = ref<HeartbeatForm>({
  enabled: true, every: '30m', model: '', prompt: '', ackMax: '300', deliver: false, channel: '', to: '',
  ahStart: '08:00', ahEnd: '24:00', ahTz: 'local', sandboxEnabled: true, sandboxImage: '',
})
const hbSaving = ref(false)

function syncHb() {
  const cfg: HeartbeatConfig = heartbeat.value || {}
  hb.value = {
    enabled: cfg.enabled !== false,
    every: cfg.every || '30m',
    model: cfg.model || '',
    prompt: cfg.prompt || '',
    ackMax: String(cfg.ack_max_chars || 300),
    deliver: cfg.deliver === true,
    channel: cfg.channel || '',
    to: cfg.to || '',
    ahStart: cfg.active_hours?.start || '08:00',
    ahEnd: cfg.active_hours?.end || '24:00',
    ahTz: cfg.active_hours?.timezone || 'local',
    sandboxEnabled: cfg.sandbox_enabled !== false,
    sandboxImage: cfg.sandbox_image || '',
  }
}

async function saveHb() {
  hbSaving.value = true
  try {
    await saveHeartbeat({
      ...heartbeat.value,
      enabled: hb.value.enabled,
      every: hb.value.every.trim() || '30m',
      model: hb.value.model || null,
      prompt: hb.value.prompt.trim() || null,
      ack_max_chars: parseInt(hb.value.ackMax, 10) || 300,
      deliver: hb.value.deliver,
      channel: hb.value.deliver ? hb.value.channel || null : null,
      to: hb.value.deliver ? hb.value.to.trim() || null : null,
      active_hours: { start: hb.value.ahStart || '08:00', end: hb.value.ahEnd || '24:00', timezone: hb.value.ahTz || 'local' },
      sandbox_enabled: hb.value.sandboxEnabled,
      sandbox_image: hb.value.sandboxImage || null,
    })
    toast.success('Heartbeat saved')
  } catch (e) {
    toast.error("Couldn't save the heartbeat", errMsg(e))
  } finally {
    hbSaving.value = false
  }
}

const hbRunning = ref(false)
const hbJob = computed(() => visibleJobs.value.find((j) => j.name === '__heartbeat__') || heartbeatStatus.value?.job || null)
const hbPromptSource = computed(() => heartbeatStatus.value?.promptSource || 'default')
const hbBlocked = computed(() => {
  if (heartbeat.value.enabled === false) return 'The heartbeat is off. Turn it on to run it by hand.'
  if (hbPromptSource.value === 'default')
    return 'There is no prompt yet: add one below or write your check-in notes in HEARTBEAT.md.'
  if (!hbJob.value) return 'Save these settings once to create the heartbeat job.'
  return null
})
async function runHb() {
  if (hbBlocked.value) return
  hbRunning.value = true
  try { await runHeartbeat(); toast.success('Heartbeat ran') }
  catch (e) { toast.error("Couldn't run the heartbeat", errMsg(e)) }
  finally { hbRunning.value = false }
}

const timezones = [
  { value: 'local', label: 'Local time' }, { value: 'UTC', label: 'UTC' },
  { value: 'America/New_York', label: 'New York' }, { value: 'America/Chicago', label: 'Chicago' },
  { value: 'America/Denver', label: 'Denver' }, { value: 'America/Los_Angeles', label: 'Los Angeles' },
  { value: 'Europe/London', label: 'London' }, { value: 'Europe/Paris', label: 'Paris' },
  { value: 'Europe/Berlin', label: 'Berlin' }, { value: 'Asia/Tokyo', label: 'Tokyo' },
  { value: 'Asia/Shanghai', label: 'Shanghai' }, { value: 'Asia/Singapore', label: 'Singapore' },
  { value: 'Australia/Sydney', label: 'Sydney' },
]

function tokens(run: CronRun): string {
  const parts: string[] = []
  if (run.inputTokens != null) parts.push(`${run.inputTokens} in`)
  if (run.outputTokens != null) parts.push(`${run.outputTokens} out`)
  return parts.join(' / ')
}
function runTone(s?: string): 'success' | 'danger' | 'neutral' {
  return s === 'ok' ? 'success' : s === 'error' ? 'danger' : 'neutral'
}

onMounted(async () => {
  loadHeartbeatConfig()
  syncHb()
  await Promise.all([refresh(), refreshHeartbeat(), loadOptions()])
})
watch(tab, (v) => {
  if (v === 'heartbeat') { loadHeartbeatConfig(); syncHb(); void refreshHeartbeat() }
})
</script>

<template>
  <UiPage title="Routines" subtitle="Things your assistant does on a schedule, plus a regular check-in." icon="lucide:alarm-clock">
    <template #actions>
      <UiButton v-if="tab === 'jobs'" variant="solid" icon="lucide:plus" @click="newJob">New routine</UiButton>
      <UiButton v-else variant="soft" icon="lucide:activity" :loading="hbRunning" :disabled="!!hbBlocked" @click="runHb">
        Run now
      </UiButton>
    </template>
    <template #tabs>
      <UiTabs v-model="tab" :tabs="tabs" />
    </template>

    <!-- Routines -->
    <template v-if="tab === 'jobs'">
      <div v-if="status" class="animate-fade-up flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface px-4 py-3">
        <UiBadge :tone="status.running ? 'success' : 'neutral'" dot>{{ status.running ? 'Scheduler running' : 'Scheduler stopped' }}</UiBadge>
        <span class="text-[13px] text-muted">{{ status.jobCount }} job{{ status.jobCount === 1 ? '' : 's' }} · {{ status.enabledCount }} enabled</span>
        <span v-if="status.nextRunAtMs" class="ml-auto text-[13px] text-faint">next {{ formatWhen(status.nextRunAtMs) }}</span>
      </div>

      <UiSection title="Upcoming" description="One-time reminders fire once, then remove themselves. Snooze or cancel here.">
        <ReminderUpcoming :jobs="jobs" :heading="false" @changed="refresh()" />
      </UiSection>

      <div v-if="loading && !jobs.length" class="flex flex-col gap-3">
        <UiSkeleton v-for="i in 4" :key="i" class="h-16" />
      </div>
      <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load routines" :text="error">
        <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
      </UiEmpty>
      <UiEmpty v-else-if="!visibleJobs.length" icon="lucide:alarm-clock" title="No routines yet" text="Set a reminder, a daily digest, or anything your assistant should do regularly.">
        <template #action><UiButton variant="solid" icon="lucide:plus" @click="newJob">Create a routine</UiButton></template>
      </UiEmpty>

      <UiSection v-else title="Scheduled" description="Tap a routine to edit it.">
        <template #actions><UiIconButton icon="lucide:refresh-cw" label="Refresh" size="sm" @click="refresh()" /></template>
        <UiCard :padded="false" class="animate-fade-up divide-y divide-line">
          <UiListItem
            v-for="job in visibleJobs"
            :key="job.id"
            :title="job.name"
            :subtitle="`${describeSchedule(job.schedule)} · ${targetLabel(job.sessionTarget)} · ${job.state?.nextRunAtMs ? `next ${formatWhen(job.state?.nextRunAtMs)}` : 'not scheduled'}`"
            icon="lucide:alarm-clock"
            interactive
            @click="editJob(job)"
          >
            <template #trailing>
              <UiBadge v-if="job.state?.lastStatus" :tone="runTone(job.state?.lastStatus)" dot>{{ job.state?.lastStatus }}</UiBadge>
              <UiBadge :tone="job.enabled ? 'success' : 'neutral'" dot>{{ job.enabled ? 'On' : 'Off' }}</UiBadge>
              <UiMenu :items="[
                { label: 'Edit', icon: 'lucide:pencil', onSelect: () => editJob(job) },
                { label: 'Run now', icon: 'lucide:play', onSelect: () => runJob(job) },
                { label: 'History', icon: 'lucide:history', onSelect: () => openHistory(job) },
                'divider',
                { label: job.enabled ? 'Turn off' : 'Turn on', icon: job.enabled ? 'lucide:pause' : 'lucide:play', onSelect: () => toggleJob(job) },
                { label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => deleteJob(job) },
              ]" />
            </template>
          </UiListItem>
        </UiCard>
      </UiSection>
    </template>

    <!-- Heartbeat -->
    <template v-else>
      <UiCard class="animate-fade-up flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-2">
          <UiBadge :tone="hb.enabled ? 'success' : 'neutral'" dot>{{ hb.enabled ? 'Enabled' : 'Disabled' }}</UiBadge>
          <UiBadge v-if="hbJob?.state?.lastStatus" :tone="runTone(hbJob?.state?.lastStatus)" dot>last {{ hbJob.state?.lastStatus }}</UiBadge>
          <span v-if="hbJob?.state?.nextRunAtMs" class="text-[13px] text-muted">next {{ formatWhen(hbJob.state?.nextRunAtMs) }}</span>
        </div>
        <p class="text-sm text-muted">A periodic check-in where your assistant looks around and reports anything worth knowing.</p>
        <div v-if="hbBlocked" class="rounded-xl border border-line bg-surface-2 px-3 py-2 text-[13px] text-muted">
          <span class="font-medium text-fg">Inactive:</span> {{ hbBlocked }}
        </div>
      </UiCard>

      <UiSection title="Schedule">
        <UiCard class="flex flex-col gap-4">
          <UiSwitch v-model="hb.enabled" label="Run the heartbeat" description="Turn off to pause it without losing settings." />
          <div class="grid gap-4 sm:grid-cols-2">
            <UiField label="Every" hint="Examples: 30m, 2h, 1d">
              <UiInput v-model="hb.every" placeholder="30m" />
            </UiField>
            <UiField label="Model" hint="Leave empty for the server default">
              <UiSelect v-model="hb.model" :options="modelOptions" placeholder="Server default" />
            </UiField>
          </div>
          <UiField label="Prompt" hint="Leave empty to use HEARTBEAT.md in your workspace.">
            <UiTextarea v-model="hb.prompt" :rows="4" autoresize placeholder="What should I check each time?" />
          </UiField>
          <p class="text-[13px] text-faint">
            Prompt source: <span class="text-fg">{{ hbPromptSource === 'config' ? 'custom prompt' : hbPromptSource === 'heartbeat_md' ? 'HEARTBEAT.md' : 'none yet' }}</span>
          </p>
          <UiField label="Max reply characters" hint="Keeps the check-in short">
            <UiInput v-model="hb.ackMax" type="number" min="50" />
          </UiField>
        </UiCard>
      </UiSection>

      <UiSection title="Delivery" description="Send the check-in to a chat.">
        <UiCard class="flex flex-col gap-4">
          <UiSwitch v-model="hb.deliver" label="Deliver to a channel" />
          <div v-if="hb.deliver" class="grid gap-4 sm:grid-cols-2">
            <UiField label="Channel account">
              <UiSelect v-model="hb.channel" :options="channelOptions" placeholder="Choose an account" />
            </UiField>
            <UiField label="Chat ID" hint="Recipient or group id">
              <UiInput v-model="hb.to" placeholder="123456789" />
            </UiField>
          </div>
        </UiCard>
      </UiSection>

      <UiSection title="Active hours" description="Only check in during this window.">
        <UiCard class="grid gap-4 sm:grid-cols-3">
          <UiField label="Start"><UiInput v-model="hb.ahStart" placeholder="08:00" /></UiField>
          <UiField label="End" hint="24:00 is allowed"><UiInput v-model="hb.ahEnd" placeholder="24:00" /></UiField>
          <UiField label="Timezone"><UiSelect v-model="hb.ahTz" :options="timezones" /></UiField>
        </UiCard>
      </UiSection>

      <UiSection title="Sandbox" description="Run its commands in an isolated container.">
        <UiCard class="flex flex-col gap-4">
          <UiSwitch v-model="hb.sandboxEnabled" label="Use a sandbox" />
          <UiField label="Sandbox image" hint="Leave empty for the default image">
            <UiSelect v-model="hb.sandboxImage" :options="imageOptions" placeholder="Default image" />
          </UiField>
        </UiCard>
      </UiSection>

      <div class="flex items-center gap-2">
        <UiButton variant="solid" icon="lucide:check" :loading="hbSaving" @click="saveHb">Save heartbeat</UiButton>
        <UiButton icon="lucide:play" :disabled="!!hbBlocked" :loading="hbRunning" @click="runHb">Run now</UiButton>
      </div>

      <UiSection title="Recent runs" :description="heartbeatLoading ? 'Loading…' : undefined">
        <UiCard :padded="false" class="divide-y divide-line">
          <div v-if="!heartbeatRuns.length" class="px-4 py-4 text-sm text-muted">No runs yet.</div>
          <div v-for="run in heartbeatRuns" :key="run.startedAtMs" class="flex flex-wrap items-center gap-2 px-4 py-3">
            <UiBadge :tone="runTone(run.status)" dot>{{ run.status }}</UiBadge>
            <span class="text-[13px] text-muted tabular-nums">{{ run.durationMs }}ms</span>
            <span v-if="tokens(run)" class="font-mono text-xs text-faint">{{ tokens(run) }}</span>
            <span v-if="run.error" class="min-w-0 flex-1 truncate text-[13px] text-danger">{{ run.error }}</span>
            <span class="ml-auto text-[13px] text-faint">{{ formatWhen(run.startedAtMs) }}</span>
          </div>
        </UiCard>
      </UiSection>
    </template>

    <!-- Create / edit sheet -->
    <UiSheet v-model:open="sheetOpen" :title="form?.id ? 'Edit routine' : 'New routine'" description="When should it run, and what should it say?">
      <form v-if="form" id="routine-form" class="flex flex-col gap-4" @submit.prevent="saveJob">
        <div v-if="!form.id" class="flex justify-end">
          <button
            type="button"
            class="press inline-flex items-center gap-1.5 rounded-pill border border-line bg-surface-2 px-3 py-1.5 text-[12px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg"
            @click="fillBriefingTemplate"
          >
            <Icon name="lucide:sunrise" class="size-3.5 text-accent" aria-hidden="true" />Morning briefing template
          </button>
        </div>
        <UiField label="Name" required>
          <UiInput v-model="form.name" placeholder="e.g. Morning briefing" autofocus />
        </UiField>

        <UiField label="Repeat">
          <UiSegmented v-model="form.schedKind" block :options="[
            { value: 'cron', label: 'Schedule', icon: 'lucide:calendar-clock' },
            { value: 'every', label: 'Interval', icon: 'lucide:timer' },
            { value: 'at', label: 'Once', icon: 'lucide:calendar' },
          ]" />
        </UiField>

        <template v-if="form.schedKind === 'cron'">
          <UiField label="When">
            <UiSelect v-model="form.preset" :options="SCHEDULE_PRESETS" />
          </UiField>
          <div class="grid gap-4 sm:grid-cols-2">
            <UiField v-if="timedPreset" label="At">
              <UiInput v-model="form.time" type="time" />
            </UiField>
            <UiField v-if="form.preset === 'custom'" label="Cron expression" hint="minute hour day month weekday" class="sm:col-span-2">
              <UiInput v-model="form.expr" placeholder="*/5 * * * *" class="font-mono" />
            </UiField>
            <UiField label="Timezone" hint="Leave empty for UTC">
              <UiInput v-model="form.tz" placeholder="Europe/Paris" />
            </UiField>
          </div>
        </template>

        <div v-else-if="form.schedKind === 'every'" class="grid gap-4 sm:grid-cols-2">
          <UiField label="Every">
            <UiInput v-model="form.interval" type="number" min="1" />
          </UiField>
          <UiField label="Unit">
            <UiSelect v-model="form.unit" :options="INTERVAL_UNITS.map((u) => ({ value: u, label: u }))" />
          </UiField>
        </div>

        <UiField v-else label="Run at">
          <UiInput v-model="form.at" type="datetime-local" />
        </UiField>

        <p class="rounded-xl bg-surface-2 px-3 py-2 text-[13px] text-muted">
          <Icon name="lucide:clock" class="mr-1.5 inline size-3.5 text-accent" aria-hidden="true" />{{ preview }}
        </p>

        <UiField label="Do">
          <UiSegmented v-model="form.payloadKind" block :options="[
            { value: 'systemEvent', label: 'Add a note', icon: 'lucide:message-square' },
            { value: 'agentTurn', label: 'Ask my assistant', icon: 'lucide:sparkles' },
          ]" @update:model-value="setPayloadKind" />
        </UiField>
        <UiField
          :label="form.payloadKind === 'agentTurn' ? 'Prompt' : 'Message'"
          :hint="form.payloadKind === 'agentTurn' ? 'Runs as an agent turn. Results go to the routine’s own chat and, when created from a chat, back to that chat.' : 'Appears in your main chat when the routine fires.'"
          required
        >
          <UiTextarea v-model="form.message" :rows="4" autoresize :placeholder="form.payloadKind === 'agentTurn' ? 'Summarise my day…' : 'A reminder appears here…'" />
        </UiField>
        <p v-if="originSessionKey && form.sessionTarget === 'routine'" class="rounded-xl bg-surface-2 px-3 py-2 text-[12px] text-muted">
          Created from this chat: results report back here and are kept in the routine’s own chat.
        </p>

        <div v-if="form.payloadKind === 'agentTurn'" class="flex flex-col gap-4 rounded-2xl border border-line bg-surface-2/50 p-3.5">
          <UiField label="Model" hint="Leave empty for the server default">
            <UiSelect v-model="form.model" :options="modelOptions" placeholder="Server default" />
          </UiField>
          <UiSwitch v-model="form.deliver" label="Send the result to a chat" />
          <div v-if="form.deliver" class="grid gap-4 sm:grid-cols-2">
            <UiField label="Channel account">
              <UiSelect v-model="form.channel" :options="channelOptions" placeholder="Choose an account" />
            </UiField>
            <UiField label="Chat ID"><UiInput v-model="form.to" placeholder="123456789" /></UiField>
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UiField label="Session">
            <UiSelect
              v-model="form.sessionTarget"
              :options="[
                { value: 'routine', label: 'Routine’s own chat' },
                { value: 'main', label: 'Launchpad (main chat)' },
                { value: 'isolated', label: 'On its own (throwaway)' },
              ]"
              @update:model-value="setSessionTarget"
            />
          </UiField>
          <UiField label="Run in">
            <UiSelect v-model="form.execution" :options="[{ value: 'sandbox', label: 'Sandbox' }, { value: 'host', label: 'Host' }]" />
          </UiField>
        </div>
        <UiField v-if="form.execution === 'sandbox'" label="Sandbox image" hint="Leave empty for the default">
          <UiSelect v-model="form.sandboxImage" :options="imageOptions" placeholder="Default image" />
        </UiField>

        <UiSwitch v-model="form.deleteAfterRun" label="Delete after it runs" description="Good for one-off reminders." />
        <UiSwitch v-model="form.enabled" label="Enabled" />
        <p v-if="formError" role="alert" class="text-[13px] text-danger">{{ formError }}</p>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="form = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="routine-form" :loading="saving">{{ form?.id ? 'Save' : 'Create' }}</UiButton>
      </template>
    </UiSheet>

    <!-- Run history sheet -->
    <UiSheet v-model:open="historyOpen" :title="history ? `History · ${history.name}` : 'History'" description="The last runs of this routine.">
      <div v-if="history">
        <div v-if="history.runs === null" class="flex justify-center py-8"><UiSpinner :size="20" /></div>
        <UiEmpty v-else-if="!history.runs.length" compact icon="lucide:history" title="No runs yet" text="Runs will show up here after the schedule first fires." />
        <UiCard v-else :padded="false" class="divide-y divide-line">
          <div v-for="run in history.runs" :key="run.startedAtMs" class="flex flex-wrap items-center gap-2 px-4 py-3">
            <UiBadge :tone="runTone(run.status)" dot>{{ run.status }}</UiBadge>
            <span class="text-[13px] text-muted tabular-nums">{{ run.durationMs }}ms</span>
            <span v-if="tokens(run)" class="font-mono text-xs text-faint">{{ tokens(run) }}</span>
            <span v-if="run.error" class="min-w-0 flex-1 truncate text-[13px] text-danger">{{ run.error }}</span>
            <span class="ml-auto text-[13px] text-faint">{{ formatWhen(run.startedAtMs) }}</span>
          </div>
        </UiCard>
      </div>
      <template #footer>
        <UiButton variant="ghost" @click="history = null">Close</UiButton>
      </template>
    </UiSheet>
  </UiPage>
</template>
