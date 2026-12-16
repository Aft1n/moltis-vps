<script setup lang="ts">
import { csvList, type AgentPersona, type AgentPreset, type ModePreset, type PresetInput } from '~/api/agents'
import { useSessions } from '~/api/sessions'
import { errMsg } from '~/api/shared'
import type { AgentAvatar } from '~/composables/useAgentAvatars'
import { useCrew, type CrewMember } from '~/composables/useCrew'
import { capabilitiesOf, parseSoul, EMPTY_PRESET, TEAM_MODES, TONE_PRESETS, toneById, applyTonePrompt, stripTonePrompt, type CrewMeta } from '~/utils/crew'
import { tomlErrorIn } from '~/components/agents/toml'
import { ROLE_TEMPLATES, type RoleTemplate } from '~/components/agents/RoleTemplates'
import AgentAvatarPicker from '~/components/agents/AgentAvatarPicker.vue'
import ConnectionPicker from '~/components/agents/ConnectionPicker.vue'
const toast = useToast()
const { get: getAvatar, set: setAvatar, reset: resetAvatar } = useAgentAvatars()

// ── Local modes ─────────────────────────────────────────────
// Evidence: the gateway exposes only `modes.list` and `modes.set_session` (session overlays);
// there is no mode CRUD RPC and no agent-level mode field. Modes edited here are therefore local
// presets (labelled as such in the UI), assigned per agent, with the mode prompt appended to the
// agent's soul on save.
const MODES_KEY = 'moltis:agent-modes'
interface LocalMode { id: string; name: string; emoji: string; prompt: string }
const localModes = ref<Record<string, LocalMode>>({})
const modeAssign = ref<Record<string, string>>({})
function persistModes() {
  try { localStorage.setItem(MODES_KEY, JSON.stringify({ modes: localModes.value, assigned: modeAssign.value })) } catch { /* private mode */ }
}
onMounted(() => {
  try {
    const raw = localStorage.getItem(MODES_KEY)
    if (!raw) return
    const saved = JSON.parse(raw) as { modes?: Record<string, LocalMode>; assigned?: Record<string, string> }
    localModes.value = saved.modes ?? {}
    modeAssign.value = saved.assigned ?? {}
  } catch { /* private mode or bad data */ }
})
const modeFor = (id: string) => localModes.value[modeAssign.value[id] ?? '']
const seeding = ref(false)
// The starter crew: the first four role templates, each with its own soul, starters and tool policy.
const STARTERS = ROLE_TEMPLATES.slice(0, 4)
// The server always lists `main`, so a non-empty roster means it has loaded; seed only a roster that is just `main`.
onMounted(() => {
  let done = false
  watch(agents, (list) => {
    if (done || !list.length) return
    done = true
    try {
      if (localStorage.getItem('moltis-crew-seeded')) return
      if (list.length === 1) addStarterCrew().then(() => localStorage.setItem('moltis-crew-seeded', '1'))
    } catch { /* private mode */ }
  }, { immediate: true })
})
async function addStarterCrew() {
  seeding.value = true
  try {
    for (const t of STARTERS) {
      if (agents.value.some((a) => a.id === t.id)) continue
      await create({ id: t.id, name: t.agentName, theme: t.role })
      await updatePreset(templatePreset(t)).catch(() => {})
      await saveProfile(t.id, t.soul, { role: t.role, starters: t.starters }).catch(() => {})
    }
    toast.success('Starter crew added', 'Four personas are ready to pick in chat.')
  } catch (e) { toast.error("Couldn't add the starter crew", errMsg(e)) }
  finally { seeding.value = false }
}
function templatePreset(t: RoleTemplate): PresetInput {
  const fields: PresetInput = {
    id: t.id,
    tools_allow: t.toolsAllow ?? [],
    tools_deny: t.toolsDeny ?? [],
    mcp_mode: t.mcpMode ?? 'all',
    mcp_servers: [],
    sandbox_mode: t.sandbox || null,
  }
  if (t.skillsAllow?.length) fields.skills_allow = t.skillsAllow
  return fields
}
const templateCaps = (t: RoleTemplate) => capabilitiesOf({
  ...EMPTY_PRESET, toolsAllow: t.toolsAllow ?? [], toolsDeny: t.toolsDeny ?? [], sandbox: t.sandbox ?? '',
}, null, 2)
const { confirm } = useConfirm()
const chat = useChatStore()
const sessionApi = useSessions()
const {
  agents, presets, modes, defaultId, loading, error, refresh,
  create, update, remove, setDefault, identity, setSession,
  duplicate, preset, createPreset, updatePreset, savePresetToml, removePreset, revertPreset, createFromPreset,
  byId, teams, saveProfile,
} = useCrew()
const route = useRoute()

const tab = ref<'all' | 'teams' | 'rare' | 'modes'>('all')
/** Chat agents shown on the All tab: everyone except team leads (they live under Teams). */
const memberAgents = computed(() => agents.value.filter((a) => !byId(a.id)?.team))
/** Capability chips for a card; the model is shown on its own line. */
const chipsOf = (id: string) => (byId(id)?.caps ?? []).filter((c) => c.key !== 'model')

interface AgentDraft {
  id: string
  isNew: boolean
  name: string
  emoji: string
  avatar: AgentAvatar | null
  modeId: string
  tone: string
  theme: string
  /** Prompt text only; the crew metadata block lives in `meta`. */
  soul: string
  role: string
  starters: string[]
  meta: CrewMeta
  /** New member: still choosing a role template. */
  picking: boolean
  model: string
  toolsAllow: string
  toolsDeny: string
  delegateOnly: boolean
  mcpMode: 'all' | 'allow' | 'deny'
  mcpServers: string[]
  sandboxMode: string
  skillsAllow: string
  skillsDeny: string
  toml: string
  tomlGenerated: boolean
  advanced: boolean
  tomlDirty: boolean
}

interface PresetDraft {
  id: string
  name: string
  emoji: string
  theme: string
  model: string
  systemPrompt: string
  toolsAllow: string
  toolsDeny: string
  delegateOnly: boolean
  toml: string
  advanced: boolean
  tomlDirty: boolean
  isNew: boolean
  provenance?: string
}

function blankAgent(overrides: Partial<AgentDraft> = {}): AgentDraft {
  return {
    id: '', isNew: true, name: '', emoji: '', avatar: null, modeId: '', tone: '', theme: '', soul: '',
    role: '', starters: [], meta: {}, picking: false,
    model: '', toolsAllow: '', toolsDeny: '', delegateOnly: false,
    mcpMode: 'all', mcpServers: [], sandboxMode: '', skillsAllow: '', skillsDeny: '',
    toml: '', tomlGenerated: false, advanced: false, tomlDirty: false,
    ...overrides,
  }
}

const editing = ref<AgentDraft | null>(null)
const detailLoading = ref(false)
const saving = ref(false)
const formError = ref('')
const tomlError = ref('')
const agentOpen = computed({ get: () => !!editing.value, set: (v) => { if (!v) editing.value = null } })
const previewAvatar = computed(() => {
  const id = editing.value?.id.trim() || 'new-crew'
  const a = editing.value?.avatar
  return { seed: a?.seed ?? id, style: a?.style ?? defaultAvatarStyle(id) }
})

