// Crew: agent personas (identities with their own soul, model and tool policy) + sub-agent presets + modes.
// RPC names/params mirror the native AgentsPage and Moltis `crates/gateway/src/methods/services/agents.rs`.
import { ref, shallowRef } from 'vue'
import { useMoltis } from '~/composables/useMoltis'
import { asArray, errMsg } from './shared'

export interface WorkspacePromptFile {
  name?: string
  source?: string
  truncated?: boolean
  original_chars?: number
  limit_chars?: number
  truncated_chars?: number
}

export interface AgentPersona {
  id: string
  name: string
  emoji?: string | null
  theme?: string | null
  description?: string | null
  is_default?: boolean
  created_at?: number
  updated_at?: number
  workspace_prompt_files?: WorkspacePromptFile[]
}

/** `agents.identity.get` payload (identity cards; soul is the editable personality prompt). */
export interface AgentIdentity {
  name?: string | null
  emoji?: string | null
  theme?: string | null
  user_name?: string | null
  user_timezone?: string | null
  soul?: string | null
}

export interface AgentInput {
  id: string
  name: string
  emoji?: string | null
  theme?: string | null
}

export type PresetProvenance = 'built_in' | 'user_override' | 'custom' | string

export interface AgentPreset {
  id: string
  name: string
  emoji?: string | null
  theme?: string | null
  model?: string | null
  fallback_models?: string[]
  system_prompt_suffix?: string | null
  tools_allow?: string[]
  tools_deny?: string[]
  delegate_only?: boolean
  toml?: string
  provenance?: PresetProvenance
  deletable?: boolean
  toml_backed?: boolean
}

export interface PresetMcp { mode?: 'all' | 'allow' | 'deny' | string; servers?: string[] }
export interface PresetFields {
  model?: string | null
  mcp?: PresetMcp | null
  sandbox?: { mode?: string | null } | null
  skills?: { allow?: string[] | null; deny?: string[] | null } | null
}

export interface AgentPresetDetail {
  id: string
  toml: string
  exists?: boolean
  provenance?: PresetProvenance
  fields?: PresetFields | null
}

/** Structured preset write accepted by `agents.preset.create|update`. */
export interface PresetInput {
  id: string
  /** Raw TOML body (Advanced); when set the server parsed it instead of the structured fields. */
  toml?: string
  name?: string
  emoji?: string | null
  theme?: string | null
  model?: string | null
  system_prompt_suffix?: string | null
  tools_allow?: string[]
  tools_deny?: string[]
  delegate_only?: boolean
  mcp_mode?: 'all' | 'allow' | 'deny'
  mcp_servers?: string[]
  sandbox_mode?: string | null
  skills_allow?: string[]
  skills_deny?: string[]
}

export interface ModePreset { id: string; name: string; description: string; prompt: string }

/** Split a comma-separated field into trimmed, non-empty values. */
export function csvList(value: string): string[] {
  return value.split(',').map((s) => s.trim()).filter(Boolean)
}

interface AgentsListPayload { agents?: AgentPersona[]; default_id?: string }

function parseAgents(payload: unknown): { agents: AgentPersona[]; defaultId: string } {
  if (Array.isArray(payload)) {
    const agents = payload as AgentPersona[]
    return { agents, defaultId: agents.find((a) => a.is_default)?.id ?? 'main' }
  }
  const p = (payload ?? {}) as AgentsListPayload
  return { agents: asArray<AgentPersona>(p.agents), defaultId: p.default_id || 'main' }
}

function asPresetDetail(payload: unknown): AgentPresetDetail {
  const p = (payload ?? {}) as AgentPresetDetail
  return {
    id: p.id ?? '',
    toml: typeof p.toml === 'string' ? p.toml : '',
    exists: p.exists,
    provenance: p.provenance,
    fields: p.fields ?? null,
  }
}

