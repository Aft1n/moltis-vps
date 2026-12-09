<script setup lang="ts">
import { errMsg } from '~/api/shared'
import {
  skillRepoHref, shortSha, type RepoSummary, type SkillDetailData, type SkillSummary,
} from '~/api/skills'
import { useSkills } from '~/api/skills'

const props = defineProps<{ repo: RepoSummary }>()

const toast = useToast()
const { confirm } = useConfirm()
const { search, refresh, setEnabled, exportRepo, removeRepo, unquarantine, detail: loadDetail } = useSkills()

const expanded = ref(false)
const query = ref('')
const all = shallowRef<SkillSummary[]>([])
const results = shallowRef<SkillSummary[]>([])
const searching = ref(false)
const loadingSkills = ref(false)
const busy = ref<string | null>(null)
const detail = shallowRef<SkillDetailData | null>(null)
const detailOpen = computed({ get: () => !!detail.value, set: (v) => { if (!v) detail.value = null } })

const orphan = computed(() => props.repo.orphaned === true)
const label = computed(() => (orphan.value ? props.repo.repo_name || props.repo.source : props.repo.source))
const href = computed(() => (orphan.value ? null : skillRepoHref(props.repo.source)))
const shown = computed(() => (query.value.trim() ? results.value : all.value))
const unenabled = computed(() =>
  all.value.length ? all.value.filter((s) => !s.enabled).length : props.repo.skill_count - props.repo.enabled_count,
)

let timer: ReturnType<typeof setTimeout> | null = null
watch(query, (q) => {
  if (timer) clearTimeout(timer)
  const text = q.trim()
  if (!text) { results.value = []; searching.value = false; return }
  searching.value = true
  timer = setTimeout(async () => {
    try { results.value = await search(props.repo.source, text) }
    catch (e) { toast.error("Couldn't search skills", errMsg(e)) }
    finally { searching.value = false }
  }, 200)
})
onScopeDispose(() => { if (timer) clearTimeout(timer) })

async function load() {
  if (orphan.value) return
  loadingSkills.value = true
  try { all.value = await search(props.repo.source, '') }
  catch (e) { toast.error("Couldn't list skills", errMsg(e)) }
  finally { loadingSkills.value = false }
}

function toggle() {
  expanded.value = !expanded.value
  if (expanded.value) load()
}

async function openDetail(sk: SkillSummary) {
  busy.value = sk.name
  try { detail.value = await loadDetail(props.repo.source, sk.name) }
  catch (e) { toast.error("Couldn't load skill", errMsg(e)) }
  finally { busy.value = null }
}

async function install(sk: SkillSummary) {
  if (busy.value) return
  busy.value = sk.name
  try {
    await setEnabled(props.repo.source, sk.name, true)
    all.value = all.value.map((s) => (s.name === sk.name ? { ...s, enabled: true } : s))
    toast.success(`Installed ${sk.display_name || sk.name}`)
  } catch (e) { toast.error("Couldn't install skill", errMsg(e)) }
  finally { busy.value = null }
}

async function installAll() {
  if (!all.value.length) await load()
  const targets = all.value.filter((s) => !s.enabled)
  if (!targets.length) return
  if (!await confirm({ title: `Install ${targets.length} skills?`, text: 'Each skill is enabled one by one.', confirmLabel: 'Install all' })) return
  busy.value = '*'
  let done = 0
  for (const s of targets) {
    try { await setEnabled(props.repo.source, s.name, true, false); done++ }
    catch (e) { toast.error(`Couldn't install ${s.name}`, errMsg(e)) }
  }
  busy.value = null
  await refresh()
  all.value = await search(props.repo.source, '').catch(() => all.value)
  if (done) toast.success(`Installed ${done} skill${done > 1 ? 's' : ''}`)
}

async function exportBundle() {
  busy.value = 'export'
  try { await exportRepo(props.repo.source); toast.success(`Exported ${label.value}`) }
  catch (e) { toast.error("Couldn't export", errMsg(e)) }
  finally { busy.value = null }
}

async function clearQuarantine() {
  if (!await confirm({ title: `Clear quarantine for ${props.repo.source}?`, confirmLabel: 'Clear' })) return
  busy.value = 'quarantine'
  try { await unquarantine(props.repo.source); toast.success('Quarantine cleared') }
  catch (e) { toast.error("Couldn't clear quarantine", errMsg(e)) }
  finally { busy.value = null }
}

async function removeRepoAction() {
  if (!await confirm({ title: `Remove ${props.repo.source}?`, text: 'Its installed skills stop working.', confirmLabel: 'Remove', danger: true })) return
  busy.value = 'remove'
  try { await removeRepo(props.repo.source); toast.success('Repository removed') }
  catch (e) { toast.error("Couldn't remove repository", errMsg(e)) }
  finally { busy.value = null }
}
</script>

