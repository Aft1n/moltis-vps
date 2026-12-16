// Overview model for the side panel: everything a person keeping the panel open wants to know about THIS
// chat — what is happening now, what needs them, the plan, the turn-by-turn timeline, what was produced,
// a few vitals and the guide (focus, next steps, gaps). Pure derivation from the chat timeline;
// `deriveOverview` (below the types) never throws.
import type { ChatMessage } from '~/api/chat'
import { deriveActivity, deriveArtifacts, toolLabel } from '~/utils/activity'
import { messageProse, parseGenUi, splitGenUi, type GenBlock } from '~/utils/genui'
import { genBlockId } from '~/composables/useGenResolved'

export type NeedKind = 'approval' | 'browser' | 'card' | 'queued' | 'error'

/** Something that is waiting on the user right now. Ordered by urgency: approvals, browser handoffs, cards, errors, queued. */
export interface NeedItem {
  id: string
  kind: NeedKind
  title: string
  detail?: string
  /** Chat message to scroll to (the card, the failed reply, …). */
  msgId?: string
  /** approval: the exec approval request id. */
  requestId?: string
  /** card / browser: which open block is waiting on the user. */
  cardType?: 'confirm' | 'draft' | 'form' | 'poll' | 'choices' | 'browser'
  at: number
}

export interface OverviewNow {
  state: 'working' | 'thinking' | 'waiting' | 'idle'
  /** One short human sentence: "Searching the web", "Waiting for your answer", "Replied 3m ago". */
  label: string
  /** The running tool step, if any. */
  step?: { label: string; toolName: string; startedAt: number }
  /** When the current run began (first message after the last user prompt). */
  runStartedAt?: number
  /** Tool calls so far in the current run. */
  stepCount: number
  /** Agent persona id the run is attributed to. */
  agentId?: string
  /** Last assistant activity time, for "replied 3m ago". */
  lastAt?: number
}

export interface PlanItem { text: string; status: 'done' | 'current' | 'todo'; hint?: string }

/** The newest checklist / stepper / timeline block the assistant posted. */
export interface OverviewPlan {
  title: string
  items: PlanItem[]
  done: number
  total: number
  msgId: string
}

export interface TurnStep { id: string; label: string; toolName: string; status: 'running' | 'ok' | 'error' | 'rejected'; at: number; msgId: string; /** consecutive identical steps merged */ count: number }

/** One user prompt and everything the assistant did for it. */
export interface TurnGroup {
  id: string
  /** The user's message id (jump target). */
  msgId: string
  ask: string
  at: number
  steps: TurnStep[]
  /** First ~140 plain chars of the final reply, if it finished. */
  reply?: string
  replyMsgId?: string
  agentId?: string
  running: boolean
  failed: boolean
  durationMs?: number
}

export interface OverviewFile { path: string; name: string; action: 'read' | 'wrote' }
export interface OverviewSite { host: string; count: number }

export interface OverviewProduced {
  /** Newest-first image/screenshot/media urls (max 8) for the thumbnail strip. */
  thumbs: { url: string; title?: string }[]
  /** Total artifacts + media + screenshots (matches the Artifacts tab count semantics loosely). */
  total: number
  files: OverviewFile[]
  sites: OverviewSite[]
  /** Distinct hosts read in this chat (`sites` keeps only the top 6). */
  siteCount: number
}

export interface OverviewStats {
  turns: number
  replies: number
  toolCalls: number
  inputTokens: number
  outputTokens: number
  /** Sum of reported run durations (ms). */
  workMs: number
  /** First message time → last message time. */
  spanMs: number
}

/** What a guide line does when tapped. */
export type GuideAction =
  | { kind: 'send'; text: string }
  | { kind: 'tab'; tab: 'crew' | 'artifacts' | 'threads' | 'plans' }
  /** Compact the conversation to free context. */
  | { kind: 'compact' }
  /** Open the "This chat" setup (mode, project, agent). */
  | { kind: 'setup' }
  | { kind: 'link'; to: string }

/** One smart, specific next step for this chat. Ordered by usefulness; the UI shows at most 3. */
export interface Suggestion { id: string; label: string; icon: string; action: GuideAction }

/** Something quietly missing from this chat, with its fix. Only honest gaps; empty when all is fine. */
export interface Gap { id: string; label: string; detail: string; fix: string; action: GuideAction }

