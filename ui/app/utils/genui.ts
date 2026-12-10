// Generative UI block format for assistant replies.
// A reply may embed fenced blocks: ```ui {json}```, ```moltis-ui {json}``` or ```a2ui {json}```.
// We only ever render JSON through our own components (never raw HTML), so an agent can pick
// widgets but not inject markup or scripts.
export interface GenBlock {
  type: 'stat' | 'chart' | 'table' | 'checklist' | 'timeline' | 'cards' | 'progress' | 'kv' | 'callout' | 'gallery' | 'links' | 'html'
  title?: string
  // stat
  value?: string | number
  label?: string
  hint?: string
  trend?: number
  // chart
  kind?: 'line' | 'bar' | 'spark'
  series?: { label: string; values: (number | null)[]; color?: string }[]
  labels?: string[]
  unit?: string
  // table
  columns?: string[]
  rows?: (string | number | null)[][]
  // checklist
  items?: { text: string; done?: boolean; hint?: string }[]
  // timeline
  events?: { title: string; at?: string; text?: string; tone?: 'default' | 'success' | 'warning' | 'danger' }[]
  // cards
  cards?: { title: string; text?: string; icon?: string; to?: string }[]
  // progress
  percent?: number
  // kv
  pairs?: { k: string; v: string }[]
  // gallery / links
  images?: { url: string; name?: string }[]
  links?: { label: string; href: string; hint?: string }[]
  tone?: 'accent' | 'success' | 'warning' | 'danger' | 'neutral'
  text?: string
  // html artifact (only rendered when the user explicitly enabled it in Settings)
  html?: string
}

export interface GenUiSpec {
  blocks?: GenBlock[]
  // A2UI-style payloads are flattened into blocks when possible.
  components?: { id?: string; type?: string; props?: Record<string, unknown> }[]
  [k: string]: unknown
}

/** Languages whose fenced blocks we treat as generative UI, not code. */
export const GENUI_LANGS: Record<string, true> = { ui: true, 'moltis-ui': true, moltis_ui: true, genui: true, a2ui: true }

export interface GenSegment {
  kind: 'md' | 'ui'
  text: string // markdown text, or raw JSON for a ui segment
  lang?: string
}

/** Split assistant text into markdown and ui-fenced segments (fences stay out of the markdown renderer). */
export function splitGenUi(text: string): GenSegment[] {
  const out: GenSegment[] = []
  const re = /```([\w-]*)\n([\s\S]*?)(?:```|$)/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const [whole, lang = '', body = ''] = m
    const closed = whole.trimEnd().endsWith('```')
    if (!GENUI_LANGS[lang.toLowerCase()]) continue
    if (m.index > last) out.push({ kind: 'md', text: text.slice(last, m.index) })
    // While streaming, an unclosed ui block stays hidden: the components appear when complete.
    if (closed) out.push({ kind: 'ui', text: body, lang })
    last = m.index + whole.length
  }
  if (last < text.length) out.push({ kind: 'md', text: text.slice(last) })
  return out
}

type AnyBlock = Record<string, unknown>
const asArray = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

/** Parse a ui block body. Native `{blocks:[...]}` / `[...]`, or A2UI-ish `{components:[...]}`. */
export function parseGenUi(raw: string): GenBlock[] {
  let data: unknown
  try { data = JSON.parse(raw) } catch { return [] }
  if (Array.isArray(data)) return normalizeBlocks(data as AnyBlock[])
  const spec = data as GenUiSpec
  if (Array.isArray(spec.blocks)) return normalizeBlocks(spec.blocks as unknown as AnyBlock[])
  if (Array.isArray(spec.components)) {
    return normalizeBlocks(spec.components.map((c) => ({ type: c.type, ...(c.props ?? {}) })))
  }
  // A single component object.
  if (typeof (data as AnyBlock).type === 'string') return normalizeBlocks([data as AnyBlock])
  return []
}

const KNOWN: Record<string, true> = { stat: true, chart: true, table: true, checklist: true, timeline: true, cards: true, progress: true, kv: true, callout: true, gallery: true, links: true, html: true }
function normalizeBlocks(blocks: AnyBlock[]): GenBlock[] {
  const out: GenBlock[] = []
  for (const b of blocks.slice(0, 24)) {
    const type = String(b.type ?? '').toLowerCase()
    if (!KNOWN[type]) continue
    out.push({ ...(b as unknown as GenBlock), type: type as GenBlock['type'] })
  }
  return out
}
