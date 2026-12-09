<script setup lang="ts">
import { errMsg } from '~/api/shared'
import { useSkills, type ClawHubInfo, type ClawHubResult, type SecurityScan } from '~/api/skills'

const toast = useToast()
const { clawhubSearch, clawhubInfo, clawhubScan, clawhubInstall } = useSkills()

const query = ref('')
const results = shallowRef<ClawHubResult[]>([])
const searching = ref(false)
const searched = ref(false)
const error = ref<string | null>(null)

const active = shallowRef<ClawHubResult | null>(null)
const open = computed({ get: () => !!active.value, set: (v) => { if (!v) active.value = null } })
const info = shallowRef<ClawHubInfo | null>(null)
const scan = shallowRef<SecurityScan | null>(null)
const detailLoading = ref(false)
const installing = ref(false)
const installed = ref(false)

let timer: ReturnType<typeof setTimeout> | null = null
let generation = 0
onScopeDispose(() => { if (timer) clearTimeout(timer) })

async function run(q: string, gen: number) {
  if (gen !== generation) return
  const text = q.trim()
  if (!text) { results.value = []; searched.value = false; error.value = null; return }
  searching.value = true
  error.value = null
  try {
    const found = await clawhubSearch(text)
    if (gen !== generation) return
    results.value = found
    searched.value = true
  } catch (e) {
    if (gen !== generation) return
    results.value = []
    searched.value = true
    error.value = errMsg(e, 'ClawHub search failed')
    toast.error('ClawHub search failed', error.value)
  } finally {
    if (gen === generation) searching.value = false
  }
}

function scheduleSearch() {
  const gen = ++generation
  searching.value = false
  searched.value = false
  results.value = []
  error.value = null
  if (timer) clearTimeout(timer)
  if (!query.value.trim()) return
  timer = setTimeout(() => run(query.value, gen), 300)
}
watch(query, scheduleSearch)

function searchNow() {
  if (timer) clearTimeout(timer)
  run(query.value, ++generation)
}

async function openDetail(result: ClawHubResult) {
  active.value = result
  info.value = null
  scan.value = null
  installed.value = false
  detailLoading.value = true
  const reference = result.installRef || result.slug
  try {
    const [i, s] = await Promise.all([
      clawhubInfo(reference).catch(() => null),
      clawhubScan(reference),
    ])
    info.value = i
    scan.value = s
    if (!i) toast.error("Couldn't load this skill", 'ClawHub did not return its details.')
  } catch (e) {
    toast.error("Couldn't load this skill", errMsg(e))
  } finally {
    detailLoading.value = false
  }
}

async function install() {
  if (!active.value || installing.value) return
  installing.value = true
  try {
    await clawhubInstall(active.value.installRef || active.value.slug)
    installed.value = true
    toast.success('Installed', 'Review and enable it in the Skills tab.')
  } catch (e) {
    toast.error("Couldn't install", errMsg(e))
  } finally {
    installing.value = false
  }
}