const presetEditing = ref<PresetDraft | null>(null)
const presetLoading = ref(false)
const presetSaving = ref(false)
const presetError = ref('')
const presetOpen = computed({ get: () => !!presetEditing.value, set: (v) => { if (!v) presetEditing.value = null } })

const viewingPreset = ref<AgentPreset | null>(null)
const viewPresetOpen = computed({ get: () => !!viewingPreset.value, set: (v) => { if (!v) viewingPreset.value = null } })
const viewingMode = ref<ModePreset | null>(null)
const modeOpen = computed({ get: () => !!viewingMode.value, set: (v) => { if (!v) viewingMode.value = null } })

const sessionAgent = ref<AgentPersona | null>(null)
const sessionsOpen = computed({ get: () => !!sessionAgent.value, set: (v) => { if (!v) sessionAgent.value = null } })
const busyAgent = ref<string | null>(null)

const sessionCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const s of sessionApi.sessions.value) {
    const id = s.agentId ?? s.agent_id
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
})
const agentSessions = computed(() => {
  const id = sessionAgent.value?.id
  return id ? sessionApi.sessions.value.filter((s) => (s.agentId ?? s.agent_id) === id) : []
})

const truncatedContext = (a: AgentPersona) =>
  (a.workspace_prompt_files ?? []).filter((f) => f.truncated).length

// ── Agent create / edit ─────────────────────────────────────

// Guards async loads against a newer sheet opening. Comparing `editing.value` to the raw draft
// never matches (refs return a reactive proxy), which silently dropped soul + TOML loads.
let editToken = 0

function openNew() {
  const token = ++editToken
  editing.value = blankAgent({ picking: true })
  const draft = editing.value
  formError.value = ''
  tomlError.value = ''
  detailLoading.value = true
  identity('main')
    // Blank starts from the main soul's text; a picked template already filled it.
    .then((i) => { if (token === editToken && !draft.soul) draft.soul = parseSoul(i.soul).text })
    .catch(() => { /* a fresh agent can start without a soul */ })
    .finally(() => { if (token === editToken) detailLoading.value = false })
}

function pickTemplate(t: RoleTemplate | null) {
  const d = editing.value
  if (!d) return
  d.picking = false
  if (!t) return
  let id = t.id
  for (let n = 2; agents.value.some((a) => a.id === id); n++) id = `${t.id}-${n}`
  Object.assign(d, {
    id, name: t.agentName, role: t.role, soul: t.soul, starters: [...t.starters],
    toolsAllow: (t.toolsAllow ?? []).join(', '), toolsDeny: (t.toolsDeny ?? []).join(', '),
    mcpMode: t.mcpMode ?? 'all', mcpServers: [], skillsAllow: (t.skillsAllow ?? []).join(', '), sandboxMode: t.sandbox ?? '',
  })
}

async function openEdit(a: AgentPersona) {
  const token = ++editToken
  editing.value = blankAgent({
    id: a.id, isNew: false, name: a.name, emoji: a.emoji ?? '', avatar: getAvatar(a.id) ?? null,
    modeId: modeAssign.value[a.id] ?? '', theme: a.theme ?? '',
  })
  const draft = editing.value
  formError.value = ''
  tomlError.value = ''
  detailLoading.value = true
  try {
    const [ident, detail] = await Promise.all([identity(a.id), preset(a.id)])
    if (token !== editToken) return
    // Only the prompt text is editable; the metadata block is kept and recombined on save.
    const { text, meta } = parseSoul(ident.soul)
    // Tone prompt is re-applied on save, so strip it from the editable text to avoid stacking.
    draft.tone = meta.tone || ''
    draft.soul = stripTonePrompt(text, meta.tone)
    draft.meta = meta
    draft.role = meta.role ?? ''
    draft.starters = [...(meta.starters ?? [])]
    const fields = detail.fields
    draft.model = fields?.model ?? ''
    draft.mcpMode = (fields?.mcp?.mode as AgentDraft['mcpMode']) ?? 'all'
    draft.mcpServers = [...(fields?.mcp?.servers ?? [])]
    draft.sandboxMode = fields?.sandbox?.mode ?? ''
    draft.skillsAllow = (fields?.skills?.allow ?? []).join(', ')
    draft.skillsDeny = (fields?.skills?.deny ?? []).join(', ')
    // No preset file yet (or an empty one): give the raw editor a faithful starting point.
    draft.tomlGenerated = !detail.toml.trim()
    draft.toml = draft.tomlGenerated ? buildAgentToml(draft) : detail.toml
  } catch (e) {
    toast.error("Couldn't load that crew member", errMsg(e))
  } finally {
    if (token === editToken) detailLoading.value = false
  }
}

/** A valid preset document mirroring the current form, used when the server has no TOML to show. */
function buildAgentToml(d: AgentDraft): string {
  const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  const arr = (items: string[]) => `[${items.map(q).join(', ')}]`
  const lines = ['# Generated from the form — review before saving.', '# Saved to this agent\'s preset TOML.']
  if (d.model.trim()) lines.push(`model = ${q(d.model.trim())}`)
  if (d.delegateOnly) lines.push('delegate_only = true')
  if (d.name.trim()) {
    lines.push('', '[identity]', `name = ${q(d.name.trim())}`)
    if (d.emoji.trim()) lines.push(`emoji = ${q(d.emoji.trim())}`)
    if (d.theme.trim()) lines.push(`theme = ${q(d.theme.trim())}`)
  }
  const allow = csvList(d.toolsAllow)
  const deny = csvList(d.toolsDeny)
  if (allow.length || deny.length) {
    lines.push('', '[tools]')
    if (allow.length) lines.push(`allow = ${arr(allow)}`)
    if (deny.length) lines.push(`deny = ${arr(deny)}`)
  }
  if (d.mcpMode !== 'all') {
    lines.push('', '[mcp]', `${d.mcpMode === 'allow' ? 'allow_servers' : 'deny_servers'} = ${arr(d.mcpServers)}`)
  }
  if (d.sandboxMode) lines.push('', '[sandbox]', `mode = ${q(d.sandboxMode)}`)
  const skAllow = csvList(d.skillsAllow)
  const skDeny = csvList(d.skillsDeny)
  if (skAllow.length || skDeny.length) {
    lines.push('', '[skills]')
    if (skAllow.length) lines.push(`allow = ${arr(skAllow)}`)
    if (skDeny.length) lines.push(`deny = ${arr(skDeny)}`)
  }
  if (d.soul.trim()) {
    lines.push('', '# Soul, edited in the Soul field (agents.identity.update_soul owns it):')
    for (const l of d.soul.trim().split('\n')) lines.push(`# ${l}`)
  }
  return `${lines.join('\n')}\n`
}

