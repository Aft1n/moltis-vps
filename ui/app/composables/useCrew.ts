// Crew: the ONE shared view of who your agents are, what makes each different, and who answered where.
// Built on `useAgents()` (RPC) + `utils/crew.ts` (pure). Every surface — chat, side panel, sidebar, Crew page —
// reads this instead of calling `useAgents()` itself, so the roster loads once and stays consistent.
import { computed, ref, shallowRef } from 'vue'
import { createSharedComposable, errMsg } from '~/api/shared'
import { useAgents, type AgentPersona, type AgentPresetDetail } from '~/api/agents'
import { useSessions } from '~/api/sessions'
import {
  agentAt, capabilitiesOf, composeSoul, crewColor, crewTint, crewUsage, parseSoul, stampTimeline, summarizePreset, teamCharter,
  EMPTY_PRESET, type Capability, type CrewMeta, type CrewUsage, type PresetSummary, type TeamSpec, type TimelineEntry,
} from '~/utils/crew'

export interface CrewMember {
  id: string
  name: string
  emoji: string
  /** One line: what they are for. */
  role: string
  isDefault: boolean
  color: string
  tint: string
  /** Prompt text without the crew metadata block. */
  soul: string
  starters: string[]
  caps: Capability[]
  preset: PresetSummary
  /** Set on team personas (coalitions). */
  team: TeamSpec | null
  /** Tone preset id (from the soul metadata) when one is set. */
  tone: string
  /** Soul + preset have been fetched; until then only name/emoji/theme are real. */
  loaded: boolean
}

const TIMELINE_KEY = 'moltis:crew-timeline'

function loadTimelines(): Record<string, TimelineEntry[]> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(TIMELINE_KEY) || '{}')
    return raw && typeof raw === 'object' ? (raw as Record<string, TimelineEntry[]>) : {}
  } catch { return {} }
}

