// Routine destination resolution: Moltis cron jobs can target main/isolated/named only
// (named becomes session `cron:<name>`); this module records where a routine was created and
// turns cron runs into compact Launchpad summaries.
import { parseGenUi, splitGenUi } from './genui.ts'

export const ROUTINE_ORIGINS_KEY = 'moltis:routine-origins'
export const ROUTINE_PROMPTS_KEY = 'moltis:routine-prompts'
export const ROUTINE_DELIVERY_MARKER = '\n\nRoutine delivery (internal):'
export const ROUTINE_REPORT_PREFIX = 'Routine report: '

export type RoutineSessionTarget = 'main' | 'isolated' | { named: string }
export type TargetKind = 'main' | 'isolated' | 'named' | 'unknown'

export interface RoutineOrigin {
  originSessionKey: string
  routineName?: string
  targetSessionKey?: string | null
  /** Normalized start of the routine prompt, used to fold old systemEvent injections with no marker. */
  promptHead?: string
  /** Normalized full-prompt hash for matching legacy systemEvent injections. */
  promptHash?: string
  updatedAt?: number
}

export interface RoutinePromptInfo {
  kind: 'prompt' | 'report'
  routineName?: string
}

/** Historical prompt fingerprints per job so edits after a run do not stop older injected prompts from folding. */
export interface RoutinePromptSignature {
  name?: string
  head?: string
  hash?: string
}
export type RoutinePromptCache = Record<string, RoutinePromptSignature[]>

export type RoutineOriginMap = Record<string, RoutineOrigin>

export interface RoutineJobLike {
  id: string
  name?: string
  sessionTarget?: unknown
  payload?: { kind?: string; text?: string; message?: string; model?: string; deliver?: boolean; channel?: string; to?: string }
  state?: { lastStatus?: string; lastRunAtMs?: number; lastError?: string }
}

export interface RoutineRunLike {
  startedAtMs?: number
  finishedAtMs?: number
  status?: string
  durationMs?: number
  error?: string
  output?: string
  sessionKey?: string
  jobId?: string
}

export interface RoutineRunSummary {
  jobId: string
  name: string
  status: string
  startedAtMs: number
  durationMs?: number
  excerpt: string
  facts: string[]
  spark: number[] | null
  hasUi: boolean
  isMainTarget: boolean
  openSessionKey: string | null
  routineSessionKey: string | null
  originSessionKey: string | null
}

