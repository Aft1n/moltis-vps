<script setup lang="ts">
// Plans: this conversation's project, then its recurring tasks and reminders. Sources, media and
// sidechats live in their own panel tabs, so this view does not repeat them.
import { errMsg } from '~/api/shared'
import { useSessions } from '~/api/sessions'
import { useProjects } from '~/api/projects'
import { useRoutines, cronExpr, type CronJob, type CronSchedule } from '~/api/routines'
import { getRoutineOrigin, isMainRoutine, isUnsupportedTargetError, planRetarget, setRoutineOrigin, targetKind, targetSessionKey } from '~/utils/routineDelivery'

const props = withDefaults(defineProps<{ sessionKey: string; lastPrompt?: string }>(), { lastPrompt: '' })
// The panel's Overview shows the count / next run without loading routines a second time.
const emit = defineEmits<{ jobs: [jobs: CronJob[]] }>()

const toast = useToast()
const { confirm } = useConfirm()
const sessions = useSessions()
const { projects, refresh: refreshProjects, save: saveProject } = useProjects()
const routines = useRoutines()

const session = computed(() => sessions.sessions.value.find((s) => s.key === props.sessionKey) || null)
const chatTitle = computed(() => session.value?.title || 'This chat')
const projectId = computed(() => session.value?.projectId ?? null)
const project = computed(() => projects.value.find((p) => p.id === projectId.value) || null)

onMounted(() => {
  void sessions.refresh({ silent: true }).catch(() => {})
  void refreshProjects()
  void routines.refresh()
  void routines.loadOptions()
})

// ── project ──
const projectOptions = computed(() => [
  { value: '', label: 'No project', hint: 'Keep this chat standalone' },
  ...projects.value.map((p) => ({ value: p.id, label: p.label, hint: p.directory || 'Chats only' })),
])
const moveTo = computed<string>({
  get: () => projectId.value ?? '',
  set: (v) => { void assignProject(v || null) },
})
const moving = ref(false)
async function assignProject(id: string | null) {
  if (moving.value) return
  moving.value = true
  try {
    await sessions.organizeSession(props.sessionKey, { projectId: id })
    toast.success(id ? 'Chat moved' : 'Chat is standalone', id ? 'The sidebar and project badge update.' : 'This chat is no longer grouped.')
  } catch (e) {
    toast.error("Couldn't move this chat", errMsg(e))
  } finally {
    moving.value = false
  }
}
const creating = ref(false)
const newProject = ref('')
const creatingBusy = ref(false)
async function createAndAssign() {
  const label = newProject.value.trim()
  if (!label || creatingBusy.value) return
  creatingBusy.value = true
  try {
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `project-${Date.now()}`
    await saveProject({ id, label, directory: `/data/projects/${id}`, system_prompt: null })
    await assignProject(id)
    newProject.value = ''
    creating.value = false
  } catch (e) {
    toast.error("Couldn't create the project", errMsg(e))
  } finally {
    creatingBusy.value = false
  }
}

// ── schedules & reminders ──
const nowPlusHour = () => {
  const d = new Date(Date.now() + 3_600_000)
  d.setMinutes(0, 0, 0)
  return d.toISOString().slice(0, 16)
}
const draft = reactive({
  title: '',
  prompt: '',
  cadence: 'daily' as string,
  time: '09:00',
  everyDays: '2',
  onceAt: nowPlusHour(),
  deliver: false,
  channel: '',
  to: '',
  enabled: true,
})
const prefilled = ref(false)
function prefill() {
  if (prefilled.value) return
  prefilled.value = true
  draft.title = chatTitle.value.slice(0, 60)
  draft.prompt = (props.lastPrompt || '').slice(0, 1000)
}
onMounted(prefill)
watch(chatTitle, () => { if (!draft.title) draft.title = chatTitle.value.slice(0, 60) })

const cadenceOptions = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every Monday' },
  { value: 'everyDays', label: 'Every N days' },
  { value: 'once', label: 'Once (reminder)' },
]
const channelOptions = computed(() => [
  { value: '', label: 'In-app only' },
  ...routines.channelAccounts.value.map((c) => ({ value: c.account_id, label: c.name || c.account_id })),
])
const saving = ref(false)

function tz() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return 'UTC' }
}
function buildSchedule(): CronSchedule | null {
  if (draft.cadence === 'daily') return { kind: 'cron', expr: cronExpr('daily', draft.time), tz: tz() }
  if (draft.cadence === 'weekly') return { kind: 'cron', expr: cronExpr('weekly', draft.time), tz: tz() }
  if (draft.cadence === 'everyDays') {
    const days = Math.max(1, Math.round(Number(draft.everyDays) || 1))
    return { kind: 'every', every_ms: days * 86_400_000 }
  }
  const at = new Date(draft.onceAt).getTime()
  if (!Number.isFinite(at) || at <= Date.now()) return null
  return { kind: 'at', at_ms: at }
}

