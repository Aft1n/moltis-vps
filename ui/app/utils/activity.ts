// What the agent is doing right now, derived from the chat timeline (Canvas side panel).
// Tool results are server-shaped and loosely typed, so every read here is defensive.
import type { ChatMessage, ChatToolCall } from '~/api/chat'
import { parseGenUi, repairGenUiJson, splitGenUi, type GenBlock } from '~/utils/genui'

export type ActivityStatus = ChatToolCall['status']

export interface ActivityStep {
  id: string
  label: string
  status: ActivityStatus
  toolName: string
  startedAt: number
}

export interface ActivityCurrent {
  id: string
  name: string
  status: ActivityStatus
  label: string
  startedAt: number
}

export interface ActivityScreenshot {
  url: string
  title?: string
  at?: number
}

export interface BrowserElement {
  ref: string
  tag?: string
  text?: string
  placeholder?: string
}

export interface ActivitySource {
  url: string
  title?: string
  at?: number
}

export interface ActivityState {
  current: ActivityCurrent | null
  steps: ActivityStep[]
  screenshots: ActivityScreenshot[]
  sources: ActivitySource[]
  browser: { elements: BrowserElement[] } | null
  updatedAt: number
}

/** A generative-UI payload from a recent reply, shown as a reusable artifact. */
export interface SideArtifact {
  id: string
  blocks: GenBlock[]
  raw: string
  variant: 'native' | 'a2ui'
  at: number
}

const MAX_STEPS = 12
const MAX_SHOTS = 6
const MAX_ELEMENTS = 60
const MAX_SOURCES = 40
const MAX_ARTIFACTS = 2
/** Tools whose args/results can name a page the agent opened. */
const WEB_TOOL = /^(browser|web_search|web_fetch|fetch_url|read_url|open_url)/i

/** Friendly labels, mirroring ChatToolCard's map (that component is not exported). */
const FRIENDLY: Array<[RegExp, string]> = [
  [/^exec$|^process$|^bash|^shell/, 'Ran a command'],
  [/^web_search|search_web/, 'Searched the web'],
  [/^web_fetch|fetch_url/, 'Read a web page'],
  [/^browser/, 'Used the browser'],
  [/^memory_save|^memory_write|remember/, 'Saved to memory'],
  [/^memory_delete/, 'Forgot something'],
  [/^memory/, 'Checked memory'],
  [/^read_file|^read$/, 'Read a file'],
  [/^write_file|^edit|^patch|apply_patch/, 'Edited a file'],
  [/skill/, 'Worked on a skill'],
  [/^cron|schedule|routine/, 'Updated a routine'],
  [/^spawn_agent|^agent|delegate/, 'Asked a crew member'],
  [/^send_message|sessions_send|message/, 'Sent a message'],
  [/caldav|calendar/, 'Checked the calendar'],
  [/^location|^map|geo/, 'Looked up a place'],
  [/image|draw|generate/, 'Made an image'],
  [/webhook/, 'Used a webhook'],
  [/^mcp|connector/, 'Used a connected app'],
  [/nodes?_/, 'Used a device'],
]

export function toolLabel(name: string): string {
  const n = name || 'tool'
  const hit = FRIENDLY.find(([re]) => re.test(n))
  return hit?.[1] ?? `Used ${n.replace(/[_-]+/g, ' ')}`
}

const obj = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const str = (v: unknown): string =>
  typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** A usable image URL: data URI, app/remote path, or raw base64 from a live tool result. */
function imageUrl(v: unknown): string {
  const s = str(v)
  if (!s) return ''
  if (/^(data:|blob:|http:\/\/|https:\/\/|\/)/.test(s)) return s
  if (s.length > 64 && /^[A-Za-z0-9+/=_-]+$/.test(s)) return `data:image/png;base64,${s}`
  return ''
}