export interface RetargetPlan {
  sessionName: string
  sessionTarget: { named: string }
  payload: {
    kind: 'agentTurn'
    message: string
    model?: string
    deliver: boolean
    channel?: string
    to?: string
  }
  origin: RoutineOrigin
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function defaultStorage(): StorageLike | null {
  try { return globalThis.localStorage ?? null } catch { return null }
}

export function namedTarget(name: string): { named: string } {
  return { named: name }
}

export function namedTargetName(target: unknown): string | null {
  if (target && typeof target === 'object' && 'named' in target) {
    const n = target.named
    return typeof n === 'string' && n.trim() ? n.trim() : null
  }
  if (typeof target === 'string' && target.startsWith('named:')) return target.slice(6).trim() || null
  return null
}

export function targetKind(target: unknown): TargetKind {
  if (target === 'main') return 'main'
  if (target === 'isolated') return 'isolated'
  if (namedTargetName(target)) return 'named'
  return 'unknown'
}

/** Session key Moltis will use for this target (main -> main, named -> cron:<name>, isolated -> null). */
export function targetSessionKey(target: unknown): string | null {
  const kind = targetKind(target)
  if (kind === 'main') return 'main'
  if (kind === 'named') {
    const name = namedTargetName(target)
    return name ? `cron:${name}` : null
  }
  return null
}

export function targetLabel(target: unknown): string {
  const kind = targetKind(target)
  if (kind === 'main') return 'Launchpad'
  if (kind === 'isolated') return 'On its own'
  if (kind === 'named') {
    const name = namedTargetName(target)
    return name ? `Routine chat · ${name}` : 'Routine chat'
  }
  return typeof target === 'string' && target ? target : 'Unknown'
}

export function isMainRoutine(job: { sessionTarget?: unknown; payload?: { kind?: string } }): boolean {
  return targetKind(job.sessionTarget) === 'main' || job.payload?.kind === 'systemEvent'
}

export function isRoutineSessionKey(key: string): boolean {
  return key.startsWith('cron:')
}

export function isRoutineOriginSessionKey(key: string, storage: StorageLike | null = defaultStorage()): boolean {
  if (!key) return false
  return Object.values(readRoutineOrigins(storage)).some((o) => o.originSessionKey === key)
}

/** A chat event belongs to a routine when it is in a cron session, or an incoming message in a recorded origin chat. */
export function isRoutineActivity(key: string, incoming = false, storage: StorageLike | null = defaultStorage()): boolean {
  return isRoutineSessionKey(key) || (incoming && isRoutineOriginSessionKey(key, storage))
}

/** Older servers without named targets reject the object form; callers fall back to isolated. */
export function isUnsupportedTargetError(error: unknown): boolean {
  const text = typeof error === 'string' ? error : error instanceof Error ? error.message : ''
  return /unknown variant|expected one of|invalid type.*map/i.test(text)
}

export function routineSlug(name: string): string {
  const base = (name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32)
  return base || 'routine'
}

/** Unique-ish named session suffix: `routine-<slug>-<suffix>` -> Moltis session `cron:routine-...`. */
export function newRoutineSessionName(name: string, suffix = Math.random().toString(36).slice(2, 6)): string {
  const clean = (suffix || '').replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 6)
  return `routine-${routineSlug(name)}${clean ? `-${clean}` : ''}`
}

export function readRoutineOrigins(storage: StorageLike | null = defaultStorage()): RoutineOriginMap {
  if (!storage) return {}
  try {
    const raw: unknown = JSON.parse(storage.getItem(ROUTINE_ORIGINS_KEY) || '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: RoutineOriginMap = {}
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue
      const o = value as Partial<RoutineOrigin>
      if (typeof o.originSessionKey !== 'string') continue
      out[id] = {
        originSessionKey: o.originSessionKey,
        ...(typeof o.routineName === 'string' ? { routineName: o.routineName } : {}),
        ...(typeof o.targetSessionKey === 'string' || o.targetSessionKey === null ? { targetSessionKey: o.targetSessionKey } : {}),
        ...(typeof o.promptHead === 'string' ? { promptHead: o.promptHead } : {}),
        ...(typeof o.promptHash === 'string' ? { promptHash: o.promptHash } : {}),
        ...(typeof o.updatedAt === 'number' ? { updatedAt: o.updatedAt } : {}),
      }
    }
    return out
  } catch {
    return {}
  }
}

const originListeners = new Set<() => void>()

/** Re-render hook for views that derive folded routine prompts from localStorage metadata. */
export function onRoutineOriginsChange(fn: () => void): () => void {
  originListeners.add(fn)
  return () => { originListeners.delete(fn) }
}

export function writeRoutineOrigins(map: RoutineOriginMap, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return
  try {
    storage.setItem(ROUTINE_ORIGINS_KEY, JSON.stringify(map))
    for (const fn of originListeners) fn()
  } catch { /* private mode / quota */ }
}

