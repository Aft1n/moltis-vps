<script setup lang="ts">
import { cronExpr, describeSchedule, formatWhen, useRoutines, type CronJob, type CronRun } from '~/api/routines'
import { errMsg } from '~/api/shared'
import { buildBriefingPrompt, briefingPromptForEdit, briefingTimeFromExpr, BRIEFING_NAME, isBriefingJob } from '~/utils/briefing'
import { browserTimezone } from '~/utils/reminderParse'
import ReminderUpcoming from '~/components/reminders/ReminderUpcoming.vue'
import {
  getRoutineOrigin, setRoutineOrigin, stripOriginDelivery, summarizeRoutineRun, targetSessionKey,
  type RoutineRunSummary,
} from '~/utils/routineDelivery'

const props = withDefaults(defineProps<{ originSessionKey?: string }>(), { originSessionKey: 'main' })
const router = useRouter()
const conn = useConnection()
const toast = useToast()
const { on } = useMoltis()
const routines = useRoutines()

const latest = shallowRef<Record<string, CronRun>>({})
const originVersion = ref(0)
let loadSeq = 0
let refreshTimer: ReturnType<typeof setTimeout> | undefined

async function loadRuns() {
  const seq = ++loadSeq
  const jobs = routines.jobs.value.filter((j) => !j.system)
  const entries = await Promise.all(jobs.map(async (job) => {
    try {
      const runs = await routines.runs(job.id, 1)
      return [job.id, runs[0]] as const
    } catch {
      return [job.id, undefined] as const
    }
  }))
  if (seq !== loadSeq) return
  const next: Record<string, CronRun> = {}
  for (const [id, run] of entries) if (run) next[id] = run
  latest.value = next
}

async function refreshAll() {
  await routines.refresh()
  await loadRuns()
}

function scheduleRefresh() {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => { void refreshAll() }, 800)
}

onMounted(() => { void refreshAll() })
onUnmounted(() => clearTimeout(refreshTimer))
on('cron', scheduleRefresh)
on('chat', (p: { state?: string; sessionKey?: string }) => {
  if (p.state !== 'final' && p.state !== 'error') return
  if (p.sessionKey === 'main' || p.sessionKey?.startsWith('cron:')) scheduleRefresh()
})

const jobSignature = computed(() => routines.jobs.value
  .filter((j) => !j.system)
  .map((j) => `${j.id}:${j.state?.lastRunAtMs ?? ''}:${j.state?.lastStatus ?? ''}:${j.enabled ? 1 : 0}`)
  .join('|'))
watch(jobSignature, () => { void loadRuns() })

const now = ref(new Date())
const tick = setInterval(() => { now.value = new Date() }, 60_000)
onUnmounted(() => clearInterval(tick))

const userName = computed(() => String((conn.identity as { user_name?: string }).user_name || '').trim())
const greeting = computed(() => {
  const h = now.value.getHours()
  return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
})
const dateLabel = computed(() => now.value.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))

const visibleJobs = computed(() => routines.jobs.value.filter((j) => !j.system))
const nextRuns = computed(() => visibleJobs.value
  .filter((j) => j.enabled)
  .map((job) => ({
    job,
    nextAt: job.state?.nextRunAtMs ?? (job.schedule.kind === 'at' ? job.schedule.at_ms : undefined),
  }))
  .sort((a, b) => (a.nextAt ?? Number.MAX_SAFE_INTEGER) - (b.nextAt ?? Number.MAX_SAFE_INTEGER))
  .slice(0, 3))

const cards = computed<RoutineRunSummary[]>(() => {
  void originVersion.value
  return visibleJobs.value
    .map((job) => {
      const run = latest.value[job.id]
      if (!run) return null
      return summarizeRoutineRun(job, run, getRoutineOrigin(job.id))
    })
    .filter((x): x is RoutineRunSummary => !!x)
    .sort((a, b) => b.startedAtMs - a.startedAtMs)
    .slice(0, 2)
})

const briefingJob = computed<CronJob | null>(() => visibleJobs.value.find(isBriefingJob) ?? null)
const briefingSchedule = computed(() => (briefingJob.value ? describeSchedule(briefingJob.value.schedule) : ''))

function openCard(card: RoutineRunSummary) {
  if (card.openSessionKey) void router.push(`/c/${encodeURIComponent(card.openSessionKey)}`)
  else void router.push('/routines')
}

function toneOf(status: string): 'success' | 'danger' | 'neutral' {
  return status === 'ok' ? 'success' : status === 'error' ? 'danger' : 'neutral'
}

// ── morning briefing ──
const briefingOpen = ref(false)
const editingBriefing = ref(false)
const savingBriefing = ref(false)
const briefingError = ref('')
const draft = reactive({ name: BRIEFING_NAME, time: '09:00', tz: browserTimezone(), city: '', prompt: '' })

function openCreateBriefing() {
  editingBriefing.value = false
  briefingError.value = ''
  draft.name = BRIEFING_NAME
  draft.time = '09:00'
  draft.tz = browserTimezone()
  draft.city = ''
  draft.prompt = ''
  briefingOpen.value = true
}