function normalizeElement(item: unknown): BrowserElement | null {
  const o = obj(item)
  if (!o) return null
  const ref = str(o.ref_ ?? o.ref ?? o.id ?? o.ref_id)
  if (!ref) return null
  const tag = str(o.tag ?? o.role) || undefined
  const text = str(o.text ?? o.label ?? o.name ?? o.value ?? o.aria_label) || undefined
  const placeholder = str(o.placeholder) || undefined
  return { ref, tag, text, placeholder }
}

/** `elements` / `refs` / `snapshot`: an array of {ref_, tag, text…}, or a ref-keyed map. */
function elementList(v: unknown): BrowserElement[] {
  if (Array.isArray(v)) {
    const out: BrowserElement[] = []
    for (const item of v) {
      const el = normalizeElement(item)
      if (el) out.push(el)
      if (out.length >= MAX_ELEMENTS) break
    }
    return out
  }
  const o = obj(v)
  if (!o) return []
  if (Array.isArray(o.elements)) return elementList(o.elements)
  const out: BrowserElement[] = []
  for (const [key, value] of Object.entries(o)) {
    const inner = obj(value)
    if (!inner) continue
    const el = normalizeElement({ ref_: key, ...inner })
    if (el) out.push(el)
    if (out.length >= MAX_ELEMENTS) break
  }
  return out
}

function browserOf(result: Record<string, unknown> | null): BrowserElement[] | null {
  if (!result) return null
  for (const key of ['elements', 'refs', 'snapshot']) {
    if (result[key] === undefined || result[key] === null) continue
    const list = elementList(result[key])
    if (list.length) return list
  }
  return null
}

/** Dedupe key: the same page with/without a trailing slash is one source. */
function pageKey(u: string): string {
  try {
    const x = new URL(u)
    return `${x.protocol}//${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, '')}${x.search}`
  } catch { return u }
}

function pushSource(out: ActivitySource[], url: unknown, title?: unknown, at?: number) {
  const u = str(url)
  if (!/^https?:\/\/\S+$/.test(u) || u.length > 2048) return
  let path = u
  try { path = new URL(u).pathname } catch { /* keep raw */ }
  if (/\.(png|jpe?g|gif|webp|svg|avif|ico|mp3|wav|mp4|webm|mov)$/i.test(path)) return // media, not a page
  out.push({ url: u, title: str(title) || undefined, at })
}