/** The last finished piece of work, in one breath. */
export interface Wrapup {
  ask: string
  reply: string
  msgId: string
  at: number
  durationMs?: number
  /** "2 images · 3 files changed", or ''. */
  made: string
}

export type FocusKind = 'needs' | 'working' | 'plan' | 'wrapup' | 'fresh' | 'idle'

export interface OverviewGuide {
  /** The single most important thing right now. */
  focus: FocusKind
  wrapup: Wrapup | null
  /** Empty while working or while something needs the user (one focal point at a time). */
  next: Suggestion[]
  gaps: Gap[]
}

export interface OverviewModel {
  needs: NeedItem[]
  now: OverviewNow
  plan: OverviewPlan | null
  /** Newest first. */
  turns: TurnGroup[]
  produced: OverviewProduced
  stats: OverviewStats
  guide: OverviewGuide
}

export interface OverviewInput {
  sessionKey: string
  messages: ChatMessage[]
  /** Live flags from the chat store. */
  status: { replying: boolean; thinking: boolean }
  /** Pending exec approvals for this chat (`chat.activeApprovals`). */
  approvals: { requestId: string; command: string; sessionKey?: string | null }[]
  /** Messages the user queued behind the current run (`chat.queue`). */
  queued: number
  /** Resolve who answered a message (`useCrew().attribute`). */
  agentAt: (createdAt: number) => string
  /** Has the user already answered this interactive card? (`useGenResolved().get(genBlockId(...)) != null`) */
  isResolved: (blockId: string) => boolean
  now?: number
  /** Optional chat setup facts; a guide rule that needs one it was not given stays silent. */
  projectId?: string | null
  /** Context window use, 0–100. */
  contextPercent?: number | null
  modeId?: string | null
  hasModes?: boolean
  routinesCount?: number
  /** The agent on this chat; `noTools` when it has no connected apps. */
  agent?: { name: string; noTools?: boolean } | null
}

const MAX_SUGGESTIONS = 6
const MEMORY_SAVE = /^memory_(save|write|store|add)|remember/i
const EMPTY_GUIDE: OverviewGuide = { focus: 'fresh', wrapup: null, next: [], gaps: [] }