export const useCrew = createSharedComposable(() => {
  const api = useAgents()
  const sessions = useSessions()
  const toast = useToast()

  const profiles = shallowRef<Record<string, { soul: string; meta: CrewMeta; preset: PresetSummary }>>({})
  const timelines = ref<Record<string, TimelineEntry[]>>(import.meta.client ? loadTimelines() : {})

  async function loadProfile(a: AgentPersona) {
    const [ident, detail] = await Promise.all([
      api.identity(a.id).catch(() => null),
      api.preset(a.id).catch((): AgentPresetDetail | null => null),
    ])
    const { text, meta } = parseSoul(ident?.soul)
    profiles.value = { ...profiles.value, [a.id]: { soul: text, meta, preset: summarizePreset(detail) } }
  }

  // Fetch the profile of every persona we don't have yet (soul + preset: 2 RPCs each, in parallel).
  async function loadProfiles(force = false) {
    const todo = api.agents.value.filter((a) => force || !profiles.value[a.id])
    await Promise.all(todo.map(loadProfile))
  }
  watch(api.agents, () => { void loadProfiles() })

  const all = computed<CrewMember[]>(() => api.agents.value.map((a) => {
    const p = profiles.value[a.id]
    const preset = p?.preset ?? EMPTY_PRESET
    const team = p?.meta.team ?? null
    return {
      id: a.id,
      name: a.name || a.id,
      emoji: a.emoji ?? '',
      role: p?.meta.role || a.theme || a.description || '',
      isDefault: a.id === api.defaultId.value,
      color: crewColor(a.id),
      tint: crewTint(a.id),
      soul: p?.soul ?? '',
      starters: p?.meta.starters ?? [],
      caps: capabilitiesOf(preset, team),
      preset,
      team,
      tone: p?.meta.tone ?? '',
      loaded: !!p,
    }
  }))
  /** Individual personas (everyone who is not a team lead). */
  const members = computed(() => all.value.filter((m) => !m.team))
  const teams = computed(() => all.value.filter((m) => m.team))
  const byId = (id: string | null | undefined) => all.value.find((m) => m.id === id)
  const defaultId = computed(() => api.defaultId.value)

  // ── who answers a chat ──
  const sessionAgentId = (sessionKey: string) => {
    const s = sessions.sessions.value.find((x) => x.key === sessionKey)
    return s?.agentId || s?.agent_id || defaultId.value
  }
  const sessionAgent = (sessionKey: string) => byId(sessionAgentId(sessionKey))

  function persistTimelines() {
    try { localStorage.setItem(TIMELINE_KEY, JSON.stringify(timelines.value)) } catch { /* private mode */ }
  }
  /** Record that `agentId` answers `sessionKey` from now on (no-op if unchanged). Call on every send and switch. */
  function stamp(sessionKey: string, agentId: string) {
    const prev = timelines.value[sessionKey]
    const next = stampTimeline(prev, agentId)
    if (next === prev) return
    timelines.value = { ...timelines.value, [sessionKey]: next }
    persistTimelines()
  }
  /** The persona that wrote the assistant message created at `at`. */
  const attribute = (sessionKey: string, at: number) => agentAt(timelines.value[sessionKey], at, sessionAgentId(sessionKey))
  const usage = (sessionKey: string, messages: Parameters<typeof crewUsage>[0]): CrewUsage[] =>
    crewUsage(messages, timelines.value[sessionKey], sessionAgentId(sessionKey))

  /** Bind a chat to an agent (the "who answers" switch). Shows a toast on failure; returns whether it worked. */
  async function switchSession(sessionKey: string, agentId: string, opts: { quiet?: boolean } = {}): Promise<boolean> {
    try {
      await api.setSession(sessionKey, agentId)
      stamp(sessionKey, agentId)
      await sessions.refresh({ silent: true })
      if (!opts.quiet) toast.success('Switched', `${byId(agentId)?.name || agentId} answers from here`)
      return true
    } catch (e) {
      toast.error("Couldn't switch crew member", errMsg(e))
      return false
    }
  }

  // ── teams (coalitions) ──
  /** A member can be delegated to only if a preset with its id exists; create a minimal one from its role if not. */
  async function ensureDelegable(id: string) {
    const m = byId(id)
    if (!m) return
    const detail = await api.preset(id).catch(() => null)
    if (detail?.exists) return
    const suffix = [`You are ${m.name}.`, m.role, m.soul.split('\n').slice(0, 3).join(' ')].filter(Boolean).join(' ').slice(0, 600)
    await api.createPreset({ id, name: m.name, emoji: m.emoji || null, theme: m.role || null, system_prompt_suffix: suffix })
  }

  /** Create or update a team: a persona (id `team-<slug>`) whose soul is the generated charter + roster metadata. */
  async function saveTeam(input: { id?: string; name: string; emoji?: string; spec: TeamSpec; role?: string }): Promise<string> {
    const id = input.id || `team-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || Date.now()}`
    const people = input.spec.members.map((mid) => byId(mid)).filter((m): m is CrewMember => !!m)
    await Promise.all(people.map((m) => ensureDelegable(m.id)))
    const soul = composeSoul(
      teamCharter({ name: input.name, spec: input.spec, members: people.map((m) => ({ id: m.id, name: m.name, role: m.role })) }),
      { team: input.spec, role: input.role || input.spec.goal },
    )
    if (api.agents.value.some((a) => a.id === id)) await api.update({ id, name: input.name, emoji: input.emoji ?? null, theme: input.role ?? input.spec.goal ?? null })
    else await api.create({ id, name: input.name, emoji: input.emoji ?? null, theme: input.role ?? input.spec.goal ?? null })
    await api.saveSoul(id, soul)
    // The lead must be able to call spawn_agent: a delegate-only coordinator preset keeps it a coordinator.
    await api.savePresetToml(id, 'delegate_only = true\n')
    await loadProfiles(true)
    return id
  }

  /** Save prompt text + metadata for a persona in one write (keeps the metadata block intact). */
  async function saveProfile(id: string, text: string, meta: CrewMeta) {
    const existing = profiles.value[id]?.meta ?? {}
    await api.saveSoul(id, composeSoul(text, { ...existing, ...meta }))
    await loadProfile({ id } as AgentPersona)
  }

  return {
    ...api,
    all, members, teams, byId, defaultId, profiles,
    loadProfiles,
    sessionAgentId, sessionAgent, stamp, attribute, usage, switchSession,
    saveTeam, saveProfile, ensureDelegable,
  }
})
