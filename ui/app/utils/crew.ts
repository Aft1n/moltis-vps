// Crew model: pure helpers shared by the chat, side panel, sidebar and Crew page.
// No Vue, no RPC — `composables/useCrew.ts` owns state and calls these.
//
// Per-agent metadata Moltis has no field for (starter prompts, role line, team roster) rides inside the
// persona's soul as ONE trailing HTML comment, `<!--crew:{json}-->`. The server returns the soul verbatim
// via `agents.identity.get`, so it syncs across devices and survives reinstalls; the model sees a harmless comment.

export type TeamMode = 'delegate' | 'roundtable' | 'relay'

export interface TeamSpec {
  /** Persona ids that take part. The team's own persona is the lead and speaks to the user. */
  members: string[]
  mode: TeamMode
  /** One sentence: what this team is for. */
  goal?: string
}

export interface CrewMeta {
  /** Up to 4 prompt starters shown on this agent's empty chat. */
  starters?: string[]
  /** Short role line ("Researcher · cites sources"); falls back to the persona theme. */
  role?: string
  /** Present only on team personas (coalitions). */
  team?: TeamSpec
  /** Tone preset id merged into the soul prompt on save. */
  tone?: string
}

// ── tone presets: one-line voice overlays merged into the soul like local modes ──
export interface TonePreset {
  id: 'warm' | 'direct' | 'playful' | 'concise' | 'coach'
  name: string
  icon: string
  /** One-line preview shown under the chips. */
  line: string
  /** Appended to the soul prompt when the tone is saved. */
  prompt: string
}

export const TONE_PRESETS: TonePreset[] = [
  { id: 'warm', name: 'Warm', icon: 'lucide:heart', line: 'Kind, encouraging and personal.', prompt: 'Tone: warm — be kind, encouraging and personal; acknowledge the person before the task.' },
  { id: 'direct', name: 'Direct', icon: 'lucide:target', line: 'Answer first, no filler, candid.', prompt: 'Tone: direct — answer first with no filler; be candid and concise.' },
  { id: 'playful', name: 'Playful', icon: 'lucide:sparkles', line: 'Light and witty, still useful.', prompt: 'Tone: playful — keep it light with a little wit while staying useful.' },
  { id: 'concise', name: 'Concise', icon: 'lucide:minimize-2', line: 'The fewest words that fully answer.', prompt: 'Tone: concise — short sentences, no repetition; use the fewest words that fully answer.' },
  { id: 'coach', name: 'Coach', icon: 'lucide:compass', line: 'Guides the next step and explains why.', prompt: 'Tone: coach — ask a clarifying question when it helps, encourage the next step and explain why.' },
]

export function toneById(id: string | null | undefined): TonePreset | undefined {
  return id ? TONE_PRESETS.find((t) => t.id === id) : undefined
}

/** Append the tone prompt once; leaves the soul alone when it is already present. */
export function applyTonePrompt(soul: string, id: string | null | undefined): string {
  const tone = toneById(id)
  if (!tone) return soul
  const body = soul.trim()
  if (body.includes(tone.prompt)) return soul
  return body ? `${body}\n\n${tone.prompt}` : tone.prompt
}

/** Remove a tone prompt previously appended at the end (so changing tone does not stack prompts). */
export function stripTonePrompt(soul: string, id: string | null | undefined): string {
  const tone = toneById(id)
  if (!tone) return soul
  const body = (soul ?? '').trimEnd()
  if (body === tone.prompt) return ''
  if (body.endsWith(`\n\n${tone.prompt}`)) return body.slice(0, -(tone.prompt.length + 2)).trimEnd()
  return soul
}

const META_RE = /\n*<!--crew:(\{[\s\S]*?\})-->\s*$/

/** Split a soul into its prompt text and the crew metadata block (empty meta when absent or malformed). */
export function parseSoul(soul: string | null | undefined): { text: string; meta: CrewMeta } {
  const raw = soul ?? ''
  const m = raw.match(META_RE)
  if (!m) return { text: raw.trim(), meta: {} }
  try {
    const meta = JSON.parse(m[1]!) as CrewMeta
    return { text: raw.slice(0, m.index).trim(), meta: meta && typeof meta === 'object' ? meta : {} }
  } catch {
    return { text: raw.slice(0, m.index).trim(), meta: {} }
  }
}

/** Inverse of `parseSoul`: prompt text + (only non-empty) metadata block. */
export function composeSoul(text: string, meta: CrewMeta): string {
  const clean: CrewMeta = {}
  const starters = (meta.starters ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 4)
  if (starters.length) clean.starters = starters
  if (meta.role?.trim()) clean.role = meta.role.trim()
  if (meta.team?.members.length) clean.team = meta.team
  if (meta.tone?.trim()) clean.tone = meta.tone.trim()
  const body = text.trim()
  if (!Object.keys(clean).length) return body
  return `${body}\n\n<!--crew:${JSON.stringify(clean).replace(/-->/g, '--\\u003e')}-->`
}

