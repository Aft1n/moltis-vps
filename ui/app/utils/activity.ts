// What the agent is doing right now, derived from the chat timeline (Arena side panel).
// Tool results are server-shaped and loosely typed, so every read here is defensive.
import type { ChatMessage, ChatToolCall } from '~/api/chat'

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
}

export interface BrowserElement {
  ref: string
  tag?: string
  text?: string
  placeholder?: string
}

export interface ActivityState {
  current: ActivityCurrent | null
  steps: ActivityStep[]
  screenshots: ActivityScreenshot[]
  browser: { elements: BrowserElement[] } | null
  updatedAt: number
}

const MAX_STEPS = 12
const MAX_SHOTS = 4
const MAX_ELEMENTS = 60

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

function screenshotsOf(tool: ChatToolCall, out: ActivityScreenshot[]) {
  const result = obj(tool.result)
  if (!result) return
  const shot = imageUrl(result.screenshot)
  if (shot) out.push({ url: shot, title: str(result.caption) || undefined })
  for (const item of arr(result.images)) {
    const o = obj(item)
    const url = imageUrl(typeof item === 'string' ? item : o?.url ?? o?.image_url ?? o?.src)
    if (url) out.push({ url, title: str(o?.name ?? o?.caption) || undefined })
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
  let browser: BrowserElement[] | null = null
  for (const m of tools) {
    screenshotsOf(m.tool as ChatToolCall, shots)
    // Tool messages carry resolved media URLs (what history persists).
    for (const img of m.images ?? []) {
      const url = imageUrl(img.url)
      if (url) shots.push({ url, title: img.name })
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
  const updatedAt = messages.at(-1)?.createdAt ?? 0

  return {
    current,
    steps,
    screenshots,
    browser: browser ? { elements: browser } : null,
    updatedAt,
  }
}
