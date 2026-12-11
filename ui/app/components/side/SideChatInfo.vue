<script setup lang="ts">
// Chat details: this conversation's project and its scheduled tasks. Sources, media and
// sidechats already live on the Canvas itself, so this view does not repeat them.
import { errMsg } from '~/api/shared'
import { useSessions } from '~/api/sessions'
import { useProjects } from '~/api/projects'
import { useRoutines, cronExpr, type CronJob, type CronSchedule } from '~/api/routines'

const props = withDefaults(defineProps<{ sessionKey: string; lastPrompt?: string; section?: 'project' | 'tasks' }>(), { lastPrompt: '', section: 'tasks' })

const toast = useToast()
const { confirm } = useConfirm()
const { rpc } = useMoltis()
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
  ...projects.value.map((p) => ({ value: p.id, label: p.label, hint: p.directory || 'Notes only' })),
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
    await sessions.patch(props.sessionKey, { projectId: id })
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
  return routines.jobs.value.filter((j) => j.sessionTarget === props.sessionKey || ids.includes(j.id))
})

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
  const payload = {
    // `agentTurn` jobs carry `message`; a push also needs channel + destination.
    kind: 'agentTurn',
    message: (draft.prompt.trim() || title).slice(0, 2000),
    deliver: push,
    ...(push ? { channel: draft.channel, to: draft.to.trim() } : {}),
  }
  const base = {
    name: title,
    schedule: sched,
    payload,
    deleteAfterRun: draft.cadence === 'once',
    enabled: draft.enabled,
    sandbox: { enabled: false, image: null },
  }
  saving.value = true
  try {
    // Preferred: continue this exact chat. Servers that only know main/isolated reject it,
    // so fall back to an isolated run and remember the job as belonging to this chat locally.
    let isolated = chatTargetUnsupported.value
    let job: { id?: string } | null = null
    if (!isolated) {
      try {
        job = await rpc<{ id?: string }>('cron.add', { ...base, sessionTarget: props.sessionKey })
      } catch (e) {
        if (!/unknown variant|sessionTarget|expected one of/i.test(errMsg(e))) throw e
        isolated = true
        chatTargetUnsupported.value = true
      }
    }
    if (isolated) job = await rpc<{ id?: string }>('cron.add', { ...base, sessionTarget: 'isolated' })
    if (job?.id) rememberJob(job.id)
    await routines.refresh()
    toast.success(
      draft.cadence === 'once' ? 'Reminder scheduled' : 'Recurring task scheduled',
      isolated ? 'This server runs scheduled tasks on their own; it is listed here so you can pause or delete it.' : 'It will continue this chat on schedule.',
    )
    draft.enabled = true
  } catch (e) {
    toast.error("Couldn't schedule it", errMsg(e))
  } finally {
    saving.value = false
  }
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
  <div class="scroll-y h-full px-3 py-3">
    <div class="flex flex-col gap-4">
      <section v-if="section === 'project'" class="flex flex-col gap-2">
        <div class="flex items-center gap-2 px-1">
          <h3 class="text-[10.5px] font-semibold tracking-wider text-faint uppercase">Project</h3>
        </div>
        <UiCard :padded="false" class="flex flex-col gap-2.5 p-2.5">
          <div class="flex min-w-0 items-center gap-2">
            <Icon name="lucide:folder-kanban" class="size-4 shrink-0 text-accent" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[13px] font-medium text-fg">{{ project?.label || 'No project' }}</p>
              <p class="truncate text-[10.5px] text-faint">{{ project?.directory || 'This chat stands alone' }}</p>
            </div>
            <UiBadge v-if="project" tone="accent">current</UiBadge>
          </div>
          <UiSelect v-model="moveTo" :options="projectOptions" :disabled="moving" aria-label="Move this chat to a project" />
          <div v-if="!creating" class="flex justify-end">
            <button type="button" class="press rounded-pill px-2 py-1 text-[11px] font-semibold text-accent hover:bg-surface-3" @click="creating = true">
              Add to another project
            </button>
          </div>
          <form v-else class="flex items-center gap-1.5" @submit.prevent="createAndAssign">
            <UiInput v-model="newProject" placeholder="New project name" class="min-w-0 flex-1" aria-label="New project name" />
            <UiButton type="submit" size="sm" variant="soft" :loading="creatingBusy" :disabled="!newProject.trim()">Create</UiButton>
            <UiIconButton icon="lucide:x" label="Cancel new project" size="sm" @click="creating = false" />
          </form>
        </UiCard>
      </section>

      <section v-if="section === 'tasks'" class="flex flex-col gap-2">
        <div class="flex items-center gap-2 px-1">
          <h3 class="text-[10.5px] font-semibold tracking-wider text-faint uppercase">Recurring task / reminder</h3>
        </div>
        <UiCard :padded="false" class="flex flex-col gap-2.5 p-2.5">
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
          <p v-if="draft.deliver && !routines.channelAccounts.value.length" class="text-[10.5px] text-faint">
            Push needs a connected channel — connect one in Channels, or turn push off.
          </p>
          <div class="flex flex-col gap-2 border-t border-line pt-2">
            <UiSwitch v-model="draft.deliver" label="Push when it runs" description="Also send the reply as a notification" />
            <UiSwitch v-model="draft.enabled" label="Start enabled" />
          </div>
          <UiButton block variant="soft" icon="lucide:calendar-plus" :loading="saving" :disabled="!draft.title.trim()" @click="schedule">
            {{ draft.cadence === 'once' ? 'Schedule reminder' : 'Schedule task' }}
          </UiButton>
          <p class="text-[10.5px] text-faint">Runs continue this chat itself — reminders fire once, then remove themselves.</p>
        </UiCard>

        <div v-if="chatJobs.length" class="flex flex-col gap-1.5">
          <div class="flex items-center justify-between px-1">
            <h4 class="text-[10.5px] font-semibold tracking-wider text-faint uppercase">For this chat</h4>
            <span class="text-[10.5px] tabular-nums text-faint">{{ chatJobs.length }}</span>
          </div>
          <div class="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface-2/40">
            <div v-for="j in chatJobs" :key="j.id" class="flex min-w-0 items-center gap-2 px-2.5 py-2">
              <Icon :name="j.enabled ? 'lucide:alarm-clock' : 'lucide:alarm-clock-off'" class="size-3.5 shrink-0" :class="j.enabled ? 'text-accent' : 'text-faint'" aria-hidden="true" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-[12.5px] text-fg">{{ j.name }}</p>
                <p class="truncate text-[10.5px] text-faint">{{ scheduleText(j.schedule) }}{{ j.enabled ? '' : ' · paused' }}</p>
              </div>
              <UiIconButton
                :icon="j.enabled ? 'lucide:pause' : 'lucide:play'"
                :label="j.enabled ? `Pause ${j.name}` : `Resume ${j.name}`"
                size="sm"
                @click="toggleJob(j, !j.enabled)"
              />
              <UiIconButton icon="lucide:trash-2" label="Delete scheduled task" size="sm" @click="removeJob(j)" />
            </div>
          </div>
        </div>
        <p v-else class="rounded-xl border border-dashed border-line px-3 py-3 text-center text-[11.5px] text-faint">
          No scheduled tasks for this chat yet.
        </p>
      </section>
    </div>
  </div>
</template>
