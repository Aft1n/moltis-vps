<script setup lang="ts">
// Chat info: this conversation's sources, media, project and schedules in one panel.
// Reuses the chat stores/APIs — nothing here fetches anything new.
import { errMsg } from '~/api/shared'
import { useSessions } from '~/api/sessions'
import { useProjects } from '~/api/projects'
import { useRoutines, cronExpr, type CronJob, type CronSchedule } from '~/api/routines'
import type { ActivityScreenshot, ActivitySource, SideArtifact } from '~/utils/activity'

const props = defineProps<{
  sessionKey: string
  sources: ActivitySource[]
  screenshots: ActivityScreenshot[]
  artifacts: SideArtifact[]
  lastPrompt: string
}>()
const emit = defineEmits<{
  image: [url: string, all: { url: string; name?: string }[]]
  close: []
}>()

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

// ── sources, grouped by domain ──
const groups = computed(() => {
  const byHost = new Map<string, { host: string; items: ActivitySource[]; last: number }>()
  for (const s of props.sources) {
    let host = ''
    try { host = new URL(s.url).hostname.replace(/^www\./, '') } catch { host = s.url }
    const g = byHost.get(host) ?? { host, items: [], last: 0 }
    g.items.push(s)
    g.last = Math.max(g.last, s.at ?? 0)
    byHost.set(host, g)
  }
  return Array.from(byHost.values())
    .sort((a, b) => b.items.length - a.items.length || a.host.localeCompare(b.host))
    .map((g) => ({ ...g, items: g.items.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)) }))
})
const expanded = reactive(new Set<string>())
const showAll = reactive(new Set<string>())
const sourceCount = computed(() => props.sources.length)
function toggleGroup(host: string) {
  if (expanded.has(host)) expanded.delete(host)
  else expanded.add(host)
}
function rowsOf(host: string, items: ActivitySource[]) {
  return showAll.has(host) ? items : items.slice(0, 4)
}
const { copy } = useClipboard({ copiedDuring: 1600, legacy: true })
async function copyLinks() {
  try {
    await copy(props.sources.map((s) => s.url).join('\n'))
    toast.success('Links copied', `${props.sources.length} source${props.sources.length === 1 ? '' : 's'} on the clipboard.`)
  } catch {
    toast.error("Couldn't copy the links")
  }
}
function when(at?: number) {
  if (!at) return ''
  const d = new Date(at)
  if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

// ── media & artifacts ──
const mediaCount = computed(() => props.screenshots.length + props.artifacts.length)
const allShots = computed(() => props.screenshots.map((s) => ({ url: s.url, name: s.title })))
function openShot(url: string) {
  emit('image', url, allShots.value)
}
const preview = reactive<{ open: boolean; artifact: SideArtifact | null }>({ open: false, artifact: null })
function openArtifact(a: SideArtifact) {
  preview.artifact = a
  preview.open = true
}
function artifactLabel(a: SideArtifact) {
  const b = a.blocks[0]
  const type = b?.type || 'artifact'
  const title = b?.title || b?.label || ''
  return title ? `${type} · ${title}` : `${type}${a.blocks.length > 1 ? ` +${a.blocks.length - 1}` : ''}`
}
const genVariant = ref<'native' | 'a2ui'>('native')
onMounted(() => {
  try { genVariant.value = localStorage.getItem('moltis-genui') === 'a2ui' ? 'a2ui' : 'native' }
  catch { /* private mode */ }
})
async function copyJson(raw: string) {
  try {
    await copy(raw)
    toast.success('Artifact copied')
  } catch {
    toast.error("Couldn't copy the artifact")
  }
}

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
  deliver: true,
  channel: '',
  enabled: true,
})
const prefilled = ref(false)
function prefill() {
  if (prefilled.value) return
  prefilled.value = true
  draft.title = chatTitle.value.slice(0, 60)
  draft.prompt = props.lastPrompt.slice(0, 1000)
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
async function schedule() {
  const title = draft.title.trim()
  if (!title || saving.value) return
  const sched = buildSchedule()
  if (!sched) {
    toast.error('Pick a future time', 'A reminder needs a date and time in the future.')
    return
  }
  saving.value = true
  try {
    await routines.create({
      name: title,
      schedule: sched,
      payload: {
        kind: 'agentTurn',
        text: (draft.prompt.trim() || title).slice(0, 2000),
        deliver: draft.deliver,
        channel: draft.channel || undefined,
      },
      sessionTarget: props.sessionKey,
      deleteAfterRun: draft.cadence === 'once',
      enabled: draft.enabled,
      sandbox: { enabled: false, image: null },
    })
    toast.success(draft.cadence === 'once' ? 'Reminder scheduled' : 'Recurring task scheduled', 'It will continue this chat on schedule.')
    prefilled.value = false
    draft.enabled = true
  } catch (e) {
    toast.error("Couldn't schedule it", errMsg(e))
  } finally {
    saving.value = false
  }
}

const chatJobs = computed(() => routines.jobs.value.filter((j) => j.sessionTarget === props.sessionKey))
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
    const [, m, h] = expr.split(/\s+/)
    return `Every day · ${h!.padStart(2, '0')}:${m!.padStart(2, '0')}`
  }
  if (/^(\d+)\s+(\d+)\s+\*\s+\*\s+1\s*$/.test(expr)) {
    const [, m, h] = expr.split(/\s+/)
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
    toast.success('Task deleted')
  } catch (e) {
    toast.error("Couldn't delete it", errMsg(e))
  }
}
</script>