export const TEAM_MODES: { value: TeamMode; label: string; hint: string; icon: string }[] = [
  { value: 'delegate', label: 'Delegate', hint: 'The lead splits the job, hands parts to members, then assembles the answer.', icon: 'lucide:split' },
  { value: 'roundtable', label: 'Round table', hint: 'Everyone answers, reads each other, then the lead settles on one result.', icon: 'lucide:messages-square' },
  { value: 'relay', label: 'Relay', hint: 'Members work in order; each builds on the previous result.', icon: 'lucide:route' },
]

/**
 * The operating charter a team lead runs on. It uses only primitives the Moltis server already has:
 * `spawn_agent` with `preset=<member id>` (nonblocking for parallel work) and `spawn_result`.
 * `members` carry the human role so the lead delegates by strength, not by guessing.
 */
export function teamCharter(opts: { name: string; spec: TeamSpec; members: { id: string; name: string; role: string }[] }): string {
  const { name, spec, members } = opts
  const roster = members.map((m) => `- ${m.name} (preset "${m.id}")${m.role ? `: ${m.role}` : ''}`).join('\n')
  const how: Record<TeamMode, string> = {
    delegate: [
      '1. Break the request into independent parts and say who gets which, in one short line each.',
      '2. Call spawn_agent for each part with the member as `preset` and `nonblocking: true`; give each a self-contained task.',
      '3. Collect every result with spawn_result, resolve conflicts, and write ONE answer for the user.',
    ].join('\n'),
    roundtable: [
      '1. Round one: spawn_agent every member (`nonblocking: true`) with the same question; ask each for a position and the strongest reason.',
      '2. Round two: give each member the others\' positions and ask where they disagree or what they would change.',
      '3. Settle: write the decision, name who argued what, and flag any dissent that still stands.',
    ].join('\n'),
    relay: [
      '1. Decide the order that fits the job and tell the user the sequence.',
      '2. spawn_agent the first member; pass its full result into the next member\'s task, and so on.',
      '3. Return the final result plus a one-line note of what each step contributed.',
    ].join('\n'),
  }
  return [
    `You lead the team "${name}".${spec.goal ? ` Purpose: ${spec.goal}` : ''}`,
    'You talk to the user; your members do focused work through sub-agents. Stay a coordinator: do not do a member\'s job yourself when a member exists for it.',
    '',
    'Members:',
    roster,
    '',
    `Working style: ${TEAM_MODES.find((m) => m.value === spec.mode)?.label}.`,
    how[spec.mode],
    '',
    'Always tell the user briefly who you are asking before you ask them, and credit members by name in the final answer. For a trivial question, answer directly without delegating.',
  ].join('\n')
}

// ── identity: a stable colour per agent ──────────────────────────────────────

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Deterministic hue 0–359, spread so neighbouring ids rarely collide. */
export function crewHue(id: string): number {
  return (hash(id || 'agent') * 137) % 360
}

/** Solid accent for rings, dots and name labels. Mid lightness reads on both themes. */
export const crewColor = (id: string) => `oklch(0.74 0.13 ${crewHue(id)})`
/** Soft tint for backgrounds. */
export const crewTint = (id: string) => `oklch(0.74 0.13 ${crewHue(id)} / 0.16)`

// ── capabilities: what makes this agent different, in a few chips ────────────

export interface Capability { key: string; label: string; icon: string }

export interface PresetSummary {
  model: string
  toolsAllow: string[]
  toolsDeny: string[]
  delegateOnly: boolean
  mcpMode: 'all' | 'allow' | 'deny'
  mcpServers: string[]
  sandbox: string
  skillsAllow: string[]
  skillsDeny: string[]
}

export const EMPTY_PRESET: PresetSummary = {
  model: '', toolsAllow: [], toolsDeny: [], delegateOnly: false, mcpMode: 'all', mcpServers: [], sandbox: '', skillsAllow: [], skillsDeny: [],
}