export function readRoutinePromptCache(storage: StorageLike | null = defaultStorage()): RoutinePromptCache {
  if (!storage) return {}
  try {
    const raw: unknown = JSON.parse(storage.getItem(ROUTINE_PROMPTS_KEY) || '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: RoutinePromptCache = {}
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue
      const sigs: RoutinePromptSignature[] = []
      for (const item of value) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue
        const o = item as Partial<RoutinePromptSignature>
        if (typeof o.hash !== 'string' && typeof o.head !== 'string') continue
        sigs.push({
          ...(typeof o.name === 'string' ? { name: o.name } : {}),
          ...(typeof o.head === 'string' ? { head: o.head } : {}),
          ...(typeof o.hash === 'string' ? { hash: o.hash } : {}),
        })
      }
      if (sigs.length) out[id] = sigs
    }
    return out
  } catch {
    return {}
  }
}

export function writeRoutinePromptCache(cache: RoutinePromptCache, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return
  try {
    storage.setItem(ROUTINE_PROMPTS_KEY, JSON.stringify(cache))
    for (const fn of originListeners) fn()
  } catch { /* private mode / quota */ }
}

export function getRoutineOrigin(jobId: string, storage: StorageLike | null = defaultStorage()): RoutineOrigin | null {
  if (!jobId) return null
  return readRoutineOrigins(storage)[jobId] ?? null
}

export function setRoutineOrigin(jobId: string, origin: RoutineOrigin, storage: StorageLike | null = defaultStorage()): RoutineOriginMap {
  const map = readRoutineOrigins(storage)
  if (jobId) map[jobId] = { ...origin, updatedAt: origin.updatedAt ?? Date.now() }
  writeRoutineOrigins(map, storage)
  return map
}

export function removeRoutineOrigin(jobId: string, storage: StorageLike | null = defaultStorage()): RoutineOriginMap {
  const map = readRoutineOrigins(storage)
  delete map[jobId]
  writeRoutineOrigins(map, storage)
  return map
}

/** Only existing non-main, non-cron sessions can receive a sessions_send delivery. */
export function canDeliverToOrigin(originSessionKey: string | null | undefined): boolean {
  const key = (originSessionKey || '').trim()
  return !!key && key !== 'main' && !key.startsWith('cron:')
}

export function deliveryInstruction(originSessionKey: string): string {
  const key = originSessionKey.trim()
  return `${ROUTINE_DELIVERY_MARKER} REQUIRED FINAL STEP. Before you finish, call the sessions_send tool with key "${key}" and message "Routine report: <your complete final report>". Do not finish without calling sessions_send. If the call fails, say so explicitly in your final answer.`
}

/** Origin session key recorded in a job's routine-delivery instruction, if any. */
export function parseRoutineOriginFromPrompt(prompt: string | undefined): string | null {
  const text = prompt || ''
  const i = text.indexOf(ROUTINE_DELIVERY_MARKER)
  if (i < 0) return null
  const tail = text.slice(i + ROUTINE_DELIVERY_MARKER.length)
  const m = tail.match(/sessions_send tool with key\s+"([^"]+)"/i)
    || tail.match(/\bkey\s+"([^"]+)"/i)
    || tail.match(/\bkey:\s*"?([A-Za-z0-9:_-]+)/i)
  const key = m?.[1]?.trim() || ''
  return key || null
}

/** Normalized head of a routine prompt for folding old systemEvent injections that lack our marker. */
export function routinePromptHead(prompt: string | undefined): string {
  return stripOriginDelivery(prompt || '').replace(/\s+/g, ' ').trim().slice(0, 120)
}

function normalizedPromptText(prompt: string | undefined): string {
  const noFrom = (prompt || '').replace(/^\s*\[From:[^\]]+\]\s*/i, '')
  return stripOriginDelivery(noFrom).replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Stable FNV-1a hash of the normalized routine prompt (base text without our delivery marker). */
