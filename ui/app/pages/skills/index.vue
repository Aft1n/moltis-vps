<script setup lang="ts">
import { CATEGORY_META, FEATURED_REPOS, categoryLabel, isDiscoveredSource, skillRepoHref } from '~/api/skills'
import { useSkills, type SkillDetailData, type SkillSummary } from '~/api/skills'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const {
  skills, repos, categories, bundledTotal, loading, error, installs,
  refresh, detail, setEnabled,
  installRepo, emergencyDisable, toggleCategory, recipe,
} = useSkills()

const tab = ref('skills')
const query = ref('')
const activeCategory = ref<string | null>(null)

const tabs = computed(() => [
  { value: 'skills', label: 'Skills', icon: 'lucide:sparkles', count: skills.value.length },
  { value: 'categories', label: 'Categories', icon: 'lucide:layers', count: categories.value.length || undefined },
  { value: 'clawhub', label: 'ClawHub', icon: 'lucide:compass' },
  { value: 'repositories', label: 'Repositories', icon: 'lucide:git-branch', count: repos.value.length },
])

const skillCategories = computed(() => Array.from(new Set(skills.value.map((s) => s.category || 'other'))).sort())
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return skills.value.filter((s) => {
    if (activeCategory.value && (s.category || 'other') !== activeCategory.value) return false
    if (!q) return true
    return s.name.toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q)
  })
})

const repoOfSkill = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {}
  for (const s of skills.value) if (s.source) map[s.name] = s.source
  return map
})

const detailSk = shallowRef<SkillDetailData | null>(null)
const detailSource = ref('')
const detailOpen = computed({ get: () => !!detailSk.value, set: (v) => { if (!v) detailSk.value = null } })
const detailBusy = ref(false)
const opening = ref<string | null>(null)

async function openDetail(sk: SkillSummary, source?: string) {
  opening.value = sk.name
  detailSource.value = source || repoOfSkill.value[sk.name] || sk.source || ''
  try { detailSk.value = await detail(detailSource.value, sk.name) }
  catch (e) { toast.error("Couldn't load skill", errMsg(e)) }
  finally { opening.value = null }
}

const detailIsDiscovered = computed(() => isDiscoveredSource(detailSk.value?.source || detailSource.value))
const detailProtected = computed(() => detailIsDiscovered.value && !!detailSk.value?.protected)

async function toggleDetail() {
  const d = detailSk.value
  if (!d || detailBusy.value || detailProtected.value) return
  if (detailIsDiscovered.value && d.enabled) {
    if (!await confirm({ title: `Delete "${d.name}"?`, text: 'The file is removed from disk.', confirmLabel: 'Delete', danger: true })) return
  }
  detailBusy.value = true
  try {
    await setEnabled(detailSource.value, d.name, !d.enabled)
    toast.success(d.enabled ? (detailIsDiscovered.value ? 'Deleted' : 'Disabled') : 'Enabled', d.name)
    detailSk.value = null
  } catch (e) { toast.error("Couldn't update skill", errMsg(e)) }
  finally { detailBusy.value = false }
}

async function disableCard(sk: SkillSummary) {
  const disc = isDiscoveredSource(sk.source)
  if (disc && sk.protected) { toast.info('This skill is protected') ; return }
  if (disc) {
    if (!await confirm({ title: `Delete "${sk.name}"?`, text: 'The skill file will be removed.', confirmLabel: 'Delete', danger: true })) return
  }
  try {
    await setEnabled(repoOfSkill.value[sk.name] || sk.source || '', sk.name, false)
    toast.success(disc ? 'Deleted' : 'Disabled', sk.name)
  } catch (e) { toast.error("Couldn't disable skill", errMsg(e)) }
}

async function enableCard(sk: SkillSummary) {
  try {
    await setEnabled(repoOfSkill.value[sk.name] || sk.source || '', sk.name, true)
    toast.success('Enabled', sk.name)
  } catch (e) { toast.error("Couldn't enable skill", errMsg(e)) }
}