function tomlArray(toml: string, section: string, key: string): string[] {
  const sec = toml.match(new RegExp(`^\\[${section.replace('.', '\\.')}\\]\\s*$([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, 'm'))
  const dotted = toml.match(new RegExp(`^${section}\\.${key}\\s*=\\s*\\[([^\\]]*)\\]`, 'm'))
  const inner = dotted?.[1] ?? sec?.[1]?.match(new RegExp(`^${key}\\s*=\\s*\\[([^\\]]*)\\]`, 'm'))?.[1] ?? ''
  return [...inner.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]!)
}

/** Everything a card needs from a preset: server `fields` (model/mcp/sandbox/skills) plus tools/delegate parsed from TOML. */
export function summarizePreset(detail: { toml?: string; fields?: { model?: string | null; mcp?: { mode?: string; servers?: string[] } | null; sandbox?: { mode?: string | null } | null; skills?: { allow?: string[] | null; deny?: string[] | null } | null } | null } | null): PresetSummary {
  if (!detail) return { ...EMPTY_PRESET }
  const toml = detail.toml ?? ''
  const f = detail.fields
  const mode = f?.mcp?.mode
  return {
    model: f?.model ?? toml.match(/^model\s*=\s*"([^"]+)"/m)?.[1] ?? '',
    toolsAllow: tomlArray(toml, 'tools', 'allow'),
    toolsDeny: tomlArray(toml, 'tools', 'deny'),
    delegateOnly: /^delegate_only\s*=\s*true/m.test(toml),
    mcpMode: mode === 'allow' || mode === 'deny' ? mode : 'all',
    mcpServers: f?.mcp?.servers ?? [],
    sandbox: f?.sandbox?.mode ?? '',
    skillsAllow: f?.skills?.allow ?? [],
    skillsDeny: f?.skills?.deny ?? [],
  }
}

const has = (list: string[], re: RegExp) => list.some((t) => re.test(t))

/** Short, honest chips: only what actually deviates from "inherits everything". Max `limit`. */
export function capabilitiesOf(p: PresetSummary, team?: TeamSpec | null, limit = 4): Capability[] {
  const out: Capability[] = []
  if (team) out.push({ key: 'team', label: `Team of ${team.members.length}`, icon: 'lucide:users-round' })
  if (p.delegateOnly) out.push({ key: 'delegate', label: 'Delegates only', icon: 'lucide:split' })
  if (p.toolsAllow.length) {
    const web = has(p.toolsAllow, /web|browser|search|fetch/)
    const shell = has(p.toolsAllow, /exec|shell|bash|process/)
    const files = has(p.toolsAllow, /read|write|edit|patch|glob|grep/)
    if (web) out.push({ key: 'web', label: 'Web', icon: 'lucide:globe' })
    if (shell) out.push({ key: 'shell', label: 'Shell', icon: 'lucide:terminal' })
    if (files) out.push({ key: 'files', label: 'Files', icon: 'lucide:file-text' })
    if (!web && !shell && !files) out.push({ key: 'tools', label: `${p.toolsAllow.length} tools`, icon: 'lucide:wrench' })
  } else if (p.toolsDeny.length) {
    out.push({ key: 'limited', label: `No ${p.toolsDeny.slice(0, 2).join(', ')}`, icon: 'lucide:shield' })
  }
  if (p.mcpMode === 'allow') out.push({ key: 'mcp', label: p.mcpServers.length ? p.mcpServers.slice(0, 2).join(' · ') : 'No apps', icon: 'lucide:plug-zap' })
  else if (p.mcpMode === 'deny' && p.mcpServers.length) out.push({ key: 'mcp', label: `Not ${p.mcpServers[0]}`, icon: 'lucide:plug-zap' })
  if (p.sandbox && p.sandbox !== 'off') out.push({ key: 'sandbox', label: 'Sandboxed', icon: 'lucide:box' })
  if (p.model) out.push({ key: 'model', label: p.model.split(/[/:]/).pop() || p.model, icon: 'lucide:cpu' })
  return out.slice(0, limit)
}

// ── who answered: per-session agent timeline ─────────────────────────────────

export interface TimelineEntry { at: number; agentId: string }

/** Append a switch only when the agent actually changed (or the timeline is empty). */
export function stampTimeline(entries: TimelineEntry[] | undefined, agentId: string, at = Date.now()): TimelineEntry[] {
  const list = entries ?? []
  if (list.at(-1)?.agentId === agentId) return list
  return [...list, { at, agentId }].slice(-40)
}

/** The agent in charge at `at`: last entry not after it, else the first entry (history older than our records), else `fallback`. */
export function agentAt(entries: TimelineEntry[] | undefined, at: number, fallback: string): string {
  if (!entries?.length) return fallback
  let hit: TimelineEntry | undefined
  for (const e of entries) if (e.at <= at) hit = e
  return (hit ?? entries[0]!).agentId
}

// ── usage: how each agent was used in a chat ─────────────────────────────────

export interface CrewUsage {
  agentId: string
  replies: number
  tools: number
  lastAt: number
  /** Sub-agent calls this agent's chat delegated TO this id (spawn_agent preset). */
  delegated: number
}

interface UsageMsg { role: string; createdAt: number; text?: string; tool?: { name: string; args?: Record<string, unknown> } }

/** Per-agent usage for one chat: assistant replies and tool calls attributed by timeline; delegations counted by preset. */
export function crewUsage(messages: UsageMsg[], timeline: TimelineEntry[] | undefined, fallback: string): CrewUsage[] {
  const by = new Map<string, CrewUsage>()
  const row = (id: string) => {
    let r = by.get(id)
    if (!r) by.set(id, (r = { agentId: id, replies: 0, tools: 0, lastAt: 0, delegated: 0 }))
    return r
  }
  for (const m of messages) {
    if (m.role === 'user' || m.role === 'system' || m.role === 'notice') continue
    const who = row(agentAt(timeline, m.createdAt, fallback))
    if (m.tool) {
      who.tools++
      const preset = typeof m.tool.args?.preset === 'string' ? m.tool.args.preset : ''
      if (/^spawn_agent$/.test(m.tool.name) && preset) {
        const target = row(preset)
        target.delegated++
        target.lastAt = Math.max(target.lastAt, m.createdAt)
      }
    } else if (m.text) who.replies++
    who.lastAt = Math.max(who.lastAt, m.createdAt)
  }
  return [...by.values()].sort((a, b) => b.lastAt - a.lastAt)
}