function openEditBriefing() {
  const job = briefingJob.value
  if (!job) return
  editingBriefing.value = true
  briefingError.value = ''
  draft.name = job.name || BRIEFING_NAME
  draft.time = briefingTimeFromExpr(job.schedule.expr)
  draft.tz = job.schedule.tz || browserTimezone()
  draft.city = ''
  draft.prompt = stripOriginDelivery(briefingPromptForEdit(job))
  briefingOpen.value = true
}

async function saveBriefing() {
  if (savingBriefing.value) return
  const name = draft.name.trim() || BRIEFING_NAME
  const tz = draft.tz.trim() || browserTimezone()
  if (!/^\d{2}:\d{2}$/.test(draft.time)) {
    briefingError.value = 'Pick a time of day.'
    return
  }
  savingBriefing.value = true
  briefingError.value = ''
  try {
    if (editingBriefing.value && briefingJob.value) {
      const job = briefingJob.value
      const prompt = draft.prompt.trim()
      if (!prompt) {
        briefingError.value = 'Add a prompt for the briefing.'
        return
      }
      await routines.update(job.id, {
        name,
        schedule: { kind: 'cron', expr: cronExpr('daily', draft.time), tz },
        payload: {
          kind: 'agentTurn',
          message: prompt,
          ...(job.payload.model ? { model: job.payload.model } : {}),
          deliver: false,
        },
      })
      setRoutineOrigin(job.id, {
        originSessionKey: props.originSessionKey,
        routineName: name,
        targetSessionKey: targetSessionKey(job.sessionTarget),
        updatedAt: Date.now(),
      })
      originVersion.value++
      toast.success('Morning briefing updated', `Every day at ${draft.time} (${tz})`)
    } else {
      const prompt = draft.prompt.trim() || buildBriefingPrompt(draft.city)
      await routines.createForChat({
        name,
        schedule: { kind: 'cron', expr: cronExpr('daily', draft.time), tz },
        prompt,
        originSessionKey: props.originSessionKey,
        deliverToOrigin: false,
        sandbox: { enabled: false, image: null },
      })
      toast.success('Morning briefing set', `Every day at ${draft.time} (${tz}). Summaries appear here.`)
    }
    briefingOpen.value = false
  } catch (e) {
    briefingError.value = errMsg(e, "Couldn't save the morning briefing")
  } finally {
    savingBriefing.value = false
  }
}

async function toggleBriefing() {
  const job = briefingJob.value
  if (!job) return
  try {
    await routines.setEnabled(job.id, !job.enabled)
    toast.success(job.enabled ? 'Morning briefing paused' : 'Morning briefing on')
  } catch (e) {
    toast.error("Couldn't change the morning briefing", errMsg(e))
  }
}
</script>