export function routinePromptHash(prompt: string | undefined): string {
  const text = normalizedPromptText(prompt)
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** Rebuild/refresh `moltis:routine-origins` from cron jobs so RPC-retargeted routines link to their origin chat. */
export function syncRoutineOriginsFromJobs(jobs: readonly RoutineJobLike[], storage: StorageLike | null = defaultStorage()): RoutineOriginMap {
  const map = readRoutineOrigins(storage)
  const cache = readRoutinePromptCache(storage)
  let changed = false
  let cacheChanged = false
  for (const job of jobs) {
    if (!job?.id) continue
    const prompt = job.payload?.message || job.payload?.text || ''
    const targetKindValue = targetKind(job.sessionTarget)
    const parsedOrigin = parseRoutineOriginFromPrompt(prompt)
    const promptHead = routinePromptHead(prompt)
    const promptHash = routinePromptHash(prompt)
    // Keep a signature history for every cron job (including edited prompts) so older injections fold.
    if (promptHead || promptHash) {
      const sigs = cache[job.id] ?? []
      const sig: RoutinePromptSignature = { ...(job.name ? { name: job.name } : {}), ...(promptHead ? { head: promptHead } : {}), ...(promptHash ? { hash: promptHash } : {}) }
      const same = sigs.some((s) => (s.hash || '') === (sig.hash || '') && (s.head || '') === (sig.head || '') && (s.name || '') === (sig.name || ''))
      if (!same) {
        cache[job.id] = [...sigs, sig].slice(-8)
        cacheChanged = true
      }
    }
    // Main systemEvent jobs have no origin instruction; keep a metadata entry (empty origin) for promptHead folding.
    if (!parsedOrigin && targetKindValue !== 'main') continue
    const originSessionKey = parsedOrigin || ''
    const targetSessionKeyValue = targetSessionKey(job.sessionTarget)
    const prev = map[job.id]
    if (prev?.originSessionKey === originSessionKey
      && prev.routineName === job.name
      && prev.targetSessionKey === targetSessionKeyValue
      && prev.promptHead === promptHead
      && prev.promptHash === promptHash) continue
    map[job.id] = {
      originSessionKey,
      ...(job.name ? { routineName: job.name } : {}),
      targetSessionKey: targetSessionKeyValue,
      ...(promptHead ? { promptHead } : {}),
      ...(promptHash ? { promptHash } : {}),
      updatedAt: Date.now(),
    }
    changed = true
  }
  if (cacheChanged) writeRoutinePromptCache(cache, storage)
  if (changed) writeRoutineOrigins(map, storage)
  return map
}

function matchOriginPrompt(text: string, origins: RoutineOrigin[], storage: StorageLike | null = defaultStorage()): RoutineOrigin | undefined {
  const normalized = normalizedPromptText(text)
  if (!normalized) return undefined
  const hash = routinePromptHash(text)
  const head = normalized.slice(0, 80)
  const matchesSig = (sig: { name?: string; head?: string; hash?: string }): RoutineOrigin | undefined => {
    if (sig.hash && sig.hash === hash) return { originSessionKey: '', routineName: sig.name }
    const storedHead = (sig.head || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 80)
    if (storedHead.length >= 24 && (normalized.startsWith(storedHead) || normalized.includes(storedHead) || head.startsWith(storedHead))) {
      return { originSessionKey: '', routineName: sig.name }
    }
    return undefined
  }
  for (const o of origins) {
    const hit = matchesSig({ name: o.routineName, head: o.promptHead, hash: o.promptHash })
    if (hit) return { ...hit, routineName: o.routineName || hit.routineName }
  }
  // Edited prompts: match any signature ever synced for a job.
  const cache = readRoutinePromptCache(storage)
  for (const sigs of Object.values(cache)) {
    for (const sig of sigs) {
      const hit = matchesSig(sig)
      if (hit) return hit
    }
  }
  return undefined
}

/** True when the text is a routine task prompt (legacy systemEvent or marked) rather than a report. */
export function isRoutinePromptText(text: string | undefined, storage: StorageLike | null = defaultStorage()): boolean {
  const raw = text || ''
  const trimmed = raw.trim()
  if (!trimmed) return false
  if (raw.includes('Routine delivery (internal)') || /sessions_send tool with key/i.test(raw)) return true
  if (/^Events occurred since your last check\./.test(trimmed)
    || /^\s*\[(?:cron|routine)[^\]]*\]/i.test(trimmed)
    || /\[cron:[^\]]+\]/.test(trimmed)
    || /Cron job fired \[cron:/i.test(trimmed)) return true
  return !!matchOriginPrompt(trimmed, Object.values(readRoutineOrigins(storage)), storage)
}