function capabilitiesConfigured(d: AgentDraft) {
  return !!(
    d.model.trim() || d.toolsAllow.trim() || d.toolsDeny.trim() || d.delegateOnly
    || d.mcpMode !== 'all' || d.mcpServers.length || d.sandboxMode
    || d.skillsAllow.trim() || d.skillsDeny.trim()
  )
}

async function saveAgent() {
  const d = editing.value
  if (!d) return
  const id = d.id.trim()
  const name = d.name.trim()
  if (!name) { formError.value = 'Give them a name.'; return }
  if (!id) { formError.value = 'Choose an id (lowercase letters, numbers, dashes).'; return }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) { formError.value = 'The id can only use lowercase letters, numbers and dashes.'; return }
  const tomlDirty = d.advanced && d.tomlDirty
  tomlError.value = ''
  if (tomlDirty) {
    tomlError.value = tomlErrorIn(d.toml) ?? ''
    if (tomlError.value) return
  }
  saving.value = true
  formError.value = ''
  try {
    if (d.isNew) await create({ id, name, emoji: d.emoji.trim() || null, theme: d.theme.trim() || null })
    else await update({ id, name, emoji: d.emoji.trim() || null, theme: d.theme.trim() || null })

    if (tomlDirty) {
      await savePresetToml(id, d.toml)
    } else if (capabilitiesConfigured(d)) {
      const fields: PresetInput = {
        id,
        model: d.model.trim() || null,
        tools_allow: csvList(d.toolsAllow),
        tools_deny: csvList(d.toolsDeny),
        delegate_only: d.delegateOnly,
        mcp_mode: d.mcpMode,
        mcp_servers: d.mcpServers,
        sandbox_mode: d.sandboxMode || null,
        skills_deny: csvList(d.skillsDeny),
      }
      const allow = csvList(d.skillsAllow)
      if (allow.length) fields.skills_allow = allow
      await updatePreset(fields)
    }
    // No server-side agent mode exists: the local mode's prompt is merged into the soul instead.
    const mode = d.modeId ? localModes.value[d.modeId] : undefined
    const modePrompt = mode?.prompt.trim()
    const withMode = modePrompt && !d.soul.includes(modePrompt) ? `${d.soul.trim()}\n\n${modePrompt}` : d.soul
    const soul = applyTonePrompt(withMode, d.tone)
    // Recombine with the metadata block (keeps fields like `team`); also refreshes the card.
    await saveProfile(id, soul, { ...d.meta, role: d.role, starters: d.starters, tone: d.tone || undefined })
    const assigned = { ...modeAssign.value }
    if (mode) assigned[id] = mode.id
    else delete assigned[id]
    modeAssign.value = assigned
    persistModes()
    if (d.avatar) setAvatar(id, d.avatar)
    else resetAvatar(id)
    toast.success(d.isNew ? 'Crew member added' : 'Saved')
    editing.value = null
  } catch (e) {
    if (tomlDirty) tomlError.value = errMsg(e)
    else toast.error("Couldn't save", errMsg(e))
  } finally {
    saving.value = false
  }
}

async function makeDefault(a: AgentPersona) {
  try {
    await setDefault(a.id)
    toast.success(`${a.name} is the default`)
  } catch (e) {
    toast.error("Couldn't set the default", errMsg(e))
  }
}

async function copyAgent(a: AgentPersona) {
  busyAgent.value = a.id
  try {
    const id = await duplicate(a)
    toast.success('Duplicated', `${a.name} → ${id}`)
  } catch (e) {
    toast.error("Couldn't duplicate", errMsg(e))
  } finally {
    busyAgent.value = null
  }
}

async function deleteAgent(a: AgentPersona) {
  if (!await confirm({
    title: `Delete ${a.name}?`,
    text: 'Chats using this agent move to the default agent. Their workspace files are kept.',
    confirmLabel: 'Delete',
    danger: true,
  })) return
  try {
    await remove(a.id)
    resetAvatar(a.id)
    if (modeAssign.value[a.id]) {
      const assigned = { ...modeAssign.value }
      delete assigned[a.id]
      modeAssign.value = assigned
      persistModes()
    }
    toast.success('Deleted')
  } catch (e) {
    toast.error("Couldn't delete", errMsg(e))
  }
}

// ── Local mode editing (no mode CRUD RPC exists) ───────────

interface ModeDraft { id: string; isNew: boolean; name: string; emoji: string; prompt: string }
const modeDraft = ref<ModeDraft | null>(null)
const modeError = ref('')
const modeDraftOpen = computed({ get: () => !!modeDraft.value, set: (v) => { if (!v) modeDraft.value = null } })
const modeOptions = computed(() => [
  { value: '', label: 'Default — soul only' },
  ...Object.values(localModes.value).map((m) => ({ value: m.id, label: `${m.emoji} ${m.name}`.trim() })),
])

function openModeNew() {
  modeDraft.value = { id: '', isNew: true, name: '', emoji: '', prompt: '' }
  modeError.value = ''
}

function openModeEdit(m: LocalMode) {
  modeDraft.value = { id: m.id, isNew: false, name: m.name, emoji: m.emoji, prompt: m.prompt }
  modeError.value = ''
}

function saveModeDraft() {
  const m = modeDraft.value
  if (!m) return
  const name = m.name.trim()
  const id = m.id.trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  modeError.value = ''
  if (!name) { modeError.value = 'Give the mode a name.'; return }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) { modeError.value = 'Use lowercase letters, numbers and dashes for the id.'; return }
  if (localModes.value[id] && id !== m.id) { modeError.value = 'Another mode already uses this id.'; return }
  if (!m.prompt.trim()) { modeError.value = 'Write the prompt this mode adds.'; return }
  localModes.value = { ...localModes.value, [id]: { id, name, emoji: m.emoji.trim(), prompt: m.prompt.trim() } }
  persistModes()
  modeDraft.value = null
  toast.success(m.isNew ? 'Mode created' : 'Mode saved')
}

async function deleteLocalMode(m: LocalMode) {
  if (!await confirm({
    title: `Delete ${m.name}?`,
    text: 'The local mode is removed. Crew members that used it keep the prompt already added to their soul.',
    confirmLabel: 'Delete',
    danger: true,
  })) return
  const nextModes = { ...localModes.value }
  delete nextModes[m.id]
  localModes.value = nextModes
  const assigned = { ...modeAssign.value }
  for (const agentId of Object.keys(assigned)) if (assigned[agentId] === m.id) delete assigned[agentId]
  modeAssign.value = assigned
  persistModes()
  toast.success('Deleted')
}

async function deleteTeam(t: CrewMember) {
  if (!await confirm({
    title: `Delete ${t.name}?`,
    text: 'The team is removed. Its members stay in your crew; chats with the team move to the default agent.',
    confirmLabel: 'Delete',
    danger: true,
  })) return
  try {
    await remove(t.id)
    toast.success('Team deleted')
  } catch (e) {
    toast.error("Couldn't delete", errMsg(e))
  }
}

