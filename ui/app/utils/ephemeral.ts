// Disposable deep-dive threads opened from a text selection. They live only while their
// modal is open and are never added to the Canvas sidechat list or the chat cache.
import { messageProse } from './genui.ts'

export const EPHEMERAL_KEY = 'moltis:ephemeral-threads:v1'

export interface EphemeralThread {
  id: string
  title: string
  sourceSessionKey: string
  selection: string
  sourceExcerpt: string
  createdAt: number
}

let pruned = false

function read(): EphemeralThread[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(EPHEMERAL_KEY) || '[]')
    return Array.isArray(raw) ? (raw as EphemeralThread[]).filter((t) => t && typeof t.id === 'string') : []
  } catch { return [] }
}

function write(list: EphemeralThread[]) {
  try { localStorage.setItem(EPHEMERAL_KEY, JSON.stringify(list)) }
  catch { /* private mode / quota */ }
}

export function saveEphemeralThread(thread: EphemeralThread) {
  const list = read().filter((t) => t.id !== thread.id)
  list.push(thread)
  write(list)
}

export function removeEphemeralThread(id: string) {
  write(read().filter((t) => t.id !== id))
}

/** A reload must not resurrect a modal that is gone; run this once per page load. */
export function pruneEphemeralThreadsOnce() {
  if (pruned) return
  pruned = true
  try { localStorage.removeItem(EPHEMERAL_KEY) } catch { /* private mode */ }
}

// ── bounded recap + prompt ──
export interface EphemeralRecap { lines: string[]; turns: number }

/** Last visible user/assistant turns before `beforeIndex`, UI fences removed. */
export function buildRecap(messages: { role: string; text?: string; routinePrompt?: unknown }[], beforeIndex: number, max = 8): EphemeralRecap {
  const picked: { role: 'user' | 'assistant'; text: string }[] = []
  for (let i = beforeIndex - 1; i >= 0 && picked.length < max; i--) {
    const m = messages[i]
    if (!m || m.routinePrompt || (m.role !== 'user' && m.role !== 'assistant')) continue
    const text = messageProse(m.text || '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!text) continue
    picked.unshift({ role: m.role, text: text.slice(0, 600) })
  }
  return {
    lines: picked.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`),
    turns: picked.length,
  }
}

export interface EphemeralPromptInput {
  title?: string
  project?: string
  recap: string[]
  sourceExcerpt: string
  selection: string
  /** Overrides the default elaborate instruction (card detail lookups supply their own). */
  instruction?: string
}
export interface EphemeralPrompt {
  prompt: string
  recapLines: string[]
  turns: number
}
const INSTRUCTION = 'Elaborate on the selected passage using this conversation context. Do not invent facts.'
const MAX_SELECTION = 1200
const MAX_SOURCE = 3000
const MAX_RECAP = 2500
const MAX_TOTAL = 5000

function buildPrompt(o: { title?: string; project?: string; recap: string[]; sourceExcerpt: string; selection: string; instruction?: string }, recap: string[], source: string, selection: string) {
  const titleLine = recap.length && o.title ? `Chat: ${o.title}${o.project ? ` · Project: ${o.project}` : ''}` : ''
  return [
    titleLine,
    recap.length ? `Chat recap:\n${recap.join('\n')}` : '',
    `Source context:\n"""${source}"""`,
    `Selected excerpt:\n"""${selection}"""`,
    o.instruction || INSTRUCTION,
  ].filter(Boolean).join('\n\n')
}

/** Caps: recap 2500, source 3000, selection 1200, total 5000; oldest recap lines drop first. */
export function buildEphemeralPrompt(o: EphemeralPromptInput): EphemeralPrompt {
  const selection = o.selection.replace(/\s+/g, ' ').trim().slice(0, MAX_SELECTION)
  let source = o.sourceExcerpt.replace(/\s+/g, ' ').trim().slice(0, MAX_SOURCE)
  let recap = o.recap.slice()
  // recap cap: drop oldest lines
  while (recap.length && recap.join('\n').length > MAX_RECAP) recap.shift()
  let prompt = buildPrompt(o, recap, source, selection)
  while (prompt.length > MAX_TOTAL && recap.length) {
    recap.shift()
    prompt = buildPrompt(o, recap, source, selection)
  }
  while (prompt.length > MAX_TOTAL && source.length > 200) {
    source = source.slice(Math.min(200, source.length - 200))
    prompt = buildPrompt(o, recap, source, selection)
  }
  return { prompt, recapLines: recap, turns: recap.length }
}

// ── promotion into the saved Canvas sidechat store ──
export const BTW_KEY = 'moltis:btw-threads'

interface SavedMsg { role: 'user' | 'assistant'; text: string; at: number }
interface SavedThread {
  id: string
  serverKey?: string
  title: string
  createdAt: number
  updatedAt: number
  readAt: number
  messages: SavedMsg[]
  context?: { selection: string; excerpt?: string }
}

function readBtw(): SavedThread[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(BTW_KEY) || '[]')
    return Array.isArray(raw) ? (raw as SavedThread[]).filter((t) => t && typeof t.id === 'string' && Array.isArray(t.messages)) : []
  } catch { return [] }
}
function writeBtw(list: SavedThread[]) {
  try { localStorage.setItem(BTW_KEY, JSON.stringify(list.slice(-6))) } catch { /* private mode */ }
}

/** Promote one disposable elaboration into Canvas; returns the saved id. */
export function promoteEphemeralToSidechat(
  thread: EphemeralThread,
  messages: SavedMsg[],
  title?: string,
  serverKey?: string,
): string {
  const now = Date.now()
  const id = `t${now}${Math.random().toString(36).slice(2, 6)}`
  const saved: SavedThread = {
    id,
    ...(serverKey ? { serverKey } : {}),
    title: (title || thread.title || 'Elaboration').slice(0, 40),
    createdAt: now,
    updatedAt: now,
    readAt: 0,
    messages: messages.map((m) => ({ role: m.role, text: m.text, at: m.at })),
    context: { selection: thread.selection, excerpt: thread.sourceExcerpt },
  }
  const list = readBtw().filter((t) => t.id !== id)
  list.push(saved)
  writeBtw(list)
  try { window.dispatchEvent(new CustomEvent('moltis:sidechat-saved', { detail: { id } })) } catch { /* SSR */ }
  return id
}

// ── opt-in sidechat sync ──
export const BTW_SYNC_KEY = 'moltis:btw-sync'
export const SIDECHAT_PREFIX = '↳ btw · '
export function sidechatSyncEnabled(): boolean {
  try { return localStorage.getItem(BTW_SYNC_KEY) === '1' } catch { return false }
}
export function setSidechatSync(enabled: boolean) {
  try { localStorage.setItem(BTW_SYNC_KEY, enabled ? '1' : '0') } catch { /* private mode */ }
  try { window.dispatchEvent(new CustomEvent('moltis:btw-sync-changed', { detail: { enabled } })) } catch { /* SSR */ }
}