<template>
  <div class="scroll-y h-full px-3 py-3">
    <div class="flex flex-col gap-4">
      <!-- Sources -->
      <section class="flex flex-col gap-2">
        <div class="flex items-center gap-2 px-1">
          <h3 class="text-[10.5px] font-semibold tracking-wider text-faint uppercase">Sources</h3>
          <span class="text-[10.5px] tabular-nums text-faint">{{ sourceCount }}</span>
          <span class="flex-1" />
          <button v-if="sourceCount" type="button" class="press rounded-pill px-2 py-1 text-[10.5px] font-semibold text-accent hover:bg-surface-3" @click="copyLinks">
            Copy all links
          </button>
        </div>

        <div v-if="groups.length" class="flex flex-col gap-1.5">
          <div v-for="g in groups" :key="g.host" class="overflow-hidden rounded-xl border border-line bg-surface-2/40">
            <button
              type="button"
              class="press flex w-full min-w-0 items-center gap-2 px-2.5 py-2 text-left"
              :aria-expanded="expanded.has(g.host)"
              :aria-controls="`src-${g.host.replace(/[^a-z0-9]/gi, '-')}`"
              @click="toggleGroup(g.host)"
            >
              <Icon name="lucide:globe" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate text-[12.5px] font-medium text-fg">{{ g.host }}</span>
              <span class="shrink-0 rounded-md bg-surface-3 px-1.5 py-0.5 text-[10.5px] tabular-nums text-faint">{{ g.items.length }}</span>
              <span class="shrink-0 text-[10.5px] text-faint">{{ when(g.last) }}</span>
              <Icon :name="expanded.has(g.host) ? 'lucide:chevron-up' : 'lucide:chevron-down'" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
            </button>
            <div v-if="expanded.has(g.host)" :id="`src-${g.host.replace(/[^a-z0-9]/gi, '-')}`" class="divide-y divide-line border-t border-line">
              <a
                v-for="s in rowsOf(g.host, g.items)"
                :key="s.url"
                :href="s.url"
                target="_blank"
                rel="noopener noreferrer"
                class="press group flex min-w-0 items-center gap-2 px-2.5 py-1.5"
              >
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-[12px] text-fg">{{ s.title || g.host }}</span>
                  <span class="block truncate text-[10.5px] text-faint">{{ s.url }}</span>
                </span>
                <span class="shrink-0 text-[10.5px] text-accent opacity-70 group-hover:opacity-100">Open</span>
              </a>
              <button
                v-if="g.items.length > 4"
                type="button"
                class="press w-full px-2.5 py-1.5 text-left text-[10.5px] font-semibold text-accent hover:bg-surface-3"
                @click="showAll.has(g.host) ? showAll.delete(g.host) : showAll.add(g.host)"
              >
                {{ showAll.has(g.host) ? 'Show less' : `Show all (${g.items.length})` }}
              </button>
            </div>
          </div>
        </div>
        <p v-else class="rounded-xl border border-dashed border-line px-3 py-3 text-center text-[11.5px] text-faint">
          No pages yet — sources appear when the agent browses or reads the web.
        </p>
      </section>

      <!-- Media & artifacts -->
      <section class="flex flex-col gap-2">
        <div class="flex items-center gap-2 px-1">
          <h3 class="text-[10.5px] font-semibold tracking-wider text-faint uppercase">Media &amp; artifacts</h3>
          <span class="text-[10.5px] tabular-nums text-faint">{{ mediaCount }}</span>
        </div>
        <div v-if="mediaCount" class="grid grid-cols-2 gap-1.5">
          <button
            v-for="s in screenshots"
            :key="`m-${s.url}`"
            type="button"
            class="press min-w-0 overflow-hidden rounded-xl border border-line bg-surface-3"
            :aria-label="`Open screenshot ${s.title || ''}`"
            @click="openShot(s.url)"
          >
            <img :src="s.url" :alt="s.title || 'Screenshot'" class="block h-16 w-full object-cover" loading="lazy" decoding="async">
            <span class="block truncate border-t border-line bg-surface-2/60 px-1.5 py-1 text-[10.5px] text-faint">{{ s.title || 'Screenshot' }}</span>
          </button>
          <button
            v-for="a in artifacts"
            :key="`a-${a.id}`"
            type="button"
            class="press flex min-h-16 min-w-0 flex-col justify-between rounded-xl border border-line bg-surface-2/60 p-2 text-left"
            :aria-label="`Open artifact ${artifactLabel(a)}`"
            @click="openArtifact(a)"
          >
            <Icon name="lucide:square-dashed-mouse-pointer" class="size-4 text-accent" aria-hidden="true" />
            <span class="mt-1 line-clamp-2 min-w-0 text-[11px] leading-snug text-fg">{{ artifactLabel(a) }}</span>
            <span class="mt-0.5 truncate text-[10px] text-faint">{{ a.blocks.length }} block{{ a.blocks.length === 1 ? '' : 's' }} · Open</span>
          </button>
        </div>
        <p v-else class="rounded-xl border border-dashed border-line px-3 py-3 text-center text-[11.5px] text-faint">
          Nothing visual yet — screenshots and cards the agent makes land here.
        </p>
      </section>

      <!-- Project -->
      <section class="flex flex-col gap-2">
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

      <!-- Recurring task / reminder -->
      <section class="flex flex-col gap-2">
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
      </section>
    </div>

    <UiDialog v-model:open="preview.open" :title="preview.artifact ? artifactLabel(preview.artifact) : 'Artifact'" description="From this chat">
      <div v-if="preview.artifact" class="scroll-y max-h-[60vh]">
        <ChatGenUi :blocks="preview.artifact.blocks" :variant="genVariant" @image="(u) => openShot(u)" />
      </div>
      <template #footer>
        <UiButton v-if="preview.artifact" variant="ghost" icon="lucide:copy" @click="copyJson(preview.artifact.raw)">Copy JSON</UiButton>
        <UiButton variant="solid" @click="preview.open = false">Close</UiButton>
      </template>
    </UiDialog>
  </div>
</template>