<template>
  <section aria-label="Today" class="rounded-2xl border border-line bg-surface/80 p-4 text-left backdrop-blur sm:p-5">
    <header class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 class="text-[17px] leading-tight font-semibold tracking-tight text-fg">
        {{ greeting }}<template v-if="userName">, {{ userName }}</template>
      </h2>
      <span class="text-[13px] text-muted">{{ dateLabel }}</span>
      <NuxtLink to="/routines" class="ml-auto text-[12px] text-faint transition-colors hover:text-fg">Routines</NuxtLink>
    </header>

    <div class="mt-3 grid min-w-0 gap-4 sm:grid-cols-2">
      <section aria-label="Next routine runs" class="flex min-w-0 flex-col gap-1.5">
        <div class="flex items-center gap-1.5">
          <Icon name="lucide:alarm-clock" class="size-3.5 text-accent" aria-hidden="true" />
          <h3 class="text-[12px] font-medium text-muted">Next up</h3>
        </div>
        <ul v-if="nextRuns.length" class="flex min-w-0 flex-col gap-1">
          <li v-for="r in nextRuns" :key="r.job.id" class="flex min-w-0 items-baseline gap-2 text-[13px]">
            <span class="truncate text-fg">{{ r.job.name }}</span>
            <span class="ml-auto shrink-0 text-[11px] text-faint tabular-nums">
              {{ r.nextAt ? formatWhen(r.nextAt) : describeSchedule(r.job.schedule) }}
            </span>
          </li>
        </ul>
        <p v-else-if="routines.loading.value && !visibleJobs.length" class="text-[12px] text-faint">Checking your routines…</p>
        <p v-else-if="routines.error.value" class="text-[12px] text-faint">Couldn't load routines right now.</p>
        <p v-else class="text-[12px] text-faint">No routines scheduled yet.</p>
      </section>

      <ReminderUpcoming :jobs="routines.jobs.value" empty-text="No upcoming reminders." @changed="routines.refresh()" />

      <section v-if="cards.length" aria-label="Latest routine results" class="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
        <div class="flex items-center gap-1.5">
          <Icon name="lucide:sparkles" class="size-3.5 text-accent" aria-hidden="true" />
          <h3 class="text-[12px] font-medium text-muted">Latest results</h3>
        </div>
        <div class="grid min-w-0 gap-2 sm:grid-cols-2">
          <button
            v-for="c in cards"
            :key="c.jobId"
            type="button"
            class="press min-w-0 rounded-xl border border-line bg-surface-2/50 p-3 text-left transition-colors hover:border-line-strong"
            :aria-label="`Open routine ${c.name}`"
            @click="openCard(c)"
          >
            <span class="flex min-w-0 items-center gap-2">
              <span class="truncate text-[13px] font-medium text-fg">{{ c.name }}</span>
              <UiBadge :tone="toneOf(c.status)" dot class="!h-5 !px-2 !text-[10px]">{{ c.status }}</UiBadge>
            </span>
            <span class="mt-0.5 block text-[11px] text-faint">{{ formatWhen(c.startedAtMs) }}</span>
            <span v-if="c.facts.length" class="mt-1.5 flex flex-wrap gap-1">
              <span v-for="f in c.facts" :key="f" class="max-w-full truncate rounded-pill bg-surface px-2 py-0.5 text-[11px] text-muted">{{ f }}</span>
            </span>
            <span v-else-if="c.excerpt" class="mt-1.5 line-clamp-2 block text-[12px] leading-relaxed text-muted">{{ c.excerpt }}</span>
            <span v-else class="mt-1.5 block text-[12px] text-faint">{{ c.isMainTarget ? 'Posted in Launchpad' : 'No summary yet' }}</span>
          </button>
        </div>
      </section>

      <section aria-label="Morning briefing" class="flex min-w-0 flex-col gap-2 sm:col-span-2">
        <template v-if="briefingJob">
          <div class="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2.5">
            <Icon name="lucide:sunrise" class="size-4 shrink-0 text-accent" aria-hidden="true" />
            <span class="min-w-0 flex-1 basis-40">
              <span class="block truncate text-[13px] font-medium text-fg">{{ briefingJob.name }}</span>
              <span class="block truncate text-[11px] text-faint">{{ briefingSchedule }} · {{ briefingJob.enabled ? 'on' : 'paused' }}</span>
            </span>
            <span class="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                class="press rounded-pill border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg"
                @click="openEditBriefing"
              >
                Edit
              </button>
              <button
                type="button"
                class="press rounded-pill border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg"
                :aria-pressed="briefingJob.enabled"
                @click="toggleBriefing"
              >
                {{ briefingJob.enabled ? 'Turn off' : 'Turn on' }}
              </button>
            </span>
          </div>
        </template>
        <template v-else>
          <div class="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-dashed border-line bg-surface-2/30 px-3 py-2.5">
            <Icon name="lucide:sunrise" class="size-4 shrink-0 text-accent" aria-hidden="true" />
            <span class="min-w-0 flex-1 basis-40">
              <span class="block text-[13px] font-medium text-fg">Start the day with a calm summary</span>
              <span class="block text-[11px] text-faint">Memory-based priorities, open reminders and weather if you share a city. No calendar needed.</span>
            </span>
            <button
              type="button"
              class="press shrink-0 rounded-pill bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-fg shadow-glow"
              @click="openCreateBriefing"
            >
              Set up a morning briefing
            </button>
          </div>
        </template>
      </section>
    </div>

    <UiSheet
      v-model:open="briefingOpen"
      :title="editingBriefing ? 'Edit morning briefing' : 'Morning briefing'"
      description="A daily routine in its own routine chat; summaries show up here."
    >
      <form id="briefing-form" class="flex flex-col gap-4" @submit.prevent="saveBriefing">
        <UiField label="Name">
          <UiInput v-model="draft.name" :placeholder="BRIEFING_NAME" aria-label="Briefing name" />
        </UiField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UiField label="Every day at">
            <UiInput v-model="draft.time" type="time" aria-label="Briefing time" />
          </UiField>
          <UiField label="Timezone" hint="Defaults to your browser timezone">
            <UiInput v-model="draft.tz" placeholder="Europe/Paris" aria-label="Briefing timezone" />
          </UiField>
        </div>
        <UiField v-if="!editingBriefing" label="City for weather" hint="Optional. Leave empty to skip weather.">
          <UiInput v-model="draft.city" placeholder="e.g. Limassol" aria-label="City for weather" />
        </UiField>
        <UiField v-else label="Prompt" hint="What the routine is asked to write">
          <UiTextarea v-model="draft.prompt" :rows="8" aria-label="Briefing prompt" />
        </UiField>
        <p class="text-[12px] leading-relaxed text-faint">
          Calendar-less by design: it reads your memory and open reminders, and won’t invent appointments.
        </p>
        <p v-if="briefingError" role="alert" class="text-[13px] text-danger">{{ briefingError }}</p>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="briefingOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="briefing-form" icon="lucide:sunrise" :loading="savingBriefing">
          {{ editingBriefing ? 'Save briefing' : 'Create briefing' }}
        </UiButton>
      </template>
    </UiSheet>
  </section>
</template>