function deriveGuide(
  input: OverviewInput,
  parts: { needs: NeedItem[]; now: OverviewNow; plan: OverviewPlan | null; turns: TurnGroup[]; stats: OverviewStats; lastItems: ChatMessage[]; messages: ChatMessage[]; sourceCount: number },
): OverviewGuide {
  const { needs, now, plan, turns, stats, lastItems, messages, sourceCount } = parts
  const busy = now.state === 'working' || now.state === 'thinking'
  const last = turns[0]
  const planOpen = !!plan && plan.done < plan.total
  const focus: FocusKind = needs.length ? 'needs' : busy ? 'working' : planOpen ? 'plan' : last?.reply ? 'wrapup' : turns.length ? 'idle' : 'fresh'

  let wrapup: Wrapup | null = null
  if (last?.reply && !last.running) {
    let images = 0
    const wrote = new Set<string>()
    for (const m of lastItems) {
      if (m.role === 'assistant') images += (m.images ?? []).length
      const action = m.role === 'tool' && m.tool ? FILE_TOOLS[m.tool.name] : undefined
      if (action === 'wrote') {
        const args = (m.tool!.args ?? {}) as Record<string, unknown>
        const p = args.file_path ?? args.path
        if (typeof p === 'string' && p.trim()) wrote.add(p.trim())
      }
    }
    const made = [
      images ? `${images} image${images === 1 ? '' : 's'}` : '',
      wrote.size ? `${wrote.size} file${wrote.size === 1 ? '' : 's'} changed` : '',
    ].filter(Boolean).join(' · ')
    wrapup = { ask: last.ask, reply: last.reply, msgId: last.replyMsgId || last.msgId, at: last.at, durationMs: last.durationMs, made }
  }

  const savedToMemory = messages.some((m) => m.role === 'tool' && !!m.tool && MEMORY_SAVE.test(m.tool.name || ''))
  const counts = new Map<string, number>()
  for (const t of turns) {
    // Same ask, roughly: lowercase words only, first 48 chars.
    const k = t.ask.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 48)
    if (k.length >= 8) counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const repeated = [...counts.values()].some((n) => n >= 2)
  const noProject = input.projectId !== undefined && !input.projectId
  const ctx = input.contextPercent ?? null
  const memoryWorthy = stats.turns >= 3 && stats.replies >= 2 && !savedToMemory

  const next: Suggestion[] = []
  if (!busy && !needs.length && turns.length) {
    const current = planOpen ? plan!.items.find((i) => i.status === 'current') ?? plan!.items.find((i) => i.status === 'todo') : undefined
    if (current) next.push({ id: 'plan', label: `Continue: ${clip(current.text, 60)}`, icon: 'lucide:play', action: { kind: 'send', text: `Continue with the next step: ${current.text}` } })
    const failed = last?.reply ? last.steps.findLast((s) => s.status === 'error') : undefined
    if (failed) next.push({ id: `retry:${failed.id}`, label: `Retry: ${clip(failed.label, 56)}`, icon: 'lucide:rotate-ccw', action: { kind: 'send', text: `"${failed.label}" failed earlier. Try it again.` } })
    if (ctx !== null && ctx >= 80) next.push({ id: 'compact', label: 'Summarise to free up context', icon: 'lucide:archive', action: { kind: 'compact' } })
    if (sourceCount >= 5 && !/\b(brief|summar)/i.test(last?.ask ?? '')) {
      next.push({ id: 'brief', label: 'Turn these sources into a brief', icon: 'lucide:file-text', action: { kind: 'send', text: 'Turn the sources you found in this chat into a short brief: key points, each with its source.' } })
    }
    if (repeated && input.routinesCount === 0) next.push({ id: 'routine', label: 'Make this a routine', icon: 'lucide:repeat', action: { kind: 'tab', tab: 'plans' } })
    if (noProject && stats.turns >= 5) next.push({ id: 'project', label: 'Group this in a project', icon: 'lucide:folder-plus', action: { kind: 'tab', tab: 'plans' } })
    if (memoryWorthy) next.push({ id: 'memory', label: 'Save the key points to memory', icon: 'lucide:brain', action: { kind: 'send', text: 'Save the key facts and decisions from this chat to memory.' } })
    if (input.hasModes && !input.modeId && stats.turns >= 6 && stats.toolCalls >= 15) next.push({ id: 'mode', label: 'Try a working mode', icon: 'lucide:layers', action: { kind: 'setup' } })
  }

  const gaps: Gap[] = []
  if (input.agent?.noTools) gaps.push({ id: 'tools', label: `${input.agent.name} has no connected apps`, detail: 'It can only answer from what it knows.', fix: 'Connect', action: { kind: 'link', to: '/tools' } })
  if (noProject && stats.turns >= 3) gaps.push({ id: 'project', label: 'Not in a project', detail: 'Files and notes stay scattered.', fix: 'Add', action: { kind: 'tab', tab: 'plans' } })
  if (memoryWorthy) gaps.push({ id: 'memory', label: 'Nothing saved to memory', detail: 'Next chat starts from scratch.', fix: 'Save', action: { kind: 'send', text: 'Save the key facts and decisions from this chat to memory.' } })
  if (repeated && input.routinesCount === 0) gaps.push({ id: 'routine', label: 'No routine for a repeated ask', detail: 'You asked this more than once.', fix: 'Schedule', action: { kind: 'tab', tab: 'plans' } })
  if (ctx !== null && ctx >= 80) gaps.push({ id: 'compact', label: `Context ${ctx}% full`, detail: 'Older details may be forgotten.', fix: 'Free up', action: { kind: 'compact' } })

  return { focus, wrapup, next: next.slice(0, MAX_SUGGESTIONS), gaps }
}

const MAX_TURNS = 40
const MAX_NEEDS = 6
const CARD_SCAN = 6
const PLAN_SCAN = 12
const CARD_TYPES: Record<string, true> = { confirm: true, draft: true, form: true, poll: true, choices: true }
const FILE_TOOLS: Record<string, OverviewFile['action']> = {
  Read: 'read', read_file: 'read', Write: 'wrote', write_file: 'wrote', Edit: 'wrote', MultiEdit: 'wrote', edit: 'wrote',
}