// ── Teams ──────────────────────────────────────────────────
const teamOpen = ref(false)
const teamEditId = ref<string | undefined>()
function openTeam(id?: string) {
  teamEditId.value = id
  teamOpen.value = true
}
onMounted(() => {
  if (route.query.team === 'new') {
    tab.value = 'teams'
    openTeam()
  }
})
const teamMembers = (t: CrewMember) => (t.team?.members ?? []).map((id) => byId(id) ?? { id, name: id })
const teamMode = (t: CrewMember) => TEAM_MODES.find((m) => m.value === t.team?.mode)

async function startChat(a: AgentPersona) {
  busyAgent.value = a.id
  try {
    const key = await chat.newSession()
    await setSession(key, a.id)
    await navigateTo(`/c/${encodeURIComponent(key)}`)
  } catch (e) {
    toast.error("Couldn't start that chat", errMsg(e))
  } finally {
    busyAgent.value = null
  }
}

async function useInCurrent(a: AgentPersona) {
  if (!chat.activeKey) {
    toast.info('No chat open', 'Start a chat first, then switch its agent here.')
    return
  }
  try {
    await setSession(chat.activeKey, a.id)
    toast.success(`${a.name} is answering here`)
    sessionAgent.value = null
  } catch (e) {
    toast.error("Couldn't switch agent", errMsg(e))
  }
}

// ── Sub-agent presets ──────────────────────────────────────

function blankPreset(overrides: Partial<PresetDraft> = {}): PresetDraft {
  return {
    id: '', name: '', emoji: '', theme: '', model: '', systemPrompt: '',
    toolsAllow: '', toolsDeny: '', delegateOnly: false,
    toml: '', advanced: false, tomlDirty: false, isNew: true,
    ...overrides,
  }
}

const presetCanEdit = (p: AgentPreset) => p.provenance === 'built_in' || (!!p.deletable && !p.toml_backed)

async function openPresetNew() {
  const draft = blankPreset()
  presetEditing.value = draft
  presetError.value = ''
}

async function openPresetEdit(p: AgentPreset) {
  presetEditing.value = blankPreset({
    id: p.id, name: p.name || p.id, emoji: p.emoji ?? '', theme: p.theme ?? '',
    model: p.model ?? '', systemPrompt: p.system_prompt_suffix ?? '',
    toolsAllow: (p.tools_allow ?? []).join(', '), toolsDeny: (p.tools_deny ?? []).join(', '),
    delegateOnly: !!p.delegate_only, isNew: false, provenance: p.provenance,
  })
  presetError.value = ''
  presetLoading.value = true
  try {
    const detail = await preset(p.id)
    if (presetEditing.value?.id === p.id) presetEditing.value.toml = detail.toml
  } catch { /* structured fields still work */ } finally {
    presetLoading.value = false
  }
}

function presetInput(d: PresetDraft): PresetInput {
  return {
    id: d.id.trim(),
    name: d.name.trim(),
    emoji: d.emoji.trim() || null,
    theme: d.theme.trim() || null,
    model: d.model.trim() || null,
    system_prompt_suffix: d.systemPrompt.trim() || null,
    tools_allow: csvList(d.toolsAllow),
    tools_deny: csvList(d.toolsDeny),
    delegate_only: d.delegateOnly,
  }
}

async function savePreset() {
  const d = presetEditing.value
  if (!d) return
  const id = d.id.trim()
  if (!id || !/^[a-z0-9][a-z0-9-]*$/.test(id)) { presetError.value = 'Use lowercase letters, numbers and dashes for the id.'; return }
  if (!d.name.trim()) { presetError.value = 'Give the sub-agent a name.'; return }
  presetSaving.value = true
  presetError.value = ''
  try {
    if (d.advanced && d.tomlDirty) {
      if (!d.toml.trim()) {
        if (!d.isNew) await savePresetToml(id, '')
      } else {
        const payload: PresetInput = { id, toml: d.toml }
        d.isNew ? await createPreset(payload) : await updatePreset(payload)
      }
    } else {
      const payload = presetInput(d)
      d.isNew ? await createPreset(payload) : await updatePreset(payload)
    }
    toast.success(d.isNew ? 'Sub-agent created' : 'Saved')
    presetEditing.value = null
  } catch (e) {
    toast.error("Couldn't save", errMsg(e))
  } finally {
    presetSaving.value = false
  }
}

async function addPresetToChat(p: AgentPreset) {
  busyAgent.value = p.id
  try {
    await createFromPreset(p)
    toast.success('Added to your crew', `${p.name} now has their own chats.`)
  } catch (e) {
    toast.error("Couldn't add to chat", errMsg(e))
  } finally {
    busyAgent.value = null
  }
}

async function deletePreset(p: AgentPreset) {
  if (!await confirm({ title: `Delete ${p.name}?`, text: 'The sub-agent preset file is removed. Chat agents are not affected.', confirmLabel: 'Delete', danger: true })) return
  try {
    await removePreset(p.id)
    toast.success('Deleted')
  } catch (e) {
    toast.error("Couldn't delete", errMsg(e))
  }
}

async function revertPresetToBuiltin(p: AgentPreset) {
  if (!await confirm({ title: 'Revert this preset?', text: 'Your local override is removed and the built-in version comes back.', confirmLabel: 'Revert' })) return
  try {
    // Markdown overrides are deleted; TOML-only overrides are cleared with an empty body.
    if (p.deletable) await removePreset(p.id)
    else await revertPreset(p.id)
    toast.success('Reverted to built-in')
  } catch (e) {
    toast.error("Couldn't revert", errMsg(e))
  }
}
</script>