const menuFor = (sk: SkillSummary) => {
  const disc = isDiscoveredSource(sk.source)
  const items: { label: string; icon?: string; danger?: boolean; onSelect: () => void }[] = [
    { label: 'View details', icon: 'lucide:eye', onSelect: () => openDetail(sk) },
  ]
  if (sk.enabled && sk.source !== 'bundled') {
    items.push(disc
      ? { label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => disableCard(sk) }
      : { label: 'Disable', icon: 'lucide:pause', onSelect: () => disableCard(sk) })
  } else if (!sk.enabled) {
    items.push({ label: 'Enable', icon: 'lucide:play', onSelect: () => enableCard(sk) })
  }
  return items
}

async function emergency() {
  if (!await confirm({ title: 'Disable all third-party skills?', text: 'Bundled and protected skills stay on. You can re-enable each skill later.', confirmLabel: 'Disable all', danger: true })) return
  try {
    const n = await emergencyDisable()
    toast.success(`Disabled ${n} skill${n === 1 ? '' : 's'}`)
  } catch (e) { toast.error("Couldn't disable skills", errMsg(e)) }
}

// ── repositories ──
const installSource = ref('')
const installing = ref(false)
const installedSources = computed(() => new Set(repos.value.map((r) => r.source)))

async function installRepoSource(source: string) {
  if (!source.trim() || installing.value) return
  installing.value = true
  try {
    const n = await installRepo(source.trim())
    toast.success(`Installed ${source}`, `${n.length} skill${n.length === 1 ? '' : 's'} added — review and enable each one.`)
    installSource.value = ''
  } catch (e) { toast.error("Couldn't install", errMsg(e)) }
  finally { installing.value = false }
}

async function installFeatured(f: typeof FEATURED_REPOS[number]) {
  if (installing.value || installedSources.value.has(f.repo)) return
  await installRepoSource(f.repo)
  if ('hasRecipe' in f && f.hasRecipe) {
    const res = await recipe(f.repo).catch(() => null)
    if (res?.found && res.recipe?.instructions) {
      toast.info(res.recipe.title || 'Setup available', `Ask the assistant to run the ${f.repo.split('/').pop()} setup recipe.`)
    }
  }
}

async function toggleCat(name: string, enabled: boolean) {
  try { await toggleCategory(name, enabled); toast.success(enabled ? 'Category enabled' : 'Category hidden') }
  catch (e) { toast.error("Couldn't update category", errMsg(e)) }
}

const enabledCats = computed(() => categories.value.filter((c) => c.enabled).length)
</script>