/** Sessions that a routine writes prompts into (hidden cron chats, or a recorded target key). */
export function isRoutineTargetSession(sessionKey: string, storage: StorageLike | null = defaultStorage()): boolean {
  if (isRoutineSessionKey(sessionKey)) return true
  return Object.values(readRoutineOrigins(storage)).some((o) => o.targetSessionKey === sessionKey)
}

/** Detect a cron-injected user message (task prompt or sessions_send report) that should be folded in chat. */
export function detectRoutinePrompt(text: string | undefined, sessionKey: string, storage: StorageLike | null = defaultStorage()): RoutinePromptInfo | null {
  const raw = text || ''
  const trimmed = raw.trim()
  if (!trimmed) return null
  const origins = Object.values(readRoutineOrigins(storage))
  const sessionName = () => origins.find((o) => o.targetSessionKey === sessionKey || o.originSessionKey === sessionKey)?.routineName
  const reportBody = trimmed.replace(/^\[From:[^\]]+\]\s*/i, '')
  if (reportBody.startsWith('Routine report:') || reportBody.startsWith(ROUTINE_REPORT_PREFIX.trim())) {
    return { kind: 'report', routineName: origins.find((o) => o.originSessionKey === sessionKey)?.routineName || sessionName() }
  }
  // sessions_send from a routine/agent into a recorded origin chat (older runs lacked the Routine report prefix).
  if (trimmed.startsWith('[From:') && origins.some((o) => o.originSessionKey === sessionKey)) {
    return { kind: 'report', routineName: origins.find((o) => o.originSessionKey === sessionKey)?.routineName }
  }
  const matched = matchOriginPrompt(trimmed, origins, storage)
  if (matched) return { kind: 'prompt', routineName: matched.routineName || sessionName() }
  if (isRoutinePromptText(trimmed, storage)) return { kind: 'prompt', routineName: sessionName() }
  // Hidden cron sessions only ever receive injected prompts/reports; fold long legacy prompts too.
  if (isRoutineSessionKey(sessionKey)) return { kind: 'prompt', routineName: sessionName() }
  return null
}

/** Re-derive folded-prompt flags (used when reading cached IndexedDB history and after origin sync). */
export function rederiveRoutinePrompts<T extends { role: string; text?: string; routinePrompt?: RoutinePromptInfo }>(messages: readonly T[], sessionKey: string, storage: StorageLike | null = defaultStorage()): T[] {
  const targetSession = isRoutineTargetSession(sessionKey, storage)
  let lastRole: string | undefined
  return messages.map((m) => {
    if (m.role !== 'user') {
      if (m.role === 'assistant') lastRole = 'assistant'
      else if (m.role !== 'tool') lastRole = m.role
      return m
    }
    let routine = detectRoutinePrompt(m.text, sessionKey, storage)
    // First user message of a run in a routine-targeted session is the routine prompt.
    if (!routine && targetSession && lastRole !== 'user') {
      routine = { kind: 'prompt', routineName: Object.values(readRoutineOrigins(storage)).find((o) => o.targetSessionKey === sessionKey || o.originSessionKey === sessionKey)?.routineName }
    }
    lastRole = 'user'
    if (routine) {
      if (m.routinePrompt?.kind === routine.kind && m.routinePrompt?.routineName === routine.routineName) return m
      return { ...m, routinePrompt: routine }
    }
    if (!m.routinePrompt) return m
    const copy = { ...m }
    delete copy.routinePrompt
    return copy
  })
}