// Jobs the server cannot tie to a chat are remembered per chat on this device.
const TASKS_KEY = 'moltis:canvas-tasks'
const chatTargetUnsupported = ref(false)
function loadTasks(): Record<string, string[]> {
  try {
    const raw = JSON.parse(localStorage.getItem(TASKS_KEY) || '{}')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch { return {} }
}
const taskIds = ref<Record<string, string[]>>(loadTasks())
function saveTasks() {
  try { localStorage.setItem(TASKS_KEY, JSON.stringify(taskIds.value)) }
  catch { /* private mode / quota */ }
}
function rememberJob(id: string) {
  const list = taskIds.value[props.sessionKey] ?? []
  if (!list.includes(id)) taskIds.value[props.sessionKey] = [id, ...list]
  saveTasks()
}
function forgetJob(id: string) {
  const list = taskIds.value[props.sessionKey] ?? []
  taskIds.value[props.sessionKey] = list.filter((x) => x !== id)
  saveTasks()
}
const chatJobs = computed(() => {
  const ids = taskIds.value[props.sessionKey] ?? []
  return routines.jobs.value.filter((j) => !j.system && (
    getRoutineOrigin(j.id)?.originSessionKey === props.sessionKey ||
    j.sessionTarget === props.sessionKey ||
    ids.includes(j.id)
  ))
})
// Routines still posting into Launchpad are listed here too, so any chat can claim them.
const mainJobs = computed(() => routines.jobs.value.filter((j) => !j.system && isMainRoutine(j) && !getRoutineOrigin(j.id)?.originSessionKey))
const listedJobs = computed(() => {
  const seen = new Set<string>()
  return [...chatJobs.value, ...mainJobs.value].filter((j) => {
    if (seen.has(j.id)) return false
    seen.add(j.id)
    return true
  })
})
watch(listedJobs, (v) => emit('jobs', v), { immediate: true })

async function schedule() {
  const title = draft.title.trim()
  if (!title || saving.value) return
  const sched = buildSchedule()
  if (!sched) {
    toast.error('Pick a future time', 'A reminder needs a date and time in the future.')
    return
  }
  const push = draft.deliver && !!draft.channel && !!draft.to.trim()
  if (draft.deliver && !push) {
    toast.error('Push needs a channel', 'Connect a channel and enter its destination, or turn push off.')
    return
  }
  saving.value = true
  try {
    const res = await routines.createForChat({
      name: title,
      schedule: sched,
      prompt: (draft.prompt.trim() || title).slice(0, 2000),
      deliver: push,
      channel: push ? draft.channel : undefined,
      to: push ? draft.to.trim() : undefined,
      deleteAfterRun: draft.cadence === 'once',
      enabled: draft.enabled,
      sandbox: { enabled: false, image: null },
      originSessionKey: props.sessionKey,
    })
    if (res.job?.id) rememberJob(res.job.id)
    chatTargetUnsupported.value = res.isolated
    toast.success(
      draft.cadence === 'once' ? 'Reminder scheduled' : 'Recurring task scheduled',
      res.isolated
        ? 'This server runs scheduled tasks on their own; it is listed here so you can pause or delete it.'
        : props.sessionKey === 'main'
          ? 'It runs in its own routine chat; a summary appears on Launchpad.'
          : 'It reports back in this chat and keeps a copy in its routine chat.',
    )
    draft.enabled = true
  } catch (e) {
    toast.error("Couldn't schedule it", errMsg(e))
  } finally {
    saving.value = false
  }
}

const retargeting = ref<string | null>(null)
function routineChatHref(j: CronJob): string | undefined {
  const key = targetSessionKey(j.sessionTarget)
  return key?.startsWith('cron:') ? `/c/${encodeURIComponent(key)}` : undefined
}
function needsDeliverHere(j: CronJob): boolean {
  const origin = getRoutineOrigin(j.id)
  return !(origin?.originSessionKey === props.sessionKey && targetKind(j.sessionTarget) === 'named' && j.payload.kind !== 'systemEvent')
}
async function deliverHere(j: CronJob) {
  if (retargeting.value) return
  retargeting.value = j.id
  try {
    const plan = planRetarget(j, props.sessionKey, { deliverToOrigin: props.sessionKey !== 'main' })
    let isolated = false
    try {
      await routines.update(j.id, { payload: plan.payload, sessionTarget: plan.sessionTarget })
    } catch (e) {
      if (!isUnsupportedTargetError(errMsg(e))) throw e
      isolated = true
      await routines.update(j.id, { payload: plan.payload, sessionTarget: 'isolated' })
    }
    setRoutineOrigin(j.id, { ...plan.origin, targetSessionKey: isolated ? null : plan.origin.targetSessionKey })
    await routines.refresh()
    rememberJob(j.id)
    toast.success(
      props.sessionKey === 'main' ? 'Moved out of Launchpad' : 'Future results will arrive here',
      `“${j.name}” now runs in its own routine chat${props.sessionKey === 'main' ? '' : ' and reports back to this chat'}.`,
    )
  } catch (e) {
    toast.error("Couldn't retarget the routine", errMsg(e))
  } finally { retargeting.value = null }
}

function scheduleText(s: CronSchedule): string {
  if (s.kind === 'every') {
    const days = Math.max(1, Math.round((s.every_ms ?? 0) / 86_400_000))
    return `Every ${days} day${days === 1 ? '' : 's'}`
  }
  if (s.kind === 'at') {
    const at = s.at_ms ?? 0
    if (!at) return 'Once'
    const d = new Date(at)
    return `Once · ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
  }
  const expr = (s.expr || '').trim()
  if (/^(\d+)\s+(\d+)\s+\*\s+\*\s+\*\s*$/.test(expr)) {
    const [m, h] = expr.split(/\s+/)
    return `Every day · ${h!.padStart(2, '0')}:${m!.padStart(2, '0')}`
  }
  if (/^(\d+)\s+(\d+)\s+\*\s+\*\s+1\s*$/.test(expr)) {
    const [m, h] = expr.split(/\s+/)
    return `Every Monday · ${h!.padStart(2, '0')}:${m!.padStart(2, '0')}`
  }
  return expr || s.kind
}
async function toggleJob(j: CronJob, enabled: boolean) {
  try {
    await routines.setEnabled(j.id, enabled)
    toast.success(enabled ? 'Task resumed' : 'Task paused')
  } catch (e) {
    toast.error("Couldn't update it", errMsg(e))
  }
}
async function removeJob(j: CronJob) {
  const ok = await confirm({ title: `Delete “${j.name}”?`, text: 'This scheduled task stops and is removed.', confirmLabel: 'Delete', danger: true })
  if (!ok) return
  try {
    await routines.remove(j.id)
    forgetJob(j.id)
    toast.success('Task deleted')
  } catch (e) {
    toast.error("Couldn't delete it", errMsg(e))
  }
}
</script>

<template>
  <div class="scroll-y h-full">
    <section class="flex flex-col gap-2.5 border-b border-line px-4 py-3.5" aria-labelledby="plans-project">
      <h3 id="plans-project" class="text-[13px] font-semibold text-fg">Project</h3>
      <div class="flex min-w-0 items-center gap-2.5">
        <Icon name="lucide:folder-kanban" class="size-4 shrink-0" :class="project ? 'text-accent' : 'text-faint'" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="truncate text-[13px] text-fg">{{ project?.label || 'No project' }}</p>
          <p class="truncate text-[12px] text-faint">{{ project?.directory || (project ? 'Chats only' : 'This chat stands alone') }}</p>
        </div>
      </div>
      <UiSelect v-model="moveTo" :options="projectOptions" :disabled="moving" aria-label="Move this chat to a project" />
      <div v-if="!creating">
        <button type="button" class="press -ml-1 rounded-md px-1 py-1 text-[12px] font-medium text-accent hover:bg-surface-2" @click="creating = true">
          New project for this chat
        </button>
      </div>
      <form v-else class="flex items-center gap-1.5" @submit.prevent="createAndAssign">
        <UiInput v-model="newProject" placeholder="New project name" class="min-w-0 flex-1" aria-label="New project name" />
        <UiButton type="submit" size="sm" variant="soft" :loading="creatingBusy" :disabled="!newProject.trim()">Create</UiButton>
        <UiIconButton icon="lucide:x" label="Cancel new project" size="sm" @click="creating = false" />
      </form>
    </section>

    <section class="flex flex-col border-b border-line" aria-labelledby="plans-recurring">
      <div class="flex items-center gap-2 px-4 pt-3.5 pb-2">
        <h3 id="plans-recurring" class="min-w-0 flex-1 text-[13px] font-semibold text-fg">Recurring and reminders</h3>
        <span v-if="listedJobs.length" class="text-[12px] tabular-nums text-faint">{{ listedJobs.length }}</span>
      </div>
      <ul v-if="listedJobs.length" class="divide-y divide-line border-t border-line">
        <li v-for="j in listedJobs" :key="j.id" class="flex min-w-0 flex-col gap-1.5 py-2 pr-2 pl-4">
          <div class="flex min-w-0 items-center gap-2">
            <Icon :name="j.enabled ? 'lucide:alarm-clock' : 'lucide:alarm-clock-off'" class="size-4 shrink-0" :class="j.enabled ? 'text-accent' : 'text-faint'" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[13px] text-fg">{{ j.name }}</p>
              <p class="truncate text-[12px] text-faint">
                {{ scheduleText(j.schedule) }}{{ isMainRoutine(j) ? ' · Launchpad' : '' }}{{ j.enabled ? '' : ' · paused' }}
              </p>
            </div>
            <UiIconButton
              v-if="routineChatHref(j)"
              :to="routineChatHref(j)"
              icon="lucide:alarm-clock"
              label="Open routine chat"
              size="sm"
            />
            <UiIconButton
              :icon="j.enabled ? 'lucide:pause' : 'lucide:play'"
              :label="j.enabled ? `Pause ${j.name}` : `Resume ${j.name}`"
              size="sm"
              @click="toggleJob(j, !j.enabled)"
            />
            <UiIconButton icon="lucide:trash-2" :label="`Delete ${j.name}`" size="sm" @click="removeJob(j)" />
          </div>
          <UiButton
            v-if="needsDeliverHere(j)"
            size="sm"
            variant="soft"
            icon="lucide:corner-down-right"
            class="ml-6 self-start"
            :loading="retargeting === j.id"
            @click="deliverHere(j)"
          >
            {{ sessionKey === 'main' ? 'Move out of Launchpad' : 'Deliver results here' }}
          </UiButton>
        </li>
      </ul>
      <p v-else class="px-4 pb-3 text-[12px] text-faint">Nothing scheduled for this chat. Set one up below.</p>
    </section>

    <section class="flex flex-col gap-2.5 px-4 py-3.5" aria-labelledby="plans-new">
      <h3 id="plans-new" class="text-[13px] font-semibold text-fg">Schedule this chat</h3>
      <UiField label="Title">
        <UiInput v-model="draft.title" placeholder="e.g. Morning plan" aria-label="Scheduled task title" />
      </UiField>
      <UiField label="Prompt" hint="What should this chat do when it runs?">
        <UiTextarea v-model="draft.prompt" :rows="3" autoresize placeholder="Continue this chat with…" />
      </UiField>
      <div class="grid grid-cols-2 gap-2">
        <UiField label="Cadence">
          <UiSelect v-model="draft.cadence" :options="cadenceOptions" />
        </UiField>
        <UiField v-if="draft.cadence === 'daily' || draft.cadence === 'weekly'" label="Time">
          <UiInput v-model="draft.time" type="time" aria-label="Time of day" />
        </UiField>
        <UiField v-else-if="draft.cadence === 'everyDays'" label="Every N days">
          <UiInput v-model="draft.everyDays" type="number" min="1" max="365" aria-label="Days between runs" />
        </UiField>
        <UiField v-else label="Date and time">
          <UiInput v-model="draft.onceAt" type="datetime-local" aria-label="Reminder date and time" />
        </UiField>
      </div>
      <UiField v-if="routines.channelAccounts.value.length" label="Channel">
        <UiSelect v-model="draft.channel" :options="channelOptions" />
      </UiField>
      <UiField v-if="draft.deliver && draft.channel" label="Destination" hint="Chat or peer id for the push">
        <UiInput v-model="draft.to" placeholder="e.g. 123456789" aria-label="Push destination" />
      </UiField>
      <p v-if="draft.deliver && !routines.channelAccounts.value.length" class="text-[12px] text-faint">
        Push needs a connected channel — connect one in Channels, or turn push off.
      </p>
      <div class="flex flex-col gap-2 border-t border-line pt-2.5">
        <UiSwitch v-model="draft.deliver" label="Push when it runs" description="Also send the reply as a notification" />
        <UiSwitch v-model="draft.enabled" label="Start enabled" />
      </div>
      <UiButton block variant="soft" icon="lucide:calendar-plus" :loading="saving" :disabled="!draft.title.trim()" @click="schedule">
        {{ draft.cadence === 'once' ? 'Schedule reminder' : 'Schedule task' }}
      </UiButton>
      <p class="text-[12px] text-faint">Runs continue this chat itself. Reminders fire once, then remove themselves.</p>
    </section>
  </div>
</template>
