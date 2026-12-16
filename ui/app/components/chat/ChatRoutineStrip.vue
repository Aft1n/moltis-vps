<script setup lang="ts">
import { formatWhen, useRoutines, type CronRun } from '~/api/routines'
import { errMsg } from '~/api/shared'
import {
  getRoutineOrigin, isUnsupportedTargetError, planRetarget, setRoutineOrigin, summarizeRoutineRun,
  type RoutineRunSummary,
} from '~/utils/routineDelivery'

const router = useRouter()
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

onMounted(async () => {
  await refreshAll()
})
onUnmounted(() => clearTimeout(refreshTimer))
on('cron', scheduleRefresh)
on('chat', (p: { state?: string; sessionKey?: string }) => {
  if (p.state !== 'final' && p.state !== 'error') return
  if (p.sessionKey === 'main' || p.sessionKey?.startsWith('cron:')) scheduleRefresh()
})
useIntervalFn(() => { void routines.refresh() }, 60_000)

const jobSignature = computed(() => routines.jobs.value
  .filter((j) => !j.system)
  .map((j) => `${j.id}:${j.state?.lastRunAtMs ?? ''}:${j.state?.lastStatus ?? ''}:${j.enabled ? 1 : 0}`)
  .join('|'))
watch(jobSignature, () => { void loadRuns() })

const cards = computed<RoutineRunSummary[]>(() => {
  void originVersion.value
  return routines.jobs.value
    .filter((j) => !j.system)
    .map((job) => {
      const run = latest.value[job.id]
      if (!run) return null
      return summarizeRoutineRun(job, run, getRoutineOrigin(job.id))
    })
    .filter((x): x is RoutineRunSummary => !!x)
    .sort((a, b) => b.startedAtMs - a.startedAtMs)
    .slice(0, 3)
})

const moving = ref<string | null>(null)
async function moveOutOfLaunchpad(jobId: string) {
  const job = routines.jobs.value.find((j) => j.id === jobId)
  if (!job || moving.value) return
  moving.value = jobId
  try {
    const plan = planRetarget(job, 'main', { deliverToOrigin: false })
    let isolated = false
    try {
      await routines.update(job.id, { payload: plan.payload, sessionTarget: plan.sessionTarget })
    } catch (e) {
      if (!isUnsupportedTargetError(errMsg(e))) throw e
      isolated = true
      await routines.update(job.id, { payload: plan.payload, sessionTarget: 'isolated' })
    }
    setRoutineOrigin(job.id, { ...plan.origin, targetSessionKey: isolated ? null : plan.origin.targetSessionKey })
    originVersion.value++
    toast.success('Moved to its own routine chat', `“${job.name}” will no longer post into Launchpad.`)
  } catch (e) {
    toast.error("Couldn't move the routine", errMsg(e))
  } finally { moving.value = null }
}

function openCard(card: RoutineRunSummary) {
  if (card.openSessionKey) void router.push(`/c/${encodeURIComponent(card.openSessionKey)}`)
  else void router.push('/routines')
}

function toneOf(status: string): 'success' | 'danger' | 'neutral' {
  return status === 'ok' ? 'success' : status === 'error' ? 'danger' : 'neutral'
}

function sparkPoints(values: number[]): string {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  return values.map((v, i) => `${(i / (values.length - 1 || 1)) * 76},${22 - ((v - min) / span) * 18}`).join(' ')
}
</script>

<template>
  <section v-if="cards.length" class="mb-2" aria-label="Recent routine runs">
    <div class="flex items-center gap-1.5 px-1 pb-1">
      <Icon name="lucide:alarm-clock" class="size-3.5 text-accent" aria-hidden="true" />
      <span class="text-[12px] font-medium text-muted">Recent routines</span>
      <NuxtLink to="/routines" class="ml-auto text-[12px] text-faint transition-colors hover:text-fg">Manage</NuxtLink>
    </div>
    <div class="flex gap-2 overflow-x-auto pb-1">
      <div
        v-for="c in cards"
        :key="c.jobId"
        class="min-w-[220px] max-w-[300px] flex-1 rounded-2xl border border-line bg-surface/80 p-3 backdrop-blur transition-colors hover:border-line-strong"
      >
        <button type="button" class="press block w-full text-left" :aria-label="`Open routine ${c.name}`" @click="openCard(c)">
          <span class="flex min-w-0 items-center gap-2">
            <span class="truncate text-[13px] font-semibold text-fg">{{ c.name }}</span>
            <UiBadge :tone="toneOf(c.status)" dot class="!h-5 !px-2 !text-[10px]">{{ c.status }}</UiBadge>
          </span>
          <span class="mt-0.5 block text-[11px] text-faint">{{ formatWhen(c.startedAtMs) }}</span>
          <svg v-if="c.spark" viewBox="0 0 80 24" class="mt-2 h-6 w-full text-accent" aria-hidden="true">
            <polyline :points="sparkPoints(c.spark)" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span v-if="c.facts.length" class="mt-2 flex flex-wrap gap-1.5">
            <span v-for="f in c.facts" :key="f" class="max-w-full truncate rounded-pill bg-surface-2 px-2 py-0.5 text-[11px] text-muted">{{ f }}</span>
          </span>
          <span v-else-if="c.excerpt" class="mt-1.5 line-clamp-2 block text-[12px] leading-relaxed text-muted">{{ c.excerpt }}</span>
          <span v-else-if="c.isMainTarget" class="mt-1.5 block text-[12px] text-faint">Posted in Launchpad</span>
          <span v-else class="mt-1.5 block text-[12px] text-faint">Waiting for a result</span>
        </button>
        <div v-if="c.isMainTarget" class="mt-2 flex justify-end">
          <button
            type="button"
            class="press rounded-pill border border-line bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
            :disabled="moving === c.jobId"
            @click="moveOutOfLaunchpad(c.jobId)"
          >
            {{ moving === c.jobId ? 'Moving…' : 'Move to routine chat' }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