export function stripOriginDelivery(prompt: string): string {
  const text = prompt || ''
  const i = text.indexOf(ROUTINE_DELIVERY_MARKER)
  return (i >= 0 ? text.slice(0, i) : text).trimEnd()
}

export function withOriginDelivery(prompt: string, originSessionKey?: string | null): string {
  const base = stripOriginDelivery(prompt)
  return canDeliverToOrigin(originSessionKey) ? `${base}${deliveryInstruction(originSessionKey!)}` : base
}

export function planRoutineCreation(input: {
  name: string
  prompt: string
  originSessionKey?: string | null
  sessionName?: string
  deliverToOrigin?: boolean
}): { sessionName: string; sessionTarget: { named: string }; message: string; origin: RoutineOrigin } {
  const sessionName = input.sessionName?.trim() || newRoutineSessionName(input.name)
  const originSessionKey = (input.originSessionKey || '').trim()
  const message = input.deliverToOrigin === false
    ? stripOriginDelivery(input.prompt)
    : withOriginDelivery(input.prompt, originSessionKey)
  return {
    sessionName,
    sessionTarget: namedTarget(sessionName),
    message,
    origin: {
      originSessionKey,
      routineName: input.name,
      targetSessionKey: `cron:${sessionName}`,
      promptHead: routinePromptHead(input.prompt),
      promptHash: routinePromptHash(input.prompt),
      updatedAt: Date.now(),
    },
  }
}

/** Patch plan for moving a routine off Launchpad or back to the chat that owns it. */
export function planRetarget(job: RoutineJobLike, originSessionKey: string, opts: { sessionName?: string; deliverToOrigin?: boolean } = {}): RetargetPlan {
  const payload = job.payload || {}
  const existing = payload.kind === 'agentTurn' ? (payload.message || payload.text || '') : (payload.text || payload.message || '')
  const base = stripOriginDelivery(existing || job.name || 'Routine')
  const sessionName = opts.sessionName?.trim() || namedTargetName(job.sessionTarget) || newRoutineSessionName(job.name || 'routine')
  const deliverToOrigin = opts.deliverToOrigin ?? true
  const message = deliverToOrigin ? withOriginDelivery(base, originSessionKey) : base
  const wasAgentTurn = payload.kind === 'agentTurn'
  const out: RetargetPlan['payload'] = {
    kind: 'agentTurn',
    message,
    deliver: wasAgentTurn ? payload.deliver === true : false,
  }
  if (wasAgentTurn && payload.model) out.model = payload.model
  if (wasAgentTurn && out.deliver) {
    if (payload.channel) out.channel = payload.channel
    if (payload.to) out.to = payload.to
  }
  return {
    sessionName,
    sessionTarget: namedTarget(sessionName),
    payload: out,
    origin: {
      originSessionKey,
      routineName: job.name,
      targetSessionKey: `cron:${sessionName}`,
      promptHead: routinePromptHead(base),
      promptHash: routinePromptHash(base),
      updatedAt: Date.now(),
    },
  }
}

function cleanFact(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 90)
}