/** Find `{url, title}` pairs (or bare URLs) anywhere in a web tool's args/result. */
function linksIn(v: unknown, out: ActivitySource[], depth = 0, at?: number) {
  if (depth > 3 || out.length > 60) return
  if (typeof v === 'string') {
    for (const hit of v.match(/https?:\/\/[^\s)"'<>]+/g) ?? []) pushSource(out, hit, undefined, at)
    return
  }
  if (Array.isArray(v)) {
    for (const item of v) linksIn(item, out, depth + 1, at)
    return
  }
  const o = obj(v)
  if (!o) return
  const url = o.url ?? o.href ?? o.uri ?? o.link ?? o.current_url
  if (url) pushSource(out, url, o.title ?? o.name ?? o.label, at)
  for (const [key, value] of Object.entries(o)) {
    if (key === 'url' || key === 'href' || key === 'uri' || key === 'link' || key === 'current_url') continue
    // Media fields are artifacts, not pages the agent visited.
    if (/^(screenshot|thumb(?:nail)?|image|images|src|cover|avatar|og_image)$/i.test(key)) continue
    linksIn(value, out, depth + 1, at)
  }
}

function screenshotsOf(tool: ChatToolCall, out: ActivityScreenshot[], at?: number) {
  const result = obj(tool.result)
  if (!result) return
  const shot = imageUrl(result.screenshot)
  if (shot) out.push({ url: shot, title: str(result.caption) || undefined, at })
  for (const item of arr(result.images)) {
    const o = obj(item)
    const url = imageUrl(typeof item === 'string' ? item : o?.url ?? o?.image_url ?? o?.src)
    if (url) out.push({ url, title: str(o?.name ?? o?.caption) || undefined, at })
  }
}

/** Last 12 tool steps, last 4 screenshots and the newest browser element list. Never throws. */
export function deriveActivity(messages: ChatMessage[]): ActivityState {
  const tools = messages.filter((m) => m.role === 'tool' && m.tool)
  const stepOf = (m: ChatMessage) => {
    const tool = m.tool as ChatToolCall
    return {
      id: tool.id || m.id,
      label: tool.summary || toolLabel(tool.name),
      status: tool.status,
      toolName: tool.name,
      startedAt: m.createdAt,
    } satisfies ActivityStep
  }

  const steps = tools.slice(-MAX_STEPS).map(stepOf)
  const running = tools.findLast((m) => (m.tool as ChatToolCall).status === 'running')
  const current = running
    ? (() => {
        const s = stepOf(running)
        return { id: s.id, name: s.toolName, status: s.status, label: s.label, startedAt: s.startedAt } satisfies ActivityCurrent
      })()
    : null

  const shots: ActivityScreenshot[] = []
  const rawSources: ActivitySource[] = []
  let browser: BrowserElement[] | null = null
  for (const m of tools) {
    const tool = m.tool as ChatToolCall
    screenshotsOf(tool, shots, m.createdAt)
    // Tool messages carry resolved media URLs (what history persists).
    for (const img of m.images ?? []) {
      const url = imageUrl(img.url)
      if (url) shots.push({ url, title: img.name, at: m.createdAt })
    }
    if (WEB_TOOL.test(tool.name)) {
      linksIn(tool.args, rawSources, 1, m.createdAt)
      linksIn(tool.result, rawSources, 1, m.createdAt)
    }
  }
  for (let i = tools.length - 1; i >= 0 && !browser; i--) {
    const entry = tools[i]
    if (!entry) continue
    browser = browserOf(obj((entry.tool as ChatToolCall).result))
  }

  // Newest first, one entry per URL.
  const byUrl = new Map<string, ActivityScreenshot>()
  for (const s of shots) {
    byUrl.delete(s.url)
    byUrl.set(s.url, s)
  }
  const screenshots = Array.from(byUrl.values()).slice(-MAX_SHOTS).reverse()

  const withTitles = new Map<string, ActivitySource>()
  for (const s of rawSources) {
    const key = pageKey(s.url)
    const before = withTitles.get(key)
    withTitles.delete(key)
    withTitles.set(key, { url: s.url, title: s.title || before?.title, at: s.at ?? before?.at })
  }
  const sources = Array.from(withTitles.values()).slice(-MAX_SOURCES).reverse()
  const updatedAt = messages.at(-1)?.createdAt ?? 0

  return {
    current,
    steps,
    screenshots,
    sources,
    browser: browser ? { elements: browser } : null,
    updatedAt,
  }
}

/** The last generative-UI payloads in the reply thread, newest first. */
export function deriveArtifacts(messages: ChatMessage[]): SideArtifact[] {
  const out: SideArtifact[] = []
  for (let i = messages.length - 1; i >= 0 && out.length < MAX_ARTIFACTS; i--) {
    const m = messages[i]
    if (!m || m.role !== 'assistant' || !m.text) continue
    const segs = splitGenUi(m.text).filter((s) => s.kind === 'ui')
    for (let j = segs.length - 1; j >= 0 && out.length < MAX_ARTIFACTS; j--) {
      const seg = segs[j]!
      const blocks = parseGenUi(seg.text)
      if (!blocks.length) continue
      out.push({ id: `${m.id}:${j}`, blocks, raw: prettyJson(seg.text), variant: seg.lang === 'a2ui' ? 'a2ui' : 'native', at: m.createdAt })
    }
  }
  return out
}

function prettyJson(raw: string): string {
  for (const candidate of [raw, repairGenUiJson(raw)]) {
    try {
      return JSON.stringify(JSON.parse(candidate), null, 2)
    } catch { /* try repaired */ }
  }
  return raw.trim()
}