<template>
  <UiPage title="Skills" subtitle="Things your assistant knows how to do" icon="lucide:sparkles" wide>
    <template #actions>
      <UiIconButton icon="lucide:refresh-cw" label="Refresh" :loading="loading" @click="refresh()" />
      <UiMenu :items="[{ label: 'Emergency disable', icon: 'lucide:shield-off', danger: true, onSelect: emergency }]">
        <template #trigger><UiIconButton icon="lucide:ellipsis" label="More actions" /></template>
      </UiMenu>
    </template>
    <template #tabs><UiTabs v-model="tab" :tabs="tabs" /></template>

    <div v-if="error" class="rounded-xl border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger">{{ error }}</div>

    <div v-if="installs.length" class="flex flex-col gap-2">
      <div v-for="p in installs" :key="p.id" class="rounded-xl border border-line bg-surface p-3">
        <p class="text-[13px] text-muted"><span class="font-medium text-fg">Installing {{ p.source }}</span> — this can take a while.</p>
        <UiProgress indeterminate class="mt-2" />
      </div>
    </div>

    <!-- Skills -->
    <template v-if="tab === 'skills'">
      <div v-if="loading && !skills.length" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <UiSkeleton v-for="i in 6" :key="i" class="h-28" />
      </div>
      <UiEmpty v-else-if="!skills.length" icon="lucide:sparkles" title="No skills yet" text="Install a repository of SKILL.md skills, or browse ClawHub for something your assistant should learn.">
        <template #action>
          <UiButton variant="solid" icon="lucide:compass" @click="tab = 'clawhub'">Browse ClawHub</UiButton>
          <UiButton icon="lucide:git-branch" @click="tab = 'repositories'">Install from repository</UiButton>
        </template>
      </UiEmpty>
      <template v-else>
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
          <UiInput v-model="query" icon="lucide:search" placeholder="Search skills…" clearable class="sm:max-w-xs" />
          <div v-if="skillCategories.length > 1" class="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
            <button type="button" :class="['rounded-pill px-3 py-1.5 text-[13px] whitespace-nowrap transition-colors', !activeCategory ? 'bg-accent text-accent-fg' : 'bg-surface-2 text-muted hover:text-fg']" @click="activeCategory = null">All ({{ skills.length }})</button>
            <button v-for="c in skillCategories" :key="c" type="button" :class="['rounded-pill px-3 py-1.5 text-[13px] whitespace-nowrap transition-colors', activeCategory === c ? 'bg-accent text-accent-fg' : 'bg-surface-2 text-muted hover:text-fg']" @click="activeCategory = activeCategory === c ? null : c">{{ categoryLabel(c) }}</button>
          </div>
        </div>

        <UiEmpty v-if="!filtered.length" compact icon="lucide:search-x" title="No matching skills" text="Try a different search or category." />
        <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <UiCard v-for="sk in filtered" :key="sk.name" interactive @click="openDetail(sk)">
            <div class="flex items-start gap-3">
              <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <Icon :name="(sk.category && CATEGORY_META[sk.category]?.icon) || 'lucide:sparkles'" class="size-5" aria-hidden="true" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="truncate font-mono text-sm font-medium text-fg">{{ sk.display_name || sk.name }}</span>
                  <UiBadge v-if="sk.enabled" tone="success" dot>On</UiBadge>
                  <UiBadge v-if="sk.quarantined" tone="warning" icon="lucide:shield-alert">Quarantined</UiBadge>
                </div>
                <p v-if="sk.description" class="mt-1 line-clamp-2 text-[13px] leading-snug text-muted">{{ sk.description }}</p>
                <div class="mt-2 flex flex-wrap items-center gap-1.5">
                  <UiBadge v-if="sk.category" tone="accent">{{ sk.category }}</UiBadge>
                  <UiBadge tone="neutral">{{ sk.source || 'unknown' }}</UiBadge>
                  <span v-if="opening === sk.name" class="text-xs text-faint">Loading…</span>
                </div>
              </div>
              <span @click.stop>
                <UiMenu :items="menuFor(sk)" />
              </span>
            </div>
          </UiCard>
        </div>
      </template>
    </template>

    <!-- Bundled categories -->
    <template v-else-if="tab === 'categories'">
      <UiEmpty v-if="!categories.length" icon="lucide:layers" title="No categories" text="Bundled skill categories appear when the gateway ships them." />
      <template v-else>
        <div class="flex flex-wrap items-center gap-2">
          <UiBadge tone="accent">{{ enabledCats }}/{{ categories.length }} enabled</UiBadge>
          <span class="text-[13px] text-faint">{{ bundledTotal }} bundled skills total</span>
        </div>
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <button
            v-for="c in categories"
            :key="c.name"
            type="button"
            :aria-pressed="c.enabled"
            :class="['press flex min-h-16 items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-colors', c.enabled ? 'border-accent/40 bg-accent-soft' : 'border-line bg-surface opacity-70 hover:opacity-100']"
            @click="toggleCat(c.name, !c.enabled)"
          >
            <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-accent">
              <Icon :name="CATEGORY_META[c.name]?.icon || 'lucide:package'" class="size-5" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-1.5">
                <span class="text-sm font-medium text-fg">{{ categoryLabel(c.name) }}</span>
                <span class="text-xs text-faint">{{ c.count }}</span>
              </span>
              <span class="mt-0.5 line-clamp-1 text-xs text-muted">{{ CATEGORY_META[c.name]?.desc || 'Bundled skills' }}</span>
            </span>
            <Icon :name="c.enabled ? 'lucide:circle-check' : 'lucide:circle'" class="size-5 shrink-0" :class="c.enabled ? 'text-accent' : 'text-faint'" aria-hidden="true" />
          </button>
        </div>
      </template>
    </template>

    <!-- ClawHub -->
    <ClawHubPanel v-else-if="tab === 'clawhub'" />

    <!-- Repositories -->
    <template v-else>
      <UiCard class="flex flex-col gap-3">
        <div>
          <h2 class="text-[15px] font-semibold text-fg">Install a skills repository</h2>
          <p class="mt-0.5 text-[13px] text-muted">An <span class="font-mono">owner/repo</span> pair or a full URL. Skills arrive disabled — enable the ones you want.</p>
        </div>
        <form class="flex flex-col gap-2 sm:flex-row" @submit.prevent="installRepoSource(installSource)">
          <UiInput v-model="installSource" icon="lucide:git-branch" placeholder="owner/repo or full URL (e.g. anthropics/skills)" class="flex-1" />
          <UiButton type="submit" variant="solid" icon="lucide:download" :loading="installing" :disabled="!installSource.trim()">Install</UiButton>
        </form>
      </UiCard>

      <UiSection title="Featured" description="Collections worth starting with">
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <UiCard v-for="f in FEATURED_REPOS" :key="f.repo" class="flex items-center gap-3">
            <span class="grid size-7 shrink-0 place-items-center rounded-md bg-surface-2 text-muted"><Icon name="lucide:github" class="size-4" aria-hidden="true" /></span>
            <div class="min-w-0 flex-1">
              <a :href="skillRepoHref(f.repo) || '#'" target="_blank" rel="noopener noreferrer" class="block truncate font-mono text-[13px] font-medium text-fg hover:text-accent">{{ f.repo }}</a>
              <p class="truncate text-xs text-muted">{{ f.desc }}</p>
            </div>
            <UiButton v-if="installedSources.has(f.repo)" size="sm" disabled>Installed</UiButton>
            <UiButton v-else size="sm" :loading="installing" @click="installFeatured(f)">Install</UiButton>
          </UiCard>
        </div>
      </UiSection>

      <UiSection title="Installed repositories" :description="repos.length ? `${repos.length} repositories` : undefined">
        <template #actions><UiIconButton icon="lucide:refresh-cw" label="Refresh repositories" size="sm" @click="refresh()" /></template>
        <UiEmpty v-if="!repos.length" compact icon="lucide:git-branch" title="No repositories yet" text="Install one above to add a batch of skills." />
        <div v-else class="flex flex-col gap-2">
          <RepoCard v-for="r in repos" :key="r.source" :repo="r" />
        </div>
      </UiSection>
    </template>

    <UiSheet v-model:open="detailOpen" :title="detailSk?.display_name || detailSk?.name || 'Skill'" :description="detailSk?.description" :width="'32rem'">
      <div v-if="detailSk" class="flex flex-col gap-4">
        <SkillDetail :detail="detailSk" :source="detailSource" />
        <UiButton icon="lucide:external-link" :to="`/skills/${encodeURIComponent(detailSk.name)}?source=${encodeURIComponent(detailSource)}`">Open full page</UiButton>
      </div>
      <template #footer>
        <UiButton variant="ghost" @click="detailSk = null">Close</UiButton>
        <UiButton
          :variant="detailProtected ? 'soft' : detailIsDiscovered && detailSk?.enabled ? 'danger' : detailSk?.enabled ? 'soft' : 'solid'"
          :loading="detailBusy"
          :disabled="detailProtected"
          @click="toggleDetail"
        >
          {{ detailProtected ? 'Protected' : detailIsDiscovered && detailSk?.enabled ? 'Delete' : detailSk?.enabled ? 'Disable' : 'Enable' }}
        </UiButton>
      </template>
    </UiSheet>
  </UiPage>
</template>
