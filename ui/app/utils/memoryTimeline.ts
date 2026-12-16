// Memory timeline: pure parsing, serialisation and grouping for memories saved from chat.
// Stored as readable Markdown in a memory file (`memory/timeline.md`), newest first, grouped by day:
//   ## 2026-12-16
//   - The fact
//     [from chat: Chat title](/c/session%3Aabc) · 10:30

export interface MemorySourceChat {
  key: string
  title: string
}

export interface MemoryEntry {
  id: string
  text: string
  at: number
  chat?: MemorySourceChat
}

export interface MemoryDayGroup {
  key: string
  label: string
  entries: MemoryEntry[]
}

export const TIMELINE_HEADER = '# Memory timeline'
export const MAX_MEMORY_TEXT = 2000

function hash(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}

export function memoryEntryId(at: number, text: string): string {
  return `${at.toString(36)}-${hash(text.trim())}`
}

const pad2 = (n: number) => String(n).padStart(2, '0')

/** Local calendar day, YYYY-MM-DD. */
export function dayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function hhmm(ms: number): string {
  const d = new Date(ms)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function chatHref(key: string): string {
  return `/c/${encodeURIComponent(key)}`
}

function cleanTitle(title: string): string {
  return (title || 'Chat').replace(/[\r\n]+/g, ' ').replace(/[[\]]/g, ')').trim().slice(0, 80) || 'Chat'
}

/** Footer we write into memory: `[from chat: <title>](/c/<key>) · HH:MM` (time optional). */
export function formatProvenance(chat?: MemorySourceChat | null, at?: number): string {
  if (!chat?.key && !chat?.title) return ''
  const title = cleanTitle(chat.title || chat.key || 'Chat')
  const href = chatHref(chat.key || 'main')
  return `[from chat: ${title}](${href})${at ? ` · ${hhmm(at)}` : ''}`
}

export function formatMemoryEntry(entry: MemoryEntry): string {
  const lines = entry.text.trim().split(/\r?\n/)
  const out = [`- ${lines[0] ?? ''}`, ...lines.slice(1).map((l) => `  ${l}`)]
  if (entry.chat) {
    const prov = formatProvenance(entry.chat, entry.at)
    if (prov) out.push(`  ${prov}`)
  }
  return out.join('\n')
}

export function createMemoryEntry(input: { text: string; chat?: MemorySourceChat | null; at?: number }): MemoryEntry {
  const text = (input.text ?? '').replace(/\r\n/g, '\n').trim().slice(0, MAX_MEMORY_TEXT)
  const at = input.at ?? Date.now()
  const entry: MemoryEntry = { id: memoryEntryId(at, text), text, at }
  if (input.chat?.key || input.chat?.title) {
    entry.chat = { key: input.chat.key || 'main', title: cleanTitle(input.chat.title || input.chat.key || 'Chat') }
  }
  return entry
}

export function serializeMemoryTimeline(entries: MemoryEntry[]): string {
  const valid = entries.filter((e) => e.text.trim())
  const sorted = [...valid].sort((a, b) => b.at - a.at)
  const groups = new Map<string, MemoryEntry[]>()
  for (const e of sorted) {
    const key = dayKey(e.at)
    const list = groups.get(key)
    if (list) list.push(e)
    else groups.set(key, [e])
  }
  const parts: string[] = [TIMELINE_HEADER]
  for (const [key, list] of groups) {
    parts.push('', `## ${key}`, '')
    parts.push(list.map(formatMemoryEntry).join('\n\n'))
  }
  return `${parts.join('\n')}\n`
}

const FOOTER_RE = /^\[from chat:\s*([\s\S]+)\]\((\S+)\)(?:\s*·\s*(\d{1,2}:\d{2}))?\s*$/
const DAY_RE = /^##\s+(\d{4})-(\d{2})-(\d{2})\s*$/

function parseDay(day: string, time?: string): number {
  const [y = 2026, m = 1, d = 1] = day.split('-').map((n) => parseInt(n, 10))
  let hh = 12
  let mm = 0
  if (time) {
    const [h = 0, mi = 0] = time.split(':').map((n) => parseInt(n, 10))
    hh = h
    mm = mi
  }
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime()
}

export function parseMemoryTimeline(markdown: string | null | undefined): MemoryEntry[] {
  const lines = (markdown ?? '').replace(/\r\n/g, '\n').split('\n')
  const out: MemoryEntry[] = []
  let day = ''
  let current: { lines: string[]; footer?: string } | null = null
  const flush = () => {
    if (!current) return
    const body = current.lines.join('\n').trim()
    if (body) {
      let chat: MemorySourceChat | undefined
      let time: string | undefined
      if (current.footer) {
        const m = current.footer.match(FOOTER_RE)
        if (m) {
          const href = m[2] ?? ''
          const keyPart = href.startsWith('/c/') ? href.slice(3) : href
          let key = keyPart
          try { key = decodeURIComponent(keyPart) } catch { /* keep raw */ }
          chat = { key: key || 'main', title: m[1]!.trim() || 'Chat' }
          time = m[3]
        }
      }
      const at = day ? parseDay(day, time) : Date.parse(day || '') || Date.now()
      const baseId = memoryEntryId(at, body)
      let id = baseId
      let n = 2
      while (out.some((e) => e.id === id)) id = `${baseId}-${n++}`
      const entry: MemoryEntry = { id, text: body, at }
      if (chat) entry.chat = chat
      out.push(entry)
    }
    current = null
  }
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '')
    const dm = line.match(DAY_RE)
    if (dm) {
      flush()
      day = `${dm[1]}-${dm[2]}-${dm[3]}`
      continue
    }
    if (line.startsWith('- ')) {
      flush()
      current = { lines: [line.slice(2)] }
      continue
    }
    if (!current) continue
    if (line.startsWith('  ')) {
      const content = line.slice(2)
      if (FOOTER_RE.test(content.trim())) {
        current.footer = content.trim()
        continue
      }
      current.lines.push(content)
      continue
    }
    if (!line.trim()) continue
    flush()
  }
  flush()
  return out
}