function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function extractRoutineResult(output: string | undefined, storage: StorageLike | null = defaultStorage()): { facts: string[]; excerpt: string; spark: number[] | null; hasUi: boolean } {
  const raw = (output || '').trim()
  if (!raw || raw === 'system event injected' || isRoutinePromptText(raw, storage)) return { facts: [], excerpt: '', spark: null, hasUi: false }
  const text = raw.replace(/^\[From:[^\]]+\]\s*/i, '').trim()
  const facts: string[] = []
  const push = (fact: string) => {
    const clean = cleanFact(fact)
    if (clean && !facts.includes(clean) && facts.length < 3) facts.push(clean)
  }
  let spark: number[] | null = null
  const md: string[] = []
  for (const seg of splitGenUi(text)) {
    if (seg.kind !== 'ui') { if (seg.text) md.push(seg.text); continue }
    for (const b of parseGenUi(seg.text)) {
      if (b.type === 'stat') {
        if (b.label || b.value !== undefined) push(`${b.label || b.title || 'Stat'}: ${b.value ?? ''}`)
      } else if (b.type === 'kv') {
        for (const p of (b.pairs || []).slice(0, 2)) if (p?.k) push(`${p.k}: ${p.v ?? ''}`)
      } else if (b.type === 'table') {
        const rows = b.rows || []
        const cols = b.columns || []
        push(`${rows.length} row${rows.length === 1 ? '' : 's'}${cols.length ? ` · ${cols.length} cols` : ''}`)
      } else if (b.type === 'chart' || b.type === 'donut' || b.type === 'gauge') {
        if (b.title) push(b.title)
        if (!spark) {
          if (b.type === 'chart') {
            const vals = (b.series?.[0]?.values || []).filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).slice(-12)
            if (vals.length >= 2) spark = vals
          } else if (b.type === 'donut') {
            const vals = (b.segments || []).map((s) => s.value).filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).slice(0, 12)
            if (vals.length >= 2) spark = vals
          }
        }
      } else if (b.type === 'summary') {
        if ('headline' in b && typeof b.headline === 'string' && b.headline) push(b.headline)
        if ('points' in b && Array.isArray(b.points)) {
          for (const p of b.points.filter((x): x is string => typeof x === 'string').slice(0, 2)) push(p)
        }
      } else if (b.type === 'cards') {
        for (const c of (b.cards || []).slice(0, 2)) push(c?.title || c?.text || '')
      } else if (b.type === 'callout') {
        if (b.title || b.text) push(b.title || b.text || '')
      } else if (b.type === 'checklist') {
        const items = b.items || []
        const done = items.filter((i) => typeof i === 'object' && i?.done).length
        push(`${b.title || 'Checklist'}: ${done}/${items.length}`)
      } else if (b.type === 'progress') {
        push(`${b.title || 'Progress'}: ${b.percent ?? 0}%`)
      } else if (b.type === 'timeline') {
        const ev = b.events?.[0]
        if (ev?.title) push(ev.title)
      } else if (b.title || b.text) {
        push(b.title || b.text || '')
      }
    }
  }
  const hasUi = facts.length > 0 || spark !== null
  const plain = stripMarkdown(md.join(' '))
  const excerpt = plain.length > 200 ? `${plain.slice(0, 199).trimEnd()}…` : plain
  return { facts, excerpt, spark, hasUi }
}

export function summarizeRoutineRun(job: RoutineJobLike, run: RoutineRunLike, origin?: RoutineOrigin | null): RoutineRunSummary {
  const isMainTarget = isMainRoutine(job)
  const result = extractRoutineResult(run.output)
  const startedAtMs = run.startedAtMs ?? job.state?.lastRunAtMs ?? 0
  const routineSessionKey = targetSessionKey(job.sessionTarget)
    ?? (run.sessionKey?.startsWith('cron:') ? run.sessionKey : null)
  const originSessionKey = origin?.originSessionKey || null
  const originChat = originSessionKey && originSessionKey !== 'main' ? originSessionKey : null
  const fallbackRoutine = (run.sessionKey?.startsWith('cron:') ? run.sessionKey : null) || routineSessionKey
  const openSessionKey = originChat || (isMainTarget ? null : fallbackRoutine)
  return {
    jobId: job.id,
    name: job.name || origin?.routineName || 'Routine',
    status: run.status || job.state?.lastStatus || 'unknown',
    startedAtMs,
    durationMs: run.durationMs,
    excerpt: result.excerpt || (run.error ? cleanFact(run.error) : ''),
    facts: result.facts,
    spark: result.spark,
    hasUi: result.hasUi,
    isMainTarget,
    openSessionKey,
    routineSessionKey,
    originSessionKey,
  }
}