<template>
  <UiPage title="Crew" subtitle="Different personalities for different jobs — each with their own voice, memory and tools." icon="lucide:users-round">
    <template #actions>
      <UiIconButton icon="lucide:refresh-cw" label="Refresh" :loading="loading" @click="refresh()" />
      <UiButton v-if="tab === 'all'" variant="solid" icon="lucide:plus" @click="openNew">New crew member</UiButton>
      <UiButton v-else-if="tab === 'teams'" variant="solid" icon="lucide:plus" @click="openTeam()">New team</UiButton>
      <UiButton v-else-if="tab === 'rare'" variant="solid" icon="lucide:plus" @click="openPresetNew">New sub-agent</UiButton>
    </template>
    <template #tabs>
      <UiTabs
        v-model="tab"
        :tabs="[
          { value: 'all', label: 'All', icon: 'lucide:users-round', count: memberAgents.length },
          { value: 'teams', label: 'Teams', icon: 'lucide:network', count: teams.length },
          { value: 'rare', label: 'Rarely used', icon: 'lucide:user-cog', count: presets.length },
          { value: 'modes', label: 'Modes', icon: 'lucide:layers', count: modes.length + Object.keys(localModes).length },
        ]"
      />
    </template>

    <div v-if="loading && !agents.length" class="flex flex-col gap-3">
      <UiSkeleton v-for="i in 4" :key="i" class="h-20" />
    </div>
    <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load your crew" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>

    <template v-else>
      <UiSection
        v-if="tab === 'all'"
        title="Chat agents"
        description="Persistent identities with their own memory, system prompt and capability boundaries."
      >
        <template #actions>
          <UiBadge tone="info">{{ defaultId }} is default</UiBadge>
        </template>
        <UiEmpty v-if="!memberAgents.length" icon="lucide:users-round" title="No crew yet" text="Add a personality to give your assistant a different voice or job.">
          <template #action><UiButton variant="solid" icon="lucide:sparkles" :loading="seeding" @click="addStarterCrew">Add starter crew</UiButton></template>
        </UiEmpty>
        <div v-else class="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          <UiCard
            v-for="(a, i) in memberAgents"
            :key="a.id"
            interactive
            :padded="false"
            class="animate-fade-up"
            :style="{ animationDelay: `${i * 45}ms` }"
            @click="openEdit(a)"
          >
            <div class="flex items-start gap-3.5 p-4">
              <UiAgentAvatar :id="a.id" :name="a.name" :size="46" accent />
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="truncate text-[17px] font-semibold text-fg">{{ a.name }}</h3>
                  <UiBadge v-if="a.id === defaultId || a.is_default" tone="accent">Default</UiBadge>
                  <UiBadge v-if="modeFor(a.id)" tone="info" icon="lucide:wand-sparkles">{{ modeFor(a.id)?.name }}</UiBadge>
                  <UiBadge v-if="byId(a.id)?.tone" tone="info" icon="lucide:palette">{{ toneById(byId(a.id)?.tone)?.name || byId(a.id)?.tone }} tone</UiBadge>
                </div>
                <p class="mt-0.5 truncate text-[13px] text-muted">
                  {{ byId(a.id)?.role || a.theme || a.description || 'Inherits the default setup' }}
                </p>
                <ul v-if="chipsOf(a.id).length" class="mt-2 flex flex-wrap gap-1.5" aria-label="What sets them apart">
                  <li v-for="c in chipsOf(a.id)" :key="c.key"><UiBadge :icon="c.icon">{{ c.label }}</UiBadge></li>
                </ul>
                <p class="mt-2 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-faint">
                  <Icon name="lucide:messages-square" class="size-3.5" aria-hidden="true" />
                  {{ sessionCounts.get(a.id) || 0 }} chat{{ (sessionCounts.get(a.id) || 0) === 1 ? '' : 's' }}
                  <span v-if="byId(a.id)?.preset.model" class="max-w-full truncate font-mono">· {{ byId(a.id)?.preset.model }}</span>
                  <span v-if="truncatedContext(a)" class="text-warning">· {{ truncatedContext(a) }} context file{{ truncatedContext(a) === 1 ? '' : 's' }} truncated</span>
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <UiButton size="sm" variant="soft" icon="lucide:message-circle" :loading="busyAgent === a.id" @click.stop="startChat(a)">Chat</UiButton>
                <UiMenu
                  :items="[
                    { label: 'Edit', icon: 'lucide:pencil', onSelect: () => openEdit(a) },
                    { label: 'Duplicate', icon: 'lucide:copy', onSelect: () => copyAgent(a) },
                    { label: 'Chats', icon: 'lucide:messages-square', onSelect: () => (sessionAgent = a) },
                    ...(a.id === defaultId ? [] : [{ label: 'Make default', icon: 'lucide:star', onSelect: () => makeDefault(a) }]),
                    ...(a.id === 'main' ? [] : [{ label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => deleteAgent(a) }]),
                  ]"
                />
              </div>
            </div>
          </UiCard>
        </div>
      </UiSection>

      <UiSection
        v-else-if="tab === 'teams'"
        title="Teams"
        description="A lead plus members who split, debate or hand off work between them."
      >
        <UiEmpty v-if="!teams.length" icon="lucide:network" title="No teams yet" text="A team puts several crew members on one chat: the lead hands parts of the job to the others and gives you one answer.">
          <template #action><UiButton variant="solid" icon="lucide:plus" @click="openTeam()">New team</UiButton></template>
        </UiEmpty>
        <div v-else class="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          <UiCard v-for="(t, i) in teams" :key="t.id" :padded="false" class="animate-fade-up" :style="{ animationDelay: `${i * 45}ms` }">
            <div class="flex flex-col gap-3 p-4">
              <div class="flex items-center gap-3">
                <div class="flex shrink-0 items-center -space-x-2.5">
                  <UiAgentAvatar v-for="m in teamMembers(t).slice(0, 4)" :id="m.id" :key="m.id" :name="m.name" :size="34" ring />
                  <span v-if="teamMembers(t).length > 4" class="grid size-[34px] place-items-center rounded-full bg-surface-3 text-[11px] font-semibold text-muted ring-2 ring-surface">+{{ teamMembers(t).length - 4 }}</span>
                </div>
                <div class="min-w-0 flex-1">
                  <h3 class="truncate text-[17px] font-semibold text-fg">{{ t.name }}</h3>
                  <p class="truncate text-xs text-faint">{{ teamMembers(t).map((m) => m.name).join(', ') }}</p>
                </div>
              </div>
              <p v-if="t.team?.goal || t.role" class="line-clamp-2 text-[13px] text-muted">{{ t.team?.goal || t.role }}</p>
              <div class="flex flex-wrap items-center gap-2">
                <UiBadge v-if="teamMode(t)" tone="info" :icon="teamMode(t)?.icon">{{ teamMode(t)?.label }}</UiBadge>
                <span class="flex-1" />
                <UiIconButton icon="lucide:trash-2" :label="`Delete ${t.name}`" size="sm" variant="ghost" @click="deleteTeam(t)" />
                <UiButton size="sm" variant="ghost" icon="lucide:pencil" @click="openTeam(t.id)">Edit</UiButton>
                <UiButton size="sm" variant="soft" icon="lucide:message-circle" @click="navigateTo({ path: '/', query: { agent: t.id } })">Chat with team</UiButton>
              </div>
            </div>
          </UiCard>
        </div>
      </UiSection>

      <UiSection
        v-else-if="tab === 'rare'"
        title="Sub-agents"
        description="Focused roles that delegated work can borrow. Promote one to a full chat agent when you want it around."
      >
        <UiEmpty v-if="!presets.length" icon="lucide:user-cog" title="No sub-agents yet" text="Sub-agents are specialists your assistant can hand work to.">
          <template #action><UiButton variant="solid" icon="lucide:plus" @click="openPresetNew">Create one</UiButton></template>
        </UiEmpty>
        <UiCard v-else :padded="false" class="divide-y divide-line">
          <div v-for="(p, i) in presets" :key="p.id" class="flex items-center gap-3.5 p-4 animate-fade-up" :style="{ animationDelay: `${i * 40}ms` }">
            <UiAgentAvatar :id="p.id" :name="p.name" :size="42" />
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="truncate text-[15px] font-semibold text-fg">{{ p.name }}</h3>
                <UiBadge v-if="p.provenance === 'built_in'" tone="neutral">Built-in</UiBadge>
                <UiBadge v-else-if="p.provenance === 'user_override'" tone="warning">Overridden</UiBadge>
                <UiBadge v-else tone="accent">Custom</UiBadge>
                <span v-if="p.model" class="truncate font-mono text-[11px] text-faint">{{ p.model }}</span>
              </div>
              <p class="mt-0.5 truncate text-[13px] text-muted">{{ p.theme || p.system_prompt_suffix || 'Delegated specialist' }}</p>
            </div>
            <UiMenu
              :items="[
                ...(presetCanEdit(p) ? [{ label: p.provenance === 'built_in' ? 'Override' : 'Edit', icon: 'lucide:pencil', onSelect: () => openPresetEdit(p) }] : []),
                { label: 'Add to chat', icon: 'lucide:user-plus', onSelect: () => addPresetToChat(p) },
                { label: 'View config', icon: 'lucide:code', onSelect: () => (viewingPreset = p) },
                ...(p.deletable ? [{ label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => deletePreset(p) }] : []),
                ...(p.provenance === 'user_override' ? [{ label: 'Revert to built-in', icon: 'lucide:undo-2', onSelect: () => revertPresetToBuiltin(p) }] : []),
              ]"
            />
          </div>
        </UiCard>
      </UiSection>

      <UiSection
        v-else
        title="Modes"
        description="Prompt overlays. Local presets live in this browser and merge into a crew member's soul when you save them with that mode."
      >
        <template #actions>
          <UiButton variant="solid" size="sm" icon="lucide:plus" @click="openModeNew">New mode</UiButton>
        </template>
        <div class="flex flex-col gap-4">
          <div class="flex flex-col gap-2">
            <div class="flex flex-wrap items-center gap-2 px-1">
              <p class="text-sm font-semibold text-fg">Your modes</p>
              <UiBadge tone="warning">Local preset</UiBadge>
              <span class="text-xs text-faint">stored in this browser</span>
            </div>
            <UiEmpty v-if="!Object.keys(localModes).length" compact icon="lucide:wand-sparkles" title="No local modes yet" text="Create a working style and assign it to a crew member in their edit sheet.">
              <template #action><UiButton variant="solid" icon="lucide:plus" @click="openModeNew">New mode</UiButton></template>
            </UiEmpty>
            <UiCard v-else :padded="false" class="divide-y divide-line">
              <div v-for="(m, i) in Object.values(localModes)" :key="m.id" class="flex items-center gap-3.5 p-4 animate-fade-up" :style="{ animationDelay: `${i * 40}ms` }">
                <span class="grid size-10 shrink-0 place-items-center rounded-full bg-surface-3 text-lg" aria-hidden="true">{{ m.emoji || '🎛️' }}</span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="truncate text-[15px] font-semibold text-fg">{{ m.name }}</h3>
                    <UiBadge tone="neutral">{{ m.id }}</UiBadge>
                    <UiBadge v-if="Object.values(modeAssign).includes(m.id)" tone="info">{{ Object.values(modeAssign).filter((id) => id === m.id).length }} assigned</UiBadge>
                  </div>
                  <p class="mt-0.5 truncate text-[13px] text-muted">{{ m.prompt }}</p>
                </div>
                <UiMenu
                  :items="[
                    { label: 'Edit', icon: 'lucide:pencil', onSelect: () => openModeEdit(m) },
                    { label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => deleteLocalMode(m) },
                  ]"
                />
              </div>
            </UiCard>
          </div>

          <div class="flex flex-col gap-2">
            <div class="flex flex-wrap items-center gap-2 px-1">
              <p class="text-sm font-semibold text-fg">Server modes</p>
              <UiBadge tone="neutral">moltis.toml</UiBadge>
              <span class="text-xs text-faint">session overlays — switch with /mode in chat</span>
            </div>
            <UiEmpty v-if="!modes.length" compact icon="lucide:layers" title="No server modes configured" text="Define them under [modes.presets] in moltis.toml." />
            <UiCard v-else :padded="false" class="divide-y divide-line">
              <UiListItem
                v-for="m in modes"
                :key="m.id"
                :title="m.name"
                :subtitle="m.description || m.id"
                icon="lucide:layers"
                interactive
                @click="viewingMode = m"
              >
                <template #trailing><UiBadge tone="neutral">{{ m.id }}</UiBadge></template>
              </UiListItem>
            </UiCard>
          </div>
        </div>
      </UiSection>
    </template>

    <!-- Agent create / edit -->
    <UiSheet v-model:open="agentOpen" :title="editing && !editing.isNew ? `Edit ${editing.name}` : 'New crew member'" description="A personality with its own chats, memory and tools.">
      <div v-if="editing?.picking" class="flex flex-col gap-3">
        <p class="text-[13px] text-muted">Start from a role — you can change everything on the next step.</p>
        <div class="grid gap-2 sm:grid-cols-2">
          <button
            v-for="t in ROLE_TEMPLATES"
            :key="t.id"
            type="button"
            class="press flex items-start gap-3 rounded-2xl border border-line bg-surface-2 p-3 text-left transition-colors hover:border-line-strong focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            @click="pickTemplate(t)"
          >
            <UiAgentAvatar :id="t.id" :name="t.agentName" :size="38" accent />
            <span class="min-w-0 flex-1">
              <span class="block text-[15px] font-semibold text-fg">{{ t.name }}</span>
              <span class="block truncate text-[13px] text-muted">{{ t.role }}</span>
              <span class="mt-2 flex flex-wrap gap-1.5">
                <UiBadge v-for="c in templateCaps(t)" :key="c.key" :icon="c.icon">{{ c.label }}</UiBadge>
              </span>
            </span>
          </button>
          <button
            type="button"
            class="press flex items-center gap-3 rounded-2xl border border-dashed border-line-strong p-3 text-left transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            @click="pickTemplate(null)"
          >
            <span class="grid size-[38px] shrink-0 place-items-center rounded-full bg-surface-3 text-muted"><Icon name="lucide:plus" class="size-4" aria-hidden="true" /></span>
            <span class="min-w-0">
              <span class="block text-[15px] font-semibold text-fg">Blank</span>
              <span class="block text-[13px] text-muted">Start from your main soul, all tools</span>
            </span>
          </button>
        </div>
      </div>
      <form v-else-if="editing" id="agent-form" class="flex flex-col gap-5" @submit.prevent="saveAgent">
        <div class="flex items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3">
          <UiAgentAvatar :id="editing.id || 'new-crew'" :name="editing.name" :size="64" :seed="previewAvatar.seed" :style="previewAvatar.style" />
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <p class="truncate text-[15px] font-semibold text-fg">{{ editing.name || 'New crew member' }}</p>
              <UiBadge v-if="modeFor(editing.id)" tone="info" icon="lucide:wand-sparkles">{{ modeFor(editing.id)?.name }}</UiBadge>
              <UiBadge v-if="editing.tone" tone="info" icon="lucide:palette">{{ toneById(editing.tone)?.name || editing.tone }} tone</UiBadge>
            </div>
            <p class="truncate text-[13px] text-muted">{{ editing.role || editing.theme || 'How they look in lists and chat' }}</p>
          </div>
        </div>

        <UiSection title="Identity">
          <div class="grid gap-4 sm:grid-cols-[1fr_5.5rem]">
            <UiField label="Name" required>
              <UiInput v-model="editing.name" placeholder="e.g. Scout" autofocus />
            </UiField>
            <UiField label="Emoji" hint="Fallback badge">
              <UiInput v-model="editing.emoji" placeholder="🦊" maxlength="4" />
            </UiField>
          </div>
          <UiField label="Look" hint="Pick their avatar. Lists and chat use it.">
            <AgentAvatarPicker v-model="editing.avatar" />
          </UiField>
          <UiField label="Mode" hint="Local preset: its prompt is appended to their soul when you save.">
            <UiSelect v-model="editing.modeId" :options="modeOptions" />
          </UiField>
          <p v-if="editing.modeId && localModes[editing.modeId]" class="rounded-xl border border-line bg-surface-2 p-3 text-[13px] leading-snug whitespace-pre-wrap text-muted">
            {{ localModes[editing.modeId]?.prompt }}
          </p>
          <UiField label="Tone" hint="One-line voice preset merged into their soul when you save. Click again to clear.">
            <div class="flex flex-wrap gap-1.5" role="group" aria-label="Tone presets">
              <button
                v-for="t in TONE_PRESETS"
                :key="t.id"
                type="button"
                :aria-pressed="editing.tone === t.id"
                :class="['press inline-flex h-8 items-center gap-1.5 rounded-pill border px-3 text-[13px] font-medium transition-colors', editing.tone === t.id ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface-2 text-muted hover:border-line-strong hover:text-fg']"
                @click="editing.tone = editing.tone === t.id ? '' : t.id"
              >
                <Icon :name="t.icon" class="size-3.5" aria-hidden="true" />{{ t.name }}
              </button>
            </div>
          </UiField>
          <p v-if="editing.tone && toneById(editing.tone)" class="rounded-xl border border-line bg-surface-2 p-3 text-[13px] leading-snug text-muted">
            {{ toneById(editing.tone)?.line }}
          </p>
          <UiField label="Id" hint="Lowercase letters, numbers and dashes. Can't change later.">
            <UiInput v-model="editing.id" :disabled="!editing.isNew" placeholder="scout" class="font-mono" />
          </UiField>
          <UiField label="Role" hint="What are they for? One short line shown on their card and in chat.">
            <UiInput v-model="editing.role" placeholder="Finds, verifies and cites" maxlength="80" />
          </UiField>
          <UiField label="Vibe" hint="A few words their prompt picks up on">
            <UiInput v-model="editing.theme" placeholder="curious, methodical, dry humour" />
          </UiField>
        </UiSection>

        <UiSection title="Personality" description="Their soul: how they think, speak and what they care about.">
          <div v-if="detailLoading" class="flex flex-col gap-2"><UiSkeleton class="h-4 w-32" /><UiSkeleton class="h-32" /></div>
          <UiField v-else label="Soul">
            <UiTextarea v-model="editing.soul" :rows="7" autoresize placeholder="You are Scout — you dig until the answer is solid…" />
          </UiField>
          <fieldset class="flex flex-col gap-1.5">
            <legend class="mb-1.5 text-sm font-medium text-fg">Starter prompts</legend>
            <div v-for="(s, i) in editing.starters" :key="i" class="flex items-center gap-2">
              <UiInput :model-value="s" :aria-label="`Starter prompt ${i + 1}`" placeholder="Compare the top three options for…" class="flex-1" @update:model-value="(v) => editing && (editing.starters[i] = String(v ?? ''))" />
              <UiIconButton icon="lucide:x" :label="`Remove starter prompt ${i + 1}`" size="sm" variant="ghost" @click="editing.starters.splice(i, 1)" />
            </div>
            <UiButton v-if="editing.starters.length < 4" variant="ghost" size="sm" icon="lucide:plus" class="self-start" @click="editing.starters.push('')">Add starter</UiButton>
            <p class="text-[13px] leading-snug text-faint">Up to 4. Shown on an empty chat with them.</p>
          </fieldset>
        </UiSection>

        <UiSection title="Model & tools" description="Leave empty to inherit the chat's model and normal tool access.">
          <UiField label="Model override" hint="Optional, e.g. anthropic/claude-haiku… or haiku">
            <UiInput v-model="editing.model" placeholder="inherit the chat model" class="font-mono" />
          </UiField>
          <div class="grid gap-4 sm:grid-cols-2">
            <UiField label="Allowed tools" hint="Comma-separated. Empty = all tools.">
              <UiInput v-model="editing.toolsAllow" placeholder="Read, Grep, web_search" class="font-mono" />
            </UiField>
            <UiField label="Denied tools" hint="Comma-separated, applied after allow.">
              <UiInput v-model="editing.toolsDeny" placeholder="exec, Write" class="font-mono" />
            </UiField>
          </div>
          <UiSwitch v-model="editing.delegateOnly" label="Delegate only" description="Restrict to delegation and session tools." />
          <UiField label="Connected apps" hint="MCP servers they can use.">
            <ConnectionPicker v-model:mode="editing.mcpMode" v-model:servers="editing.mcpServers" />
          </UiField>
          <div class="grid gap-4 sm:grid-cols-2">
            <UiField label="Sandbox">
              <UiSelect v-model="editing.sandboxMode" :options="[{ value: '', label: 'Use global setting' }, { value: 'off', label: 'Never sandbox' }, { value: 'all', label: 'Always sandbox' }, { value: 'non-main', label: 'Sandbox non-main' }]" />
            </UiField>
            <UiField label="Allowed skills" hint="Comma-separated. Empty = all skills.">
              <UiInput v-model="editing.skillsAllow" placeholder="web_search, research" class="font-mono" />
            </UiField>
          </div>
          <UiField label="Denied skills" hint="Comma-separated categories or names">
            <UiInput v-model="editing.skillsDeny" placeholder="gaming, social-media" class="font-mono" />
          </UiField>
        </UiSection>

        <UiSection title="Advanced">
          <UiButton variant="ghost" size="sm" :icon-right="editing.advanced ? 'lucide:chevron-up' : 'lucide:chevron-down'" @click="editing.advanced = !editing.advanced">
            {{ editing.advanced ? 'Hide raw TOML' : 'Edit raw TOML' }}
          </UiButton>
          <UiField
            v-if="editing.advanced"
            :label="editing.tomlGenerated ? 'Preset TOML · Generated from the form' : 'Preset TOML'"
            :hint="editing.tomlGenerated
              ? 'No preset file existed, so this mirrors the sheet. Review before saving.'
              : 'Loaded from this agent\'s preset. Only touch this if you know the preset format.'"
            :error="tomlError"
          >
            <div v-if="detailLoading" class="flex flex-col gap-2"><UiSkeleton class="h-4 w-40" /><UiSkeleton class="h-32" /></div>
            <UiTextarea v-else v-model="editing.toml" :rows="10" mono @input="editing.tomlDirty = true" />
          </UiField>
        </UiSection>

        <p v-if="formError" class="text-[13px] text-danger" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="editing = null">Cancel</UiButton>
        <UiButton v-if="!editing?.picking" variant="solid" type="submit" form="agent-form" :loading="saving">Save</UiButton>
      </template>
    </UiSheet>

    <!-- Local mode create / edit -->
    <UiSheet v-model:open="modeDraftOpen" :title="modeDraft?.isNew ? 'New local mode' : `Edit ${modeDraft?.name}`" description="A local preset. Stored in this browser; its prompt is merged into the crew member's soul when you save with it.">
      <form v-if="modeDraft" id="mode-form" class="flex flex-col gap-4" @submit.prevent="saveModeDraft">
        <div class="grid gap-4 sm:grid-cols-[1fr_5.5rem]">
          <UiField label="Name" required>
            <UiInput v-model="modeDraft.name" placeholder="Incident response" autofocus />
          </UiField>
          <UiField label="Emoji">
            <UiInput v-model="modeDraft.emoji" placeholder="🚨" maxlength="4" />
          </UiField>
        </div>
        <UiField label="Id" hint="Used to assign the mode. Can't change later.">
          <UiInput v-model="modeDraft.id" :disabled="!modeDraft.isNew" placeholder="incident" class="font-mono" />
        </UiField>
        <UiField label="Prompt" hint="Appended to the crew member's soul when you save them with this mode.">
          <UiTextarea v-model="modeDraft.prompt" :rows="6" autoresize placeholder="Prioritise impact, timeline, mitigation, rollback and clear status updates." />
        </UiField>
        <UiField label="Tool policy" hint="Modes are prompt overlays only: restrict tools with the crew member's own tools and skills fields." />
        <p v-if="modeError" class="text-[13px] text-danger" role="alert">{{ modeError }}</p>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="modeDraft = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="mode-form">Save mode</UiButton>
      </template>
    </UiSheet>

    <!-- Sub-agent preset create / edit -->
    <UiSheet v-model:open="presetOpen" :title="presetEditing?.isNew ? 'New sub-agent' : `Edit ${presetEditing?.name}`" description="A focused role for delegated work.">
      <form v-if="presetEditing" id="preset-form" class="flex flex-col gap-4" @submit.prevent="savePreset">
        <div class="grid gap-4 sm:grid-cols-[1fr_5.5rem]">
          <UiField label="Name" required>
            <UiInput v-model="presetEditing.name" placeholder="Research Specialist" autofocus />
          </UiField>
          <UiField label="Emoji">
            <UiInput v-model="presetEditing.emoji" placeholder="🔍" maxlength="4" />
          </UiField>
        </div>
        <UiField label="Id" hint="Lowercase letters, numbers and dashes. Can't change later.">
          <UiInput v-model="presetEditing.id" :disabled="!presetEditing.isNew" placeholder="researcher" class="font-mono" />
        </UiField>
        <UiField label="Vibe">
          <UiInput v-model="presetEditing.theme" placeholder="focused, skeptical, concise" />
        </UiField>
        <UiField label="Model override" hint="Optional">
          <UiInput v-model="presetEditing.model" placeholder="haiku" class="font-mono" />
        </UiField>
        <UiField label="System prompt">
          <UiTextarea v-model="presetEditing.systemPrompt" :rows="5" autoresize placeholder="Give this sub-agent a focused role and constraints…" />
        </UiField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UiField label="Allowed tools" hint="Comma-separated. Empty = all.">
            <UiInput v-model="presetEditing.toolsAllow" placeholder="Read, Glob, Grep" class="font-mono" />
          </UiField>
          <UiField label="Denied tools">
            <UiInput v-model="presetEditing.toolsDeny" placeholder="exec, Write" class="font-mono" />
          </UiField>
        </div>
        <UiSwitch v-model="presetEditing.delegateOnly" label="Delegate-only coordinator" description="Only delegation, session and task-list tools." />
        <UiSection title="Advanced">
          <UiButton variant="ghost" size="sm" :icon-right="presetEditing.advanced ? 'lucide:chevron-up' : 'lucide:chevron-down'" @click="presetEditing.advanced = !presetEditing.advanced">
            {{ presetEditing.advanced ? 'Hide raw TOML' : 'Edit raw TOML' }}
          </UiButton>
          <UiField v-if="presetEditing.advanced" label="Preset TOML" :hint="presetLoading ? 'Loading…' : 'Overrides the structured fields above.'">
            <UiTextarea v-model="presetEditing.toml" :rows="8" mono @input="presetEditing.tomlDirty = true" />
          </UiField>
        </UiSection>
        <p v-if="presetError" class="text-[13px] text-danger" role="alert">{{ presetError }}</p>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="presetEditing = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="preset-form" :loading="presetSaving">Save</UiButton>
      </template>
    </UiSheet>

    <!-- Agent chats -->
    <UiSheet v-model:open="sessionsOpen" :title="sessionAgent ? `${sessionAgent.name}'s chats` : 'Chats'" description="Conversations answered by this agent.">
      <div v-if="sessionAgent" class="flex flex-col gap-4">
        <div class="flex flex-wrap gap-2">
          <UiButton variant="solid" icon="lucide:message-circle-plus" :loading="busyAgent === sessionAgent.id" @click="startChat(sessionAgent)">New chat</UiButton>
          <UiButton icon="lucide:user-check" @click="useInCurrent(sessionAgent)">Use in this chat</UiButton>
        </div>
        <UiEmpty v-if="!agentSessions.length" icon="lucide:messages-square" title="No chats yet" text="Start one and it will appear here." />
        <UiCard v-else :padded="false" class="divide-y divide-line">
          <UiListItem
            v-for="s in agentSessions"
            :key="s.key"
            :title="s.title"
            :subtitle="s.preview || s.key"
            icon="lucide:message-circle"
            :to="`/c/${encodeURIComponent(s.key)}`"
          >
            <template #trailing><UiBadge :tone="s.replying ? 'success' : 'neutral'" :dot="s.replying">{{ s.replying ? 'Working…' : 'Idle' }}</UiBadge></template>
          </UiListItem>
        </UiCard>
      </div>
    </UiSheet>

    <!-- Preset config viewer -->
    <UiDialog v-model:open="viewPresetOpen" :title="viewingPreset?.name" description="Raw sub-agent preset." width="42rem">
      <UiCode v-if="viewingPreset" :code="viewingPreset.toml || '(no raw config)'" lang="toml" wrap max-height="24rem" />
      <template #footer><UiButton @click="viewingPreset = null">Close</UiButton></template>
    </UiDialog>

    <!-- Mode prompt viewer -->
    <UiDialog v-model:open="modeOpen" :title="viewingMode?.name" :description="viewingMode?.description" width="40rem">
      <UiCode v-if="viewingMode" :code="viewingMode.prompt || '(empty prompt)'" lang="text" wrap max-height="24rem" />
      <template #footer><UiButton @click="viewingMode = null">Close</UiButton></template>
    </UiDialog>

    <!-- Team create / edit -->
    <AgentsTeamSheet v-model:open="teamOpen" :team-id="teamEditId" @saved="tab = 'teams'" />
  </UiPage>
</template>