export function useAgents() {
  const { rpc, onReady } = useMoltis()

  const agents = shallowRef<AgentPersona[]>([])
  const presets = shallowRef<AgentPreset[]>([])
  const modes = shallowRef<ModePreset[]>([])
  const defaultId = ref('main')
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function refresh() {
    loading.value = true
    try {
      const [list, presetRes, modeRes] = await Promise.all([
        rpc<unknown>('agents.list', {}),
        rpc<unknown>('agents.presets_list', {}).catch(() => null),
        rpc<unknown>('modes.list', {}).catch(() => null),
      ])
      const parsed = parseAgents(list)
      agents.value = parsed.agents
      defaultId.value = parsed.defaultId
      if (presetRes) presets.value = asArray<AgentPreset>(presetRes, 'presets')
      if (modeRes) {
        modes.value = asArray<ModePreset>(modeRes, 'modes').map((m) => ({
          id: m.id,
          name: m.name || m.id,
          description: m.description || '',
          prompt: m.prompt || '',
        }))
      }
      error.value = null
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }

  // Personas -----------------------------------------------------------------

  async function create(input: AgentInput) {
    await rpc('agents.create', { ...input })
    await refresh()
  }

  async function update(input: AgentInput) {
    await rpc('agents.update', { id: input.id, name: input.name, emoji: input.emoji ?? null, theme: input.theme ?? null })
    await refresh()
  }

  async function remove(id: string) {
    await rpc('agents.delete', { id })
    await refresh()
  }

  async function setDefault(id: string) {
    await rpc('agents.set_default', { id })
    await refresh()
  }

  async function identity(id: string): Promise<AgentIdentity> {
    return (await rpc<AgentIdentity>('agents.identity.get', { agent_id: id })) ?? {}
  }

  async function saveSoul(id: string, soul: string) {
    await rpc('agents.identity.update_soul', { agent_id: id, soul: soul.trim() || null })
  }

  /** Bind a session to an agent (this is the "who answers in this chat" switch). */
  async function setSession(sessionKey: string, agentId: string) {
    await rpc('agents.set_session', { session_key: sessionKey, agent_id: agentId })
  }

  async function duplicate(agent: AgentPersona): Promise<string> {
    const [ident, detail] = await Promise.all([
      identity(agent.id).catch(() => ({} as AgentIdentity)),
      preset(agent.id).catch(() => null),
    ])
    const copyId = nextCopyId(agent.id, agents.value)
    await rpc('agents.create', {
      id: copyId,
      name: `${agent.name} (copy)`,
      emoji: agent.emoji ?? null,
      theme: agent.theme ?? null,
    })
    const soul = (ident.soul ?? '').trim()
    if (soul) await rpc('agents.identity.update_soul', { agent_id: copyId, soul })
    if (detail?.toml.trim()) await rpc('agents.preset.save', { id: copyId, toml: detail.toml })
    await refresh()
    return copyId
  }

  // Sub-agent presets --------------------------------------------------------

  async function preset(id: string): Promise<AgentPresetDetail> {
    return asPresetDetail(await rpc<unknown>('agents.preset.get', { id }))
  }

  async function createPreset(input: PresetInput) {
    await rpc('agents.preset.create', { ...input })
    await refresh()
  }

  async function updatePreset(input: PresetInput) {
    await rpc('agents.preset.update', { ...input })
    await refresh()
  }

  async function savePresetToml(id: string, toml: string) {
    await rpc('agents.preset.save', { id, toml })
    await refresh()
  }

  async function removePreset(id: string) {
    await rpc('agents.preset.delete', { id })
    await refresh()
  }

  /** Remove a user override; the built-in preset comes back. */
  async function revertPreset(id: string) {
    await rpc('agents.preset.save', { id, toml: '' })
    await refresh()
  }

  /** Turn a sub-agent preset into a chat agent (native "Add to Chat"). */
  async function createFromPreset(p: AgentPreset) {
    await rpc('agents.create', {
      id: p.id,
      name: p.name || p.id,
      emoji: p.emoji ?? null,
      theme: p.theme ?? null,
    })
    const suffix = (p.system_prompt_suffix ?? '').trim()
    if (suffix) await rpc('agents.identity.update_soul', { agent_id: p.id, soul: suffix })
    await refresh()
  }

  onReady(() => { void refresh() })

  return {
    agents, presets, modes, defaultId, loading, error, refresh,
    create, update, remove, setDefault, identity, saveSoul, setSession, duplicate,
    preset, createPreset, updatePreset, savePresetToml, removePreset, revertPreset, createFromPreset,
  }
}

function nextCopyId(id: string, agents: AgentPersona[]): string {
  const base = `${id}-copy`
  if (!agents.some((a) => a.id === base)) return base
  let n = 2
  while (agents.some((a) => a.id === `${base}-${n}`)) n++
  return `${base}-${n}`
}