function ago(ms?: number) {
  if (!ms) return ''
  const mins = Math.floor((Date.now() - ms) / 60_000)
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  const months = Math.floor(days / 30)
  return months < 12 ? `${months}mo ago` : `${Math.floor(months / 12)}y ago`
}
function num(n?: number) {
  if (!n) return ''
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

const clean = computed(() => scan.value?.status === 'clean')
const d = computed(() => info.value)
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-baseline gap-2">
      <h2 class="text-lg font-semibold tracking-tight text-fg">ClawHub</h2>
      <span class="text-[13px] text-faint">
        52k+ community skills from
        <a href="https://clawhub.ai" target="_blank" rel="noopener noreferrer" class="text-accent hover:underline">clawhub.ai</a>
      </span>
    </div>

    <form class="flex flex-col gap-2 sm:flex-row" @submit.prevent="searchNow">
      <UiInput v-model="query" icon="lucide:search" placeholder="Search skills (csv, weather, github…)" clearable class="flex-1" />
      <UiButton type="submit" variant="solid" :loading="searching" :disabled="!query.trim()">Search</UiButton>
    </form>

    <div v-if="error" class="rounded-xl border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger">
      ClawHub search failed: {{ error }}
    </div>

    <div v-if="searching" class="flex flex-col gap-2">
      <UiSkeleton v-for="i in 4" :key="i" class="h-16" />
    </div>
    <div v-else-if="results.length" class="flex flex-col gap-2">
      <UiCard v-for="r in results" :key="r.installRef || r.slug" interactive @click="openDetail(r)">
        <div class="flex items-center gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span v-if="r.ownerHandle" class="text-xs text-faint">@{{ r.ownerHandle }} /</span>
              <span class="font-mono text-sm font-medium text-fg">{{ r.displayName || r.slug }}</span>
              <UiBadge v-if="r.version" tone="neutral">v{{ r.version }}</UiBadge>
              <span v-if="r.stars" class="text-xs text-faint">★ {{ r.stars }}</span>
              <span v-if="r.downloads" class="text-xs text-faint">{{ num(r.downloads) }} downloads</span>
              <span v-if="r.updatedAt" class="text-xs text-faint">{{ ago(r.updatedAt) }}</span>
            </div>
            <p v-if="r.summary" class="mt-0.5 line-clamp-2 text-[13px] text-muted">{{ r.summary }}</p>
          </div>
          <Icon name="lucide:chevron-right" class="size-4 shrink-0 text-faint" aria-hidden="true" />
        </div>
      </UiCard>
    </div>
    <UiEmpty v-else-if="searched && !error" compact icon="lucide:search-x" title="Nothing found" text="Try a different search term." />

    <UiSheet v-model:open="open" :title="active?.displayName || active?.slug || 'ClawHub skill'" :description="active?.summary">
      <div v-if="detailLoading" class="flex flex-col gap-3">
        <UiSkeleton class="h-8 w-2/3" />
        <UiSkeleton class="h-24" />
        <UiSkeleton class="h-32" />
      </div>
      <UiEmpty v-else-if="!d" compact icon="lucide:cloud-off" title="No details" text="ClawHub didn't return details for this skill. You can still open it on ClawHub." />
      <div v-else class="flex flex-col gap-4">
        <div class="flex items-center gap-3">
          <UiAvatar v-if="d.owner?.handle" :name="d.owner.displayName || d.owner.handle" :size="36" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-[15px] font-medium text-fg">{{ d.skill.displayName || d.skill.slug }}</p>
            <p v-if="d.owner?.handle" class="text-xs text-faint">@{{ d.owner.handle }}</p>
          </div>
          <UiBadge v-if="d.latestVersion?.version" tone="neutral">v{{ d.latestVersion.version }}</UiBadge>
        </div>

        <p v-if="d.skill.summary" class="text-[15px] leading-relaxed text-muted">{{ d.skill.summary }}</p>

        <div v-if="d.skill.stats" class="flex flex-wrap gap-4 text-[13px] text-faint">
          <span v-if="d.skill.stats.stars">★ {{ d.skill.stats.stars }} stars</span>
          <span v-if="d.skill.stats.downloads">{{ num(d.skill.stats.downloads) }} downloads</span>
          <span v-if="d.skill.stats.installsAllTime">{{ d.skill.stats.installsAllTime }} installs</span>
        </div>

        <div v-if="scan" :class="['rounded-xl border px-3 py-2.5 text-[13px]', clean ? 'border-success/40 bg-success-soft' : 'border-warning/40 bg-warning-soft']">
          <div class="mb-1 flex items-center gap-1.5 font-medium">
            <Icon :name="clean ? 'lucide:shield-check' : 'lucide:shield-alert'" class="size-4" :class="clean ? 'text-success' : 'text-warning'" aria-hidden="true" />
            Security scan: {{ clean ? 'Benign' : scan?.status || 'Unknown' }}
            <span v-if="!clean && scan?.hasWarnings" class="text-warning">· has warnings</span>
          </div>
          <div v-if="scan?.scanners?.vt" class="flex flex-wrap items-center gap-1.5 text-muted">
            <span class="font-medium">VirusTotal:</span>
            <span :class="scan.scanners.vt.verdict === 'benign' ? 'text-success' : 'text-warning'">{{ scan.scanners.vt.verdict || 'unknown' }}</span>
            <a v-if="scan.virustotalUrl" :href="scan.virustotalUrl" target="_blank" rel="noopener noreferrer" class="text-accent hover:underline">view report</a>
          </div>
          <div v-if="scan?.scanners?.llm" class="flex flex-wrap items-center gap-1.5 text-muted">
            <span class="font-medium">AI analysis:</span>
            <span :class="scan.scanners.llm.verdict === 'benign' ? 'text-success' : 'text-warning'">{{ scan.scanners.llm.verdict || 'unknown' }}</span>
          </div>
        </div>

        <div v-if="d.latestVersion?.changelog" class="flex flex-col gap-1">
          <span class="text-[11px] font-medium tracking-wide text-faint uppercase">Changelog · v{{ d.latestVersion.version }}</span>
          <pre class="scroll-y max-h-32 rounded-xl border border-line bg-surface-2 p-3 font-mono text-xs whitespace-pre-wrap text-muted">{{ d.latestVersion.changelog }}</pre>
        </div>
        <p v-if="d.latestVersion?.license" class="text-xs text-faint">License: {{ d.latestVersion.license }}</p>
        <p v-if="d.moderation?.isSuspicious" class="rounded-xl border border-warning/40 bg-warning-soft px-3 py-2 text-[13px] text-warning">
          Flagged by ClawHub moderation{{ d.moderation.verdict ? `: ${d.moderation.verdict}` : '' }}.
        </p>

        <div class="flex flex-wrap gap-2">
          <UiButton variant="solid" icon="lucide:download" :loading="installing" :disabled="installed" @click="install">{{ installed ? 'Installed' : 'Install' }}</UiButton>
          <UiButton icon="lucide:external-link" :to="`https://clawhub.ai/${d.owner?.handle || '_'}/${d.skill.slug}`">Open on ClawHub</UiButton>
        </div>
      </div>
    </UiSheet>
  </div>
</template>
