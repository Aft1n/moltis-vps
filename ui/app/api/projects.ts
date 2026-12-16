// Projects: codebase bindings for chats (context files, worktrees, setup/teardown commands).
// RPC names/params mirror the native ProjectsPage and Moltis `crates/gateway/src/project.rs`.
import { ref, shallowRef } from 'vue'
import { api } from '~/core/api'
import { useMoltis } from '~/composables/useMoltis'
import { asArray, errMsg } from './shared'

export interface Project {
  id: string
  label: string
  directory: string | null
  system_prompt?: string | null
  auto_worktree?: boolean
  setup_command?: string | null
  teardown_command?: string | null
  branch_prefix?: string | null
  sandbox_image?: string | null
  detected?: boolean
  code_index_enabled?: boolean
  created_at?: number
  updated_at?: number
}

export interface ContextWarning { code: string; severity?: string; message: string }
export interface ProjectContextFile {
  path: string
  content: string
  kind: string
  warnings?: ContextWarning[]
}
export interface ProjectContext { project?: Project | null; context_files: ProjectContextFile[] }

export type ProjectInput = Partial<Project> & { id: string; label: string; directory?: string | null }

export function useProjects() {
  const { rpc, on, onReady } = useMoltis()

  const projects = shallowRef<Project[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function refresh() {
    loading.value = true
    try {
      const list = await rpc<unknown>('projects.list', {})
      projects.value = asArray<Project>(list)
      error.value = null
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }

  /**
   * Create or update a project. `projects.upsert` deserializes the full Project, so fill
   * the required timestamps/defaults here instead of asking every caller for them.
   */
  async function save(input: ProjectInput) {
    const prev = projects.value.find((p) => p.id === input.id)
    const now = Date.now()
    const pick = <K extends keyof Project>(key: K, fallback: Project[K]): Project[K] =>
      input[key] !== undefined ? (input[key] as Project[K]) : fallback
    const full: Project = {
      id: input.id,
      label: input.label,
      directory: input.directory ?? prev?.directory ?? '',
      system_prompt: pick('system_prompt', prev?.system_prompt ?? null),
      auto_worktree: pick('auto_worktree', prev?.auto_worktree ?? false),
      setup_command: pick('setup_command', prev?.setup_command ?? null),
      teardown_command: pick('teardown_command', prev?.teardown_command ?? null),
      branch_prefix: pick('branch_prefix', prev?.branch_prefix ?? null),
      sandbox_image: pick('sandbox_image', prev?.sandbox_image ?? null),
      detected: pick('detected', prev?.detected ?? false),
      code_index_enabled: pick('code_index_enabled', prev?.code_index_enabled ?? true),
      created_at: prev?.created_at ?? now,
      updated_at: now,
    }
    await rpc('projects.upsert', { ...full })
    await refresh()
  }

  async function remove(id: string) {
    await rpc('projects.delete', { id })
    await refresh()
  }

  /** Scan directories (empty = the well-known home folders) and add every git repo found. */
  async function detect(directories: string[] = []): Promise<Project[]> {
    const res = await rpc<unknown>('projects.detect', { directories })
    const found = asArray<Project>(res)
    await refresh()
    return found
  }

  /** Remove every project entry (never touches files on disk). */
  async function clearAll(): Promise<number> {
    const ids = projects.value.map((p) => p.id)
    try {
      for (const id of ids) await rpc('projects.delete', { id })
      return ids.length
    } finally {
      await refresh()
    }
  }

  async function completePath(partial: string): Promise<string[]> {
    const res = await rpc<unknown>('projects.complete_path', { partial })
    return asArray<string>(res)
  }

  async function context(id: string): Promise<ProjectContext> {
    const res = await rpc<unknown>('projects.context', { id })
    const payload = (res ?? {}) as ProjectContext
    return { project: payload.project ?? null, context_files: asArray<ProjectContextFile>(payload, 'context_files') }
  }

  /** Sandbox image tags already cached on the server (used as a hint in the edit form). */
  async function cachedImages(): Promise<string[]> {
    try {
      const res = await api<{ images?: Array<{ tag?: string }> }>('/api/images/cached')
      return (res?.images ?? []).map((i) => i.tag).filter((t): t is string => !!t)
    } catch { return [] }
  }

  onReady(() => { void refresh() })
  // v2 broadcasts project changes; unknown events are ignored by the gateway client.
  on('projects.changed', () => { void refresh() })

  return { projects, loading, error, refresh, save, remove, detect, clearAll, completePath, context, cachedImages }
}