<template>
  <UiCard :padded="false" class="overflow-hidden">
    <div class="flex flex-wrap items-center gap-3 p-4">
      <div class="flex min-w-0 flex-1 items-center gap-3">
        <button type="button" class="grid size-8 shrink-0 place-items-center rounded-lg text-faint hover:text-fg" :aria-expanded="expanded" :aria-label="expanded ? 'Collapse repository' : 'Expand repository'" @click="toggle">
          <Icon :name="expanded ? 'lucide:chevron-down' : 'lucide:chevron-right'" class="size-4" aria-hidden="true" />
        </button>
        <span v-if="!orphan" class="grid size-6 shrink-0 place-items-center rounded-md bg-surface-2 text-muted"><Icon name="lucide:git-branch" class="size-3.5" aria-hidden="true" /></span>
        <div class="min-w-0 flex-1">
          <a v-if="href" :href="href" target="_blank" rel="noopener noreferrer" class="block truncate font-mono text-sm font-medium text-fg hover:text-accent">{{ label }}</a>
          <span v-else class="block truncate font-mono text-sm font-medium text-fg">{{ label }}</span>
          <span class="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-faint">
            <span>{{ repo.enabled_count }}/{{ repo.skill_count }} enabled</span>
            <UiBadge v-if="repo.trusted_count === repo.skill_count && repo.skill_count" tone="success">trusted</UiBadge>
            <UiBadge v-else-if="repo.trusted_count != null && repo.skill_count" tone="warning">{{ repo.trusted_count }}/{{ repo.skill_count }} trusted</UiBadge>
            <UiBadge v-if="repo.quarantined" tone="warning" icon="lucide:shield-alert">Quarantined</UiBadge>
          </span>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <UiButton v-if="!orphan && unenabled > 0" size="sm" :loading="busy === '*'" @click="installAll">Install all</UiButton>
        <UiIconButton v-if="!orphan" icon="lucide:package-down" label="Export bundle" size="sm" :loading="busy === 'export'" @click="exportBundle" />
        <UiButton v-if="repo.quarantined" size="sm" :loading="busy === 'quarantine'" @click="clearQuarantine">Clear quarantine</UiButton>
        <UiIconButton icon="lucide:trash-2" label="Remove repository" variant="danger" size="sm" :loading="busy === 'remove'" @click="removeRepoAction" />
      </div>
    </div>

    <div v-if="expanded" class="border-t border-line bg-surface-2/40 p-4">
      <div v-if="repo.quarantined || repo.provenance" class="mb-3 flex flex-col gap-1 text-[13px] text-muted">
        <span v-if="repo.quarantined" class="font-medium text-warning">Quarantined{{ repo.quarantine_reason ? `: ${repo.quarantine_reason}` : '' }}</span>
        <span v-if="repo.provenance?.original_source">Original source: <span class="font-mono">{{ repo.provenance.original_source }}</span></span>
        <span v-if="repo.provenance?.original_commit_sha">Original commit: <span class="font-mono">{{ shortSha(repo.provenance.original_commit_sha) }}</span></span>
        <span v-if="repo.provenance?.imported_from">Imported from: <span class="font-mono">{{ repo.provenance.imported_from }}</span></span>
      </div>

      <UiInput v-model="query" icon="lucide:search" placeholder="Search skills in this repository…" clearable :disabled="orphan" class="mb-3" />

      <div v-if="loadingSkills || searching" class="flex items-center gap-2 py-3 text-sm text-muted">
        <UiSpinner :size="16" />{{ searching ? 'Searching…' : 'Loading skills…' }}
      </div>
      <UiEmpty v-else-if="!shown.length" compact icon="lucide:search-x" title="No skills here" :text="query ? 'Try another search.' : 'This repository has no discoverable skills.'" />
      <div v-else class="flex flex-col gap-1.5">
        <div v-for="sk in shown" :key="sk.name" class="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2">
          <button type="button" class="min-w-0 flex-1 text-left" @click="openDetail(sk)">
            <span class="block truncate font-mono text-sm text-fg">{{ sk.display_name || sk.name }}</span>
            <span v-if="sk.description" class="mt-0.5 line-clamp-2 text-xs text-faint">{{ sk.description }}</span>
          </button>
          <div class="flex shrink-0 items-center gap-1.5">
            <UiButton size="sm" variant="ghost" @click="openDetail(sk)">View</UiButton>
            <UiBadge v-if="sk.enabled" tone="success">Installed</UiBadge>
            <UiButton v-else size="sm" :loading="busy === sk.name" @click="install(sk)">Install</UiButton>
          </div>
        </div>
      </div>
    </div>

    <UiSheet v-model:open="detailOpen" :title="detail?.display_name || detail?.name || 'Skill'" :description="detail?.description">
      <SkillDetail v-if="detail" :detail="detail" :source="repo.source" />
    </UiSheet>
  </UiCard>
</template>
