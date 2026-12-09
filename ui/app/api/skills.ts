// Skills: REST list/search (/api/skills) + skills.* RPCs. Mirrors the native Skills page.
import { ref, shallowRef } from 'vue'
import { createSharedComposable } from '~/api/shared'
import { api } from '~/core/api'
import { useMoltis } from '~/composables/useMoltis'
import { errMsg } from './shared'

export interface SkillSummary {
  name: string
  description?: string
  category?: string
  source?: string
  enabled?: boolean
  protected?: boolean
  display_name?: string
  quarantined?: boolean
  trusted?: boolean
  drifted?: boolean
  eligible?: boolean
}

export interface SkillDetail extends SkillSummary {
  body?: string
  body_html?: string
  author?: string
  version?: string
  homepage?: string
  source_url?: string
  commit_sha?: string
  commit_url?: string
  commit_age_days?: number
  compatibility?: string
  allowed_tools?: string[]
  license?: string
  license_url?: string
  missing_bins?: string[]
  install_options?: { label?: string; kind?: string }[]
  requires?: { bins?: string[]; any_bins?: string[] }
  provenance?: { original_source?: string; original_commit_sha?: string; imported_from?: string }
  quarantine_reason?: string
}

export interface RepoSummary {
  source: string
  skill_count: number
  enabled_count: number
  trusted_count?: number
  commit_sha?: string
  quarantined?: boolean
  drifted?: boolean
  orphaned?: boolean
  repo_name?: string
  provenance?: { original_source?: string; original_commit_sha?: string; imported_from?: string }
  quarantine_reason?: string
}

export interface BundledCategory {
  name: string
  count: number
  enabled: boolean
}

export interface ClawHubResult {
  score: number
  slug: string
  displayName?: string
  summary?: string
  updatedAt?: number
  version?: string
  downloads?: number
  ownerHandle?: string
  ownerImage?: string
  installRef?: string
  stars?: number
}

export interface SecurityScan {
  status?: string
  hasWarnings?: boolean
  virustotalUrl?: string
  scanners?: {
    vt?: { verdict?: string; analysis?: string }
    llm?: { verdict?: string; analysis?: string }
  }
}

export interface ClawHubInfo {
  skill: {
    slug: string
    displayName?: string
    summary?: string
    stats?: { downloads?: number; installsAllTime?: number; stars?: number }
  }
  latestVersion?: { version: string; changelog?: string; license?: string }
  owner?: { handle?: string; displayName?: string; image?: string }
  moderation?: { isSuspicious?: boolean; verdict?: string } | null
}

export interface InstallProgress {
  id: string
  source: string
}

interface SkillsPayload {
  skills?: SkillSummary[]
  repos?: RepoSummary[]
}

/** Sources stored as local files: they can be deleted, not only disabled. */
export function isDiscoveredSource(source?: string): boolean {
  return source === 'personal' || source === 'project'
}

export function isRepoSource(source?: string): boolean {
  return !!source?.includes('/')
}