/** "42s", "3m 12s", "1h 4m". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

/** "just now", "3m ago", "2h ago", "4d ago". */
export function relTime(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** Reply text without ui fences, code and markdown marks, one line. */
function plain(text: string): string {
  const md = messageProse(text || '')
  return md
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_~`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function blocksOf(m: ChatMessage): GenBlock[] {
  if (m.role !== 'assistant' || !m.text) return []
  try {
    return splitGenUi(m.text).filter((s) => s.kind === 'ui').flatMap((s) => parseGenUi(s.text))
  } catch {
    return []
  }
}

const isFailure = (m: ChatMessage) => m.role === 'error' || !!m.error || !!m.failed

function stepsOf(items: ChatMessage[]): TurnStep[] {
  const out: TurnStep[] = []
  for (const m of items) {
    const tool = m.tool
    if (m.role !== 'tool' || !tool) continue
    const label = tool.summary || toolLabel(tool.name || '')
    const prev = out.at(-1)
    if (prev && prev.label === label && prev.status === tool.status) {
      prev.count++
      continue
    }
    out.push({ id: tool.id || m.id, label, toolName: tool.name || '', status: tool.status, at: m.createdAt, msgId: m.id, count: 1 })
  }
  return out
}

function buildTurn(user: ChatMessage, items: ChatMessage[], live: boolean, input: OverviewInput): TurnGroup {
  const steps = stepsOf(items)
  const assistants = items.filter((m) => m.role === 'assistant')
  const lastAssistant = assistants.at(-1)
  const reply = lastAssistant && !isFailure(lastAssistant) ? clip(plain(lastAssistant.text), 140) : ''
  const running = steps.some((s) => s.status === 'running') || (live && (input.status.replying || input.status.thinking))
  const lastItem = items.at(-1)
  const failed = !running && ((!!lastItem && isFailure(lastItem))
    || (steps.length > 0 && !reply && steps.every((s) => s.status === 'error' || s.status === 'rejected')))
  let durationMs: number | undefined
  if (!running && lastItem) {
    durationMs = lastAssistant?.usage?.durationMs || Math.max(0, lastItem.createdAt - user.createdAt) || undefined
  }
  const firstAssistant = assistants[0]
  let agentId: string | undefined
  if (firstAssistant) {
    try { agentId = input.agentAt(firstAssistant.createdAt) } catch { /* attribution is optional */ }
  }
  const ask = user.routinePrompt
    ? `${user.routinePrompt.kind === 'report' ? 'Routine report' : 'Routine ran'} · ${user.routinePrompt.routineName || 'Routine'}`
    : clip(plain(user.text), 280)
  return {
    id: user.id,
    msgId: user.id,
    ask,
    at: user.createdAt,
    steps,
    reply: reply || undefined,
    replyMsgId: reply ? lastAssistant?.id : undefined,
    agentId,
    running,
    failed,
    durationMs,
  }
}

function cardTitle(b: GenBlock): string {
  if (b.type === 'choices') return b.title || b.choices?.[0]?.title || 'Pick an option'
  return b.title || b.label || (b.type === 'confirm' ? 'Confirm' : b.type === 'poll' ? 'Answer the poll' : 'Fill this in')
}

function planOf(m: ChatMessage): OverviewPlan | null {
  for (const b of blocksOf(m)) {
    let items: PlanItem[] = []
    if (b.type === 'checklist') {
      const raw = (b.items ?? []).map((it) => {
        const o = typeof it === 'string' ? { text: it } : it
        return { text: String(o?.text || o?.label || '').trim(), done: !!o?.done, hint: o?.hint }
      })
      const current = raw.findIndex((it) => !it.done)
      items = raw.map((it, i) => ({ text: it.text, status: it.done ? 'done' : i === current ? 'current' : 'todo', hint: it.hint }))
    } else if (b.type === 'stepper') {
      items = (b.steps ?? []).map((s) => ({
        text: String(s?.label || '').trim(),
        status: s?.status === 'done' || s?.status === 'current' ? s.status : 'todo',
        hint: s?.hint,
      }))
    } else continue
    items = items.filter((it) => it.text)
    if (items.length < 2) continue
    return { title: b.title || 'Plan', items, done: items.filter((it) => it.status === 'done').length, total: items.length, msgId: m.id }
  }
  return null
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}

const EMPTY_STATS: OverviewStats = { turns: 0, replies: 0, toolCalls: 0, inputTokens: 0, outputTokens: 0, workMs: 0, spanMs: 0 }

/** The whole Overview board from the chat timeline. Pure; never throws. */
export function deriveOverview(input: OverviewInput): OverviewModel {
  const now = input.now ?? Date.now()
  const messages = (input.messages ?? []).filter(Boolean)
  try {
    // Turns: each prompt owns everything until the next prompt.
    const groups: { user: ChatMessage; items: ChatMessage[] }[] = []
    for (const m of messages) {
      if (m.role === 'user' && !m.compact) groups.push({ user: m, items: [] })
      else if (m.role !== 'notice' && !m.compact) groups.at(-1)?.items.push(m)
    }
    const turns: TurnGroup[] = []
    for (let i = groups.length - 1; i >= 0 && turns.length < MAX_TURNS; i--) {
      const g = groups[i]!
      try { turns.push(buildTurn(g.user, g.items, i === groups.length - 1, input)) } catch { /* skip a malformed turn */ }
    }

    // Needs, in urgency order.
    const needs: NeedItem[] = []
    const seen = new Set<string>()
    const need = (n: NeedItem) => { if (!seen.has(n.id)) { seen.add(n.id); needs.push(n) } }
    for (const a of input.approvals ?? []) {
      if (a.sessionKey && a.sessionKey !== input.sessionKey) continue
      need({ id: `approval:${a.requestId}`, kind: 'approval', title: 'Run this command?', detail: clip(String(a.command ?? '').trim(), 160), requestId: a.requestId, at: now })
    }
    const assistants = messages.filter((m) => m.role === 'assistant')
    const recent = assistants.slice(-CARD_SCAN).reverse().map((m) => ({ m, blocks: blocksOf(m) }))
    const resolvedOf = (id: string) => {
      try { return input.isResolved(id) } catch { return false } // treat as open
    }
    // A browser handoff is urgent: the agent is stuck until a person clears the page.
    for (const { m, blocks } of recent) {
      for (const b of blocks) {
        if (b.type !== 'browser' && b.type !== 'handoff') continue
        const id = genBlockId(input.sessionKey, b)
        if (resolvedOf(id)) continue
        const host = hostOf(String(b.url ?? '')) || String(b.site ?? '').trim().replace(/^www\./i, '') || String(b.title ?? '').trim() || 'this page'
        need({ id: `browser:${id}`, kind: 'browser', title: `Solve the check on ${host}`, detail: b.reason, msgId: m.id, cardType: 'browser', at: m.createdAt })
      }
    }
    for (const { m, blocks } of recent) {
      for (const b of blocks) {
        if (!CARD_TYPES[b.type]) continue
        const id = genBlockId(input.sessionKey, b)
        if (!resolvedOf(id)) need({ id: `card:${id}`, kind: 'card', title: cardTitle(b), cardType: b.type as NeedItem['cardType'], msgId: m.id, at: m.createdAt })
      }
    }
    const latest = groups.at(-1)
    const scope = latest ? latest.items : messages
    const lastReply = scope.findLast((m) => m.role === 'assistant' || m.role === 'error')
    if (lastReply && isFailure(lastReply)) {
      need({ id: `error:${lastReply.id}`, kind: 'error', title: 'That reply failed', detail: clip(lastReply.error?.detail || lastReply.error?.title || plain(lastReply.text), 160) || undefined, msgId: lastReply.id, at: lastReply.createdAt })
    }
    if (input.queued > 0) {
      need({ id: 'queued', kind: 'queued', title: `${input.queued} message${input.queued === 1 ? '' : 's'} waiting`, at: now })
    }
    needs.splice(MAX_NEEDS)

    // Now.
    const runTools = scope.filter((m) => m.role === 'tool' && m.tool)
    const runningMsg = runTools.findLast((m) => m.tool!.status === 'running')
    const lastAssistantMsg = assistants.at(-1)
    const firstAfter = latest?.items[0]
    let agentId = turns[0]?.agentId
    if (!agentId && lastAssistantMsg) {
      try { agentId = input.agentAt(lastAssistantMsg.createdAt) } catch { /* optional */ }
    }
    const base = { stepCount: runTools.length, agentId, lastAt: lastAssistantMsg?.createdAt }
    const busy = input.status.replying || input.status.thinking
    let nowModel: OverviewNow
    if (runningMsg) {
      const tool = runningMsg.tool!
      const label = tool.summary || toolLabel(tool.name || '')
      nowModel = { ...base, state: 'working', label, step: { label, toolName: tool.name || '', startedAt: runningMsg.createdAt }, runStartedAt: firstAfter?.createdAt ?? runningMsg.createdAt }
    } else if (busy) {
      const streaming = lastAssistantMsg?.streaming === true
      nowModel = { ...base, state: 'thinking', label: streaming ? 'Working…' : 'Processing…', runStartedAt: firstAfter?.createdAt ?? latest?.user.createdAt }
    } else if (needs.length) {
      nowModel = { ...base, state: 'waiting', label: 'Waiting for you' }
    } else {
      nowModel = { ...base, state: 'idle', label: lastAssistantMsg ? `Replied ${relTime(lastAssistantMsg.createdAt, now)}` : 'Ready' }
    }

    // Plan: newest checklist / stepper.
    let plan: OverviewPlan | null = null
    for (const m of assistants.slice(-PLAN_SCAN).reverse()) {
      plan = planOf(m)
      if (plan) break
    }

    // Produced.
    const activity = deriveActivity(messages)
    const shots: { url: string; title?: string; at: number }[] = activity.screenshots.map((s) => ({ url: s.url, title: s.title, at: s.at ?? 0 }))
    for (const m of assistants) for (const img of m.images ?? []) if (img?.url) shots.push({ url: img.url, title: img.name, at: m.createdAt })
    shots.sort((a, b) => b.at - a.at)
    const byUrl = new Map<string, { url: string; title?: string }>()
    for (const s of shots) if (!byUrl.has(s.url)) byUrl.set(s.url, { url: s.url, title: s.title })
    const files = new Map<string, OverviewFile>()
    for (let i = messages.length - 1; i >= 0; i--) {
      const tool = messages[i]!.tool
      const action = tool && messages[i]!.role === 'tool' ? FILE_TOOLS[tool.name] : undefined
      if (!action) continue
      const args = (tool!.args ?? {}) as Record<string, unknown>
      const raw = args.file_path ?? args.path
      const path = typeof raw === 'string' ? raw.trim() : ''
      if (!path) continue
      const prev = files.get(path)
      if (!prev) files.set(path, { path, name: path.split(/[\\/]/).filter(Boolean).at(-1) || path, action })
      else if (action === 'wrote') prev.action = 'wrote'
    }
    const hosts = new Map<string, number>()
    for (const s of activity.sources) {
      const host = hostOf(s.url)
      if (host) hosts.set(host, (hosts.get(host) ?? 0) + 1)
    }
    const produced: OverviewProduced = {
      thumbs: Array.from(byUrl.values()).slice(0, 8),
      total: byUrl.size + deriveArtifacts(messages).length,
      files: Array.from(files.values()).slice(0, 8),
      sites: Array.from(hosts, ([host, count]) => ({ host, count })).sort((a, b) => b.count - a.count).slice(0, 6),
      siteCount: hosts.size,
    }

    // Stats.
    const stats: OverviewStats = { ...EMPTY_STATS, turns: groups.length }
    for (const m of messages) {
      if (m.role === 'tool' && m.tool) stats.toolCalls++
      if (m.role === 'assistant' && m.text?.trim()) stats.replies++
      if (m.usage) {
        stats.inputTokens += Number(m.usage.input) || 0
        stats.outputTokens += Number(m.usage.output) || 0
        stats.workMs += Number(m.usage.durationMs) || 0
      }
    }
    if (messages.length > 1) stats.spanMs = Math.max(0, messages.at(-1)!.createdAt - messages[0]!.createdAt)

    let guide: OverviewGuide = { ...EMPTY_GUIDE }
    try {
      guide = deriveGuide(input, { needs, now: nowModel, plan, turns, stats, lastItems: latest?.items ?? [], messages, sourceCount: activity.sources.length })
    } catch { /* guidance is optional */ }
    return { needs, now: nowModel, plan, turns, produced, stats, guide }
  } catch {
    return {
      needs: [],
      now: { state: 'idle', label: 'Ready', stepCount: 0 },
      plan: null,
      turns: [],
      produced: { thumbs: [], total: 0, files: [], sites: [], siteCount: 0 },
      stats: { ...EMPTY_STATS },
      guide: { ...EMPTY_GUIDE },
    }
  }
}