export function addMemoryEntry(entries: MemoryEntry[], input: { text: string; chat?: MemorySourceChat | null; at?: number }): { entries: MemoryEntry[]; entry: MemoryEntry } {
  const entry = createMemoryEntry(input)
  return { entries: [entry, ...entries], entry }
}

export function updateMemoryEntry(entries: MemoryEntry[], id: string, text: string): { entries: MemoryEntry[]; entry: MemoryEntry } | null {
  const clean = text.replace(/\r\n/g, '\n').trim().slice(0, MAX_MEMORY_TEXT)
  if (!clean) return null
  const idx = entries.findIndex((e) => e.id === id)
  if (idx < 0) return null
  const entry: MemoryEntry = { ...entries[idx]!, text: clean }
  const next = entries.slice()
  next[idx] = entry
  return { entries: next, entry }
}

export function removeMemoryEntry(entries: MemoryEntry[], id: string): { entries: MemoryEntry[]; removed: MemoryEntry | null } {
  const idx = entries.findIndex((e) => e.id === id)
  if (idx < 0) return { entries, removed: null }
  const removed = entries[idx]!
  return { entries: entries.filter((e) => e.id !== id), removed }
}

export function restoreMemoryEntry(entries: MemoryEntry[], entry: MemoryEntry): MemoryEntry[] {
  if (entries.some((e) => e.id === entry.id)) return entries
  return [...entries, entry].sort((a, b) => b.at - a.at)
}

export function filterMemoryEntries(entries: MemoryEntry[], query: string): MemoryEntry[] {
  const q = (query ?? '').trim().toLowerCase()
  if (!q) return entries
  return entries.filter((e) => e.text.toLowerCase().includes(q) || (e.chat?.title ?? '').toLowerCase().includes(q))
}

export function groupMemoryEntries(entries: MemoryEntry[], now = Date.now()): MemoryDayGroup[] {
  const today = dayKey(now)
  const yesterday = dayKey(now - 86_400_000)
  const sorted = [...entries].sort((a, b) => b.at - a.at)
  const groups: MemoryDayGroup[] = []
  const byKey = new Map<string, MemoryDayGroup>()
  for (const e of sorted) {
    const key = dayKey(e.at)
    let g = byKey.get(key)
    if (!g) {
      const label = key === today ? 'Today' : key === yesterday ? 'Yesterday'
        : new Date(e.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
      g = { key, label, entries: [] }
      byKey.set(key, g)
      groups.push(g)
    }
    g.entries.push(e)
  }
  return groups
}