export function skillRepoHref(source: string): string | null {
  if (source.startsWith('clawhub:')) return `https://clawhub.ai/skills/${source.slice('clawhub:'.length)}`
  if (/^https?:\/\//.test(source)) return source
  if (isRepoSource(source)) return `https://github.com/${source}`
  return null
}

export function shortSha(sha?: string | null): string {
  return sha?.slice(0, 12) || ''
}

export const CATEGORY_META: Record<string, { icon: string; desc: string }> = {
  apple: { icon: 'lucide:apple', desc: 'Shortcuts, HomeKit and the Apple ecosystem' },
  audio: { icon: 'lucide:music', desc: 'Audio processing and music' },
  'autonomous-ai-agents': { icon: 'lucide:bot', desc: 'Multi-agent orchestration' },
  creative: { icon: 'lucide:palette', desc: 'Writing, art and content creation' },
  'data-science': { icon: 'lucide:chart-column', desc: 'Data analysis and visualisation' },
  devops: { icon: 'lucide:settings', desc: 'Infrastructure, CI/CD and deployment' },
  dogfood: { icon: 'lucide:dog', desc: 'Internal tooling and self-reference' },
  email: { icon: 'lucide:mail', desc: 'Email management and automation' },
  gaming: { icon: 'lucide:gamepad-2', desc: 'Game development and gaming tools' },
  github: { icon: 'lucide:github', desc: 'GitHub workflows and integrations' },
  media: { icon: 'lucide:image', desc: 'Image, video and media processing' },
  messaging: { icon: 'lucide:message-circle', desc: 'Chat platforms and messaging' },
  mlops: { icon: 'lucide:brain', desc: 'ML training, fine-tuning and deployment' },
  'note-taking': { icon: 'lucide:notebook-pen', desc: 'Notes and knowledge management' },
  productivity: { icon: 'lucide:zap', desc: 'Task management and workflows' },
  research: { icon: 'lucide:microscope', desc: 'Academic papers and web research' },
  'smart-home': { icon: 'lucide:house', desc: 'Home automation and IoT' },
  'social-media': { icon: 'lucide:smartphone', desc: 'Social platform integrations' },
  'software-development': { icon: 'lucide:code-2', desc: 'Coding, testing and dev tools' },
}

export function categoryLabel(name: string): string {
  return name.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

export const FEATURED_REPOS = [
  { repo: 'anthropics/skills', desc: 'Official Anthropic agent skills' },
  { repo: 'vercel-labs/agent-skills', desc: 'Vercel agent skills collection' },
  { repo: 'vercel-labs/skills', desc: 'Vercel skills toolkit' },
  { repo: 'garrytan/gbrain', desc: 'Knowledge graph with hybrid search for agent memory', hasRecipe: true },
]

export const useSkills = createSharedComposable(() => {
  const { rpc, on, onReady } = useMoltis()

  const skills = shallowRef<SkillSummary[]>([])
  const repos = shallowRef<RepoSummary[]>([])
  const categories = shallowRef<BundledCategory[]>([])
  const bundledTotal = ref(0)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const installs = shallowRef<InstallProgress[]>([])

  async function refresh() {
    loading.value = true
    try {
      const data = await api<SkillsPayload>('/api/skills')
      skills.value = data.skills ?? []
      repos.value = data.repos ?? []
      error.value = null
    } catch (e) {
      error.value = errMsg(e, 'Could not load skills')
    } finally {
      loading.value = false
    }
  }

  async function refreshCategories() {
    try {
      const res = await rpc<{ categories?: BundledCategory[]; total_skills?: number }>('skills.bundled.categories', {})
      categories.value = res?.categories ?? []
      bundledTotal.value = res?.total_skills ?? 0
    } catch {
      categories.value = []
    }
  }

  async function search(source: string, query: string): Promise<SkillSummary[]> {
    const data = await api<{ skills?: SkillSummary[] }>(
      `/api/skills/search?source=${encodeURIComponent(source)}&q=${encodeURIComponent(query)}`,
    )
    return data.skills ?? []
  }

  async function detail(source: string, skill: string): Promise<SkillDetail> {
    return rpc<SkillDetail>('skills.skill.detail', { source, skill })
  }

  async function setEnabled(source: string, skill: string, enabled: boolean, reload = true) {
    await rpc(enabled ? 'skills.skill.enable' : 'skills.skill.disable', { source, skill })
    if (reload) await refresh()
  }

  function trackInstall(source: string, id: string) {
    if (!installs.value.some((p) => p.id === id)) installs.value = [...installs.value, { id, source }]
  }
  function stopInstall(id: string) {
    installs.value = installs.value.filter((p) => p.id !== id)
  }

  async function installRepo(source: string) {
    const opId = `skills-install-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    trackInstall(source, opId)
    try {
      const res = await rpc<{ installed?: { name?: string }[] }>('skills.install', { source, op_id: opId }, 300_000)
      await refresh()
      return res?.installed ?? []
    } finally {
      stopInstall(opId)
    }
  }

  async function removeRepo(source: string) {
    await rpc('skills.repos.remove', { source })
    await refresh()
  }

  async function exportRepo(source: string, path?: string) {
    await rpc('skills.repos.export', { source, ...(path ? { path } : {}) })
  }

  async function unquarantine(source: string) {
    await rpc('skills.repos.unquarantine', { source })
    await refresh()
  }

  async function emergencyDisable() {
    const res = await rpc<{ skills_disabled?: number }>('skills.emergency_disable', {})
    await refresh()
    return res?.skills_disabled ?? 0
  }

  async function toggleCategory(category: string, enabled: boolean) {
    await rpc('skills.bundled.toggle_category', { category, enabled })
    categories.value = categories.value.map((c) => (c.name === category ? { ...c, enabled } : c))
    await refresh()
  }

  async function clawhubSearch(query: string): Promise<ClawHubResult[]> {
    const res = await rpc<{ results?: ClawHubResult[] }>('skills.clawhub.search', { query }, 20_000)
    return res?.results ?? []
  }

  async function clawhubInfo(reference: string): Promise<ClawHubInfo> {
    return rpc<ClawHubInfo>('skills.clawhub.info', { reference })
  }

  async function clawhubScan(reference: string): Promise<SecurityScan | null> {
    try {
      const res = await rpc<{ security?: SecurityScan }>('skills.clawhub.scan', { reference })
      return res?.security ?? null
    } catch {
      return null
    }
  }

  async function clawhubInstall(reference: string) {
    const res = await rpc<{ installed?: { name?: string }[] }>('skills.clawhub.install', { reference })
    await refresh()
    return res?.installed ?? []
  }

  async function recipe(source: string) {
    return rpc<{ found?: boolean; recipe?: { title?: string; instructions?: string } }>('skills.recipe', { source })
  }

  on('skills.install.progress', (p: { op_id?: string; phase?: string; source?: string }) => {
    if (!p?.op_id) return
    if (p.phase === 'start') trackInstall(p.source || 'repository', p.op_id)
    else if (p.phase === 'done' || p.phase === 'error') stopInstall(p.op_id)
  })

  onReady(() => {
    refresh()
    refreshCategories()
  })

  return {
    skills, repos, categories, bundledTotal, loading, error, installs,
    refresh, refreshCategories, search, detail, setEnabled,
    installRepo, removeRepo, exportRepo, unquarantine, emergencyDisable, toggleCategory,
    clawhubSearch, clawhubInfo, clawhubScan, clawhubInstall, recipe,
  }
})
/** Backwards-compatible alias used by pages/components. */
export type SkillDetailData = SkillDetail
