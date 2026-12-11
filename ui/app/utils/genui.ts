// Generative UI block format for assistant replies.
// A reply may embed fenced blocks: ```ui {json}```, ```moltis-ui {json}``` or ```a2ui {json}```.
// We only ever render JSON through our own components (never raw HTML), so an agent can pick
// widgets but not inject markup or scripts.
//
// Supported Google A2UI subset (v0.8 envelope plus v0.9 aliases):
//   { beginRendering: { root }, surfaceUpdate: { components: [...] }, dataModelUpdate: { contents: [...] } }
//   (also createSurface / updateComponents / updateDataModel, or a bare { components: [...] } list)
//   components: Card, Column, Row, List, Text, Button, Image, Divider, CheckBox, TextField, Chart.
//   values: { literalString | literalNumber | literalBoolean | literalArray } and { path: "/a/b" }
//   resolved against the data model (contents entries with valueString/valueNumber/valueBoolean/valueMap).
// Mapping: Card/Column/Row -> cards or kv (titled rows), Text series -> checklist (leading ✓/• marks done),
//   lone short Text -> callout, Button with a URL -> links, Image -> gallery, CheckBox -> checklist item,
//   numeric data arrays under a chart-ish title -> chart. Depth ≤ 6, blocks ≤ 24, unknown components are
//   skipped and the parser never throws.
import { jsonrepair } from 'jsonrepair'

export interface GenBlock {
  type: 'stat' | 'chart' | 'table' | 'checklist' | 'timeline' | 'cards' | 'progress' | 'kv' | 'callout' | 'gallery' | 'links' | 'html'
    | 'actions' | 'choices' | 'gauge' | 'donut' | 'heatmap' | 'kanban' | 'quote' | 'audio' | 'diff' | 'map' | 'embed'
    | 'flow' | 'funnel' | 'treemap' | 'radar' | 'scatter' | 'waterfall' | 'bullet' | 'tree' | 'stepper' | 'comparison'
    | 'summary' | 'gantt' | 'matrix' | 'sessions' | 'browser' | 'handoff'
  title?: string
  // stat
  value?: string | number
  label?: string
  hint?: string
  trend?: number
  // chart
  kind?: 'line' | 'bar' | 'spark' | 'area' | 'stacked-bar'
  series?: { label: string; values?: (number | null)[]; color?: string; points?: { x: number; y: number }[] }[]
  labels?: string[]
  unit?: string
  // table
  columns?: (string | { title: string; items?: string[]; cards?: string[] })[]
  rows?: (string | number | null)[][]
  // checklist
  items?: { text?: string; done?: boolean; hint?: string; label?: string; value?: number; x?: number; y?: number }[]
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
  // interactive: chips and choice cards that send a message when clicked
  actions?: { label: string; send?: string; icon?: string; tone?: string }[]
  choices?: { title: string; text?: string; send?: string; icon?: string }[]
  // expressive visuals
  segments?: { label: string; value: number; color?: string }[] // donut
  min?: number
  max?: number
  goal?: number
  cells?: { day: string; week: number; value: number | null }[] // heatmap
  items2?: string[] // unused
  by?: string // quote attribution
  src?: string // audio url
  diff?: string // unified diff text
  klat?: number
  klon?: number
  zoom?: number
  lat?: number
  lon?: number
  embed?: string
  tone?: 'accent' | 'success' | 'warning' | 'danger' | 'neutral'
  text?: string
  // structured visuals (all data-only; renderers read these collections defensively)
  nodes?: { id: string; label: string; kind?: string }[] // flow
  edges?: { from: string; to: string; label?: string }[] // flow
  stages?: { label: string; value: number }[] // funnel
  axes?: { label: string; value: number; max?: number }[] // radar
  steps?: { label: string; value?: number; kind?: 'start' | 'delta' | 'total'; status?: 'done' | 'current' | 'todo'; hint?: string }[] // waterfall / stepper
  target?: number // bullet
  root?: GenTreeNode // tree
  left?: { title: string; points?: string[] } // comparison
  right?: { title: string; points?: string[] } // comparison
  verdict?: string // comparison
  headline?: string // summary
  points?: string[] // summary / comparison sides use nested points
  tasks?: { label: string; start: number | string; end: number | string }[] // gantt
  xAxis?: string // matrix
  yAxis?: string // matrix
  // session picker: propose existing conversations instead of guessing which one to use
  description?: string
  query?: string
  limit?: number
  keys?: string[]
  // browser handoff: the agent's headless page hit a bot wall (alias: handoff)
  url?: string
  reason?: string
  site?: string
  // html artifact (only rendered when the user explicitly enabled it in Settings)
  html?: string
}

export interface GenTreeNode {
  label: string
  children?: GenTreeNode[]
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
  kind: 'md' | 'ui' | 'ui-loading'
  /** markdown text, raw JSON for a ui segment, or the partial fence while it is still arriving */
  text: string
  lang?: string
}

/** A trailing opener that has no closing fence: english, partial language token or partial body. */
function partialFence(tail: string, streaming: boolean): number {
  const idx = tail.lastIndexOf('```')
  if (idx < 0 || (idx > 0 && tail[idx - 1] !== '\n')) return -1
  const rest = tail.slice(idx + 3)
  const nl = rest.indexOf('\n')
  const token = (nl >= 0 ? rest.slice(0, nl) : rest).replace(/\s+/g, '').toLowerCase()
  const uiToken = token === ''
    ? streaming // a bare ``` while streaming may still become a ui fence
    : Object.keys(GENUI_LANGS).some((lang) => lang.startsWith(token))
  if (nl < 0) return uiToken ? idx : -1
  const body = rest.slice(nl + 1)
  // Anyunclosed fence whose body starts as JSON may be a ui block: never expose the payload.
  return uiToken || /^\s*[\[{]/.test(body) ? idx : -1
}

/** Split assistant text into markdown and ui-fenced segments (fences stay out of the markdown renderer). */
export function splitGenUi(text: string, opts: { streaming?: boolean } = {}): GenSegment[] {
  const out: GenSegment[] = []
  const re = /```([\w-]*)\n([\s\S]*?)(?:```|$)/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const [whole, lang = '', body = ''] = m
    const closed = whole.trimEnd().endsWith('```')
    const isUi = !!GENUI_LANGS[lang.toLowerCase()]
    const looksJson = /^\s*[\[{]/.test(body)
    if (m.index > last) out.push({ kind: 'md', text: text.slice(last, m.index) })
    if (isUi) out.push(closed ? { kind: 'ui', text: body, lang } : { kind: 'ui-loading', text: body, lang })
    else if (closed) out.push({ kind: 'md', text: whole }) // a real code fence renders as code
    else if (looksJson) out.push({ kind: 'ui-loading', text: body, lang }) // may be UI: hide the payload
    else out.push({ kind: 'md', text: whole })
    last = m.index + whole.length
  }
  const tail = text.slice(last)
  if (tail) {
    const cut = partialFence(tail, !!opts.streaming)
    if (cut >= 0) {
      if (cut > 0) out.push({ kind: 'md', text: tail.slice(0, cut) })
      out.push({ kind: 'ui-loading', text: tail.slice(cut) })
    } else {
      out.push({ kind: 'md', text: tail })
    }
  }
  return out
}

type AnyBlock = Record<string, unknown>
const asArray = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
const obj = (v: unknown): AnyBlock | undefined =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as AnyBlock) : undefined
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

/** Parse a ui block body. Native `{blocks:[...]}` / `[...]`, or A2UI-ish `{components:[...]}`. */
export function parseGenUi(raw: string): GenBlock[] {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    // Models emit valid-looking JSON with a stray `] }`, trailing comma or smart quotes.
    // Repair the text, then re-validate; the allowlist below still decides what can render.
    try { data = JSON.parse(jsonrepair(raw)) } catch { return [] }
  }
  try {
    if (Array.isArray(data)) {
      // A2UI streams arrive as a list of envelope messages; anything else is a native block list.
      if (data.some(isEnvelope)) return renderEnvelopes(data)
      return normalizeBlocks(data as AnyBlock[])
    }
    const spec = obj(data)
    if (!spec) return []
    if (isEnvelope(spec)) return renderEnvelopes([spec])
    if (Array.isArray(spec.blocks)) return normalizeBlocks(spec.blocks as unknown as AnyBlock[])
    if (Array.isArray(spec.components)) {
      const comps = spec.components
      // A2UI surface list: wrappers carry `component`; the lite path carries `type`/`props`.
      if (comps.some((c) => obj(c)?.component !== undefined)) {
        return renderA2ui(comps, str(obj(spec.beginRendering)?.root), {})
      }
      return normalizeBlocks(comps.map((c) => {
        const o = obj(c) ?? {}
        return { type: o.type, ...(obj(o.props) ?? {}) }
      }))
    }
    // A single component object.
    if (typeof spec.type === 'string') return normalizeBlocks([spec])
    return []
  } catch {
    return []
  }
}

const KNOWN: Record<string, true> = { flow: true, funnel: true, treemap: true, radar: true, scatter: true, waterfall: true, bullet: true, tree: true, stepper: true, comparison: true, summary: true, gantt: true, matrix: true, sessions: true, stat: true, chart: true, table: true, checklist: true, timeline: true, cards: true, progress: true, kv: true, callout: true, gallery: true, links: true, html: true, actions: true, choices: true, gauge: true, donut: true, heatmap: true, kanban: true, quote: true, audio: true, diff: true, map: true, embed: true, browser: true, handoff: true }
/** Cheap numeric coercion: accepts 60.1, "60.1" and " 60.1 "; anything else is undefined. */
function finite(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : undefined
  }
  return undefined
}
/** First present alias key, so a wrong field spelling still renders. */
function alias(o: AnyBlock, keys: string[]): unknown {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]
  return undefined
}
const list = (v: unknown): AnyBlock[] | undefined => (Array.isArray(v) ? (v as AnyBlock[]) : undefined)
function entries(v: unknown): AnyBlock[] | undefined {
  const arr = list(v)
  return arr?.map((r) => obj(r) ?? {})
}

/** Canonicalize the field spellings models actually emit (latitude/longitude, headers/data, items/tasks…). */
function normalizeBlock(b: AnyBlock, type: GenBlock['type']): AnyBlock {
  const o: AnyBlock = { ...b }
  switch (type) {
    case 'map': {
      const lat = finite(alias(b, ['lat', 'latitude', 'y', 'klat']))
      const lon = finite(alias(b, ['lon', 'lng', 'longitude', 'x', 'klon']))
      if (lat !== undefined) o.lat = lat
      if (lon !== undefined) o.lon = lon
      const zoom = finite(b.zoom)
      if (zoom !== undefined) o.zoom = zoom
      break
    }
    case 'gallery': {
      const imgs = entries(alias(b, ['images', 'items', 'photos']))
      if (imgs) {
        o.images = imgs
          .map((im, i) => ({
            url: str(im.url ?? im.src ?? im.href),
            name: str(im.name ?? im.title ?? im.caption) || `Image ${i + 1}`,
          }))
          .filter((im) => im.url)
      }
      break
    }
    case 'cards': {
      const cards = entries(alias(b, ['cards', 'items']))
      if (cards) o.cards = cards.filter((c) => str(c.title)).map((c) => ({ ...c, title: str(c.title) }))
      break
    }
    case 'checklist': {
      const items = entries(alias(b, ['items', 'steps', 'tasks']))
      if (items) o.items = items.map((it) => ({ ...it, text: str(it.text ?? it.label ?? it.title) }))
      break
    }
    case 'table': {
      const cols = list(alias(b, ['columns', 'headers']))
      const rows = list(alias(b, ['rows', 'data']))
      if (cols) o.columns = cols
      if (rows) o.rows = rows
      break
    }
    case 'chart': {
      const series = entries(alias(b, ['series', 'datasets'])) ?? list(b.series)
      if (series) {
        o.series = series.map((s) => {
          const vals: unknown[] = Array.isArray(s.values) ? s.values : Array.isArray(s.data) ? s.data : []
          return { ...s, label: str(s.label ?? s.name), values: vals.map((v) => (v === null ? null : finite(v) ?? 0)) }
        })
      }
      break
    }
    case 'progress': {
      const pct = finite(alias(b, ['percent', 'value']))
      if (pct !== undefined) o.percent = pct
      break
    }
    case 'stat': {
      const v = alias(b, ['value', 'number'])
      if (v !== undefined) o.value = typeof v === 'string' || typeof v === 'number' ? v : str(v)
      break
    }
    case 'sessions': {
      const q = alias(b, ['query', 'search', 'topic'])
      if (q !== undefined) o.query = str(q)
      // `keys` is canonical; `items: [{key|id}]` is the alias models use.
      const keyList: unknown[] = list(b.keys) ?? entries(alias(b, ['items', 'sessions']))?.map((it) => it.key ?? it.id) ?? []
      if (keyList.length) o.keys = keyList.map((k) => str(k)).filter(Boolean).slice(0, 8)
      const limit = finite(b.limit)
      if (limit !== undefined) o.limit = Math.min(Math.max(1, limit), 8)
      break
    }
    default:
      break
  }
  return o
}

function normalizeBlocks(blocks: AnyBlock[]): GenBlock[] {
  const out: GenBlock[] = []
  for (const b of blocks.slice(0, 24)) {
    let type = String(b.type ?? '').toLowerCase()
    // `{type:'items', items:[{key|id}]}` is a session picker in the wild.
    if (type === 'items' && entries(b.items)?.some((it) => it.key !== undefined || it.id !== undefined)) type = 'sessions'
    // `handoff` is the agent-friendly alias for the browser card.
    if (type === 'handoff') type = 'browser'
    if (!KNOWN[type]) continue
    out.push({ ...(normalizeBlock(b, type as GenBlock['type']) as unknown as GenBlock), type: type as GenBlock['type'] })
  }
  return out
}

// ── A2UI adapter ────────────────────────────────────────────────────────────
// shortcut: A2UI streams are treated as one surface (last components win) and `template` lists expand
// only once; upgrade if agents start sending multi-surface or per-item data-bound lists.

const KIND_BY_KEY: Record<string, string> = {
  card: 'Card', column: 'Column', row: 'Row', list: 'List', tabs: 'Tabs', modal: 'Modal',
  text: 'Text', button: 'Button', image: 'Image', divider: 'Divider', checkbox: 'CheckBox',
  textfield: 'TextField', chart: 'Chart', slider: 'Slider', icon: 'Icon',
}
const CONTAINER: Record<string, true> = { Card: true, Column: true, Row: true, List: true, Tabs: true, Modal: true }
const HEADING_RE = /^h[1-6]$|heading|title/i
const ENVELOPE_KEYS = ['surfaceUpdate', 'beginRendering', 'dataModelUpdate', 'updateComponents', 'updateDataModel', 'createSurface'] as const

interface A2Node { id: string; kind: string; props: AnyBlock; kids: A2Node[] }
interface TextRow { text: string; done?: boolean }
interface Pair { k: string; v: string }
interface LinkItem { label: string; href: string; hint?: string }

function isEnvelope(v: unknown): boolean {
  const o = obj(v)
  return !!o && ENVELOPE_KEYS.some((k) => k in o)
}

function lookup(path: string, data: AnyBlock): unknown {
  let cur: unknown = data
  for (const seg of path.replace(/^\//, '').split('/')) {
    if (!seg) continue
    const o = obj(cur)
    if (!o) return undefined
    cur = o[seg]
  }
  return cur
}

function resolveValue(v: unknown, data: AnyBlock): unknown {
  const o = obj(v)
  if (!o) return v
  if ('literalString' in o) return o.literalString
  if ('literalNumber' in o) return o.literalNumber
  if ('literalBoolean' in o) return o.literalBoolean
  if ('literalArray' in o) return o.literalArray
  if ('path' in o) return lookup(str(o.path), data)
  if ('valueString' in o) return o.valueString
  if ('valueNumber' in o) return o.valueNumber
  if ('valueBoolean' in o) return o.valueBoolean
  if ('valueArray' in o) return o.valueArray
  if ('value' in o) return resolveValue(o.value, data)
  return v
}

function setPath(data: AnyBlock, key: string, value: unknown): void {
  const segs = key.replace(/^\//, '').split('/').filter((s) => s !== '')
  if (!segs.length) return
  let cur = data
  for (const seg of segs.slice(0, -1)) {
    const next = obj(cur[seg]) ?? {}
    cur[seg] = next
    cur = next
  }
  const last = segs[segs.length - 1]
  if (last) cur[last] = value
}

function ingestContents(contents: unknown, data: AnyBlock): void {
  if (Array.isArray(contents)) {
    for (const raw of contents) {
      const e = obj(raw)
      if (!e) continue
      const key = str(e.key ?? e.name)
      if (!key) continue
      if ('valueMap' in e) {
        const nested: AnyBlock = {}
        ingestContents(e.valueMap, nested)
        setPath(data, key, nested)
      } else if ('valueString' in e) setPath(data, key, e.valueString)
      else if ('valueNumber' in e) setPath(data, key, e.valueNumber)
      else if ('valueBoolean' in e) setPath(data, key, e.valueBoolean)
      else if ('valueArray' in e) setPath(data, key, e.valueArray)
      else if ('value' in e) setPath(data, key, resolveValue(e.value, data))
    }
    return
  }
  const m = obj(contents)
  if (!m) return
  // A single entry object (`{ key, valueString }`) is not a contents map.
  if (m.key !== undefined) { ingestContents([m], data); return }
  for (const [k, v] of Object.entries(m)) {
    if (k === 'key' || k === 'valueMap') continue
    setPath(data, k, resolveValue(v, data))
  }
}

function textOf(v: unknown, data: AnyBlock): string {
  const r = resolveValue(v, data)
  if (typeof r === 'string') return r
  if (typeof r === 'number' || typeof r === 'boolean') return String(r)
  const o = obj(r)
  if (o) {
    if ('text' in o) return textOf(o.text, data)
    if ('label' in o) return textOf(o.label, data)
    if ('value' in o) return textOf(o.value, data)
  }
  return ''
}

function componentKind(w: AnyBlock): { kind: string; props: AnyBlock } {
  const c = w.component
  if (typeof c === 'string') return { kind: c, props: w }
  const co = obj(c)
  if (co) {
    for (const key of Object.keys(co)) {
      const kind = KIND_BY_KEY[key.toLowerCase()]
      if (kind) return { kind, props: obj(co[key]) ?? {} }
    }
    const flat = str(co.component)
    if (flat) return { kind: flat, props: co }
  }
  if (typeof w.type === 'string') return { kind: w.type, props: w }
  return { kind: '', props: w }
}

function childRefs(props: AnyBlock): string[] {
  const ref = (v: unknown): string => (typeof v === 'string' ? v : str(obj(v)?.id))
  const c = props.children
  if (Array.isArray(c)) return c.map(ref).filter((s) => s !== '')
  const co = obj(c)
  if (co) {
    const list = co.explicitList ?? co.list ?? co.items
    if (Array.isArray(list)) return list.map(ref).filter((s) => s !== '')
    const t = obj(co.template)
    if (t) return [str(t.componentId)].filter((s) => s !== '')
  }
  const ch = props.child
  if (ch !== undefined) return [ref(ch)].filter((s) => s !== '')
  return []
}

function buildNode(id: string, raw: Map<string, AnyBlock>, depth: number, seen: Set<string>): A2Node | null {
  if (!id || depth > 6 || seen.has(id)) return null
  const w = raw.get(id)
  if (!w) return null
  seen.add(id)
  const { kind, props } = componentKind(w)
  const kids: A2Node[] = []
  for (const child of childRefs(props)) {
    const node = buildNode(child, raw, depth + 1, seen)
    if (node) kids.push(node)
  }
  return { id, kind, props, kids }
}

const DONE_RE = /^(?:✓|✔|☑|✅|\[x\])\s*(.*)$/i
const TODO_RE = /^(?:(?:•|·|●|○)\s*|(?:-|\*)\s+|\[\s?\]\s*)(.*)$/
const KV_RE = /^([^:]{1,48}):\s+(\S.*)$/
const CHARTISH_RE = /chart|trend|series|graph|spark|growth|revenue|mrr|arr|sales|usage|requests|latency|cpu|memory|tokens|cost|daily|weekly|monthly|metric|stat/i

function textRow(text: string): TextRow {
  const done = text.match(DONE_RE)
  if (done) return { text: (done[1] ?? '').trim(), done: true }
  const todo = text.match(TODO_RE)
  if (todo) return { text: (todo[1] ?? '').trim(), done: false }
  return { text: text.trim() }
}

function kvLine(line: string): Pair | null {
  const m = line.match(KV_RE)
  return m ? { k: (m[1] ?? '').trim(), v: (m[2] ?? '').trim() } : null
}

function cardOf(text: string): { title: string; text?: string } {
  const [head = text, ...rest] = text.split(/(?: — | – )/)
  const body = rest.join(' — ').trim()
  return body ? { title: head.trim(), text: body } : { title: head.trim() }
}

function numericArray(v: unknown): number[] | null {
  if (Array.isArray(v)) {
    if (v.length < 2) return null
    const nums = v.map((x) => (typeof x === 'number' ? x : typeof x === 'string' && x.trim() !== '' ? Number(x) : NaN))
    return nums.every((x) => Number.isFinite(x)) ? nums : null
  }
  if (typeof v === 'string') {
    const parts = v.replace(/[\[\]]/g, '').split(/[,\s]+/).filter((s) => s !== '')
    if (parts.length >= 2) return numericArray(parts)
  }
  return null
}

function humanize(key: string): string {
  const spaced = key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim()
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : ''
}

function chartsFromData(data: AnyBlock): GenBlock[] {
  const out: GenBlock[] = []
  for (const [key, value] of Object.entries(data)) {
    const title = humanize(key)
    if (!CHARTISH_RE.test(title)) continue
    const o = obj(value)
    const vals = numericArray(value) ?? numericArray(o?.values) ?? numericArray(o?.data) ?? numericArray(o?.points)
    if (!vals) continue
    out.push({ type: 'chart', kind: 'line', title, series: [{ label: title, values: vals }] })
    if (out.length >= 24) break
  }
  return out
}

function chartFromProps(p: AnyBlock, data: AnyBlock): GenBlock[] {
  const title = textOf(p.title, data)
  const series: { label: string; values: number[] }[] = []
  for (const raw of asArray<unknown>(p.series)) {
    const o = obj(raw)
    const vals = numericArray(resolveValue(o?.values ?? o?.data ?? raw, data))
    if (vals) series.push({ label: textOf(o?.label, data) || title, values: vals })
  }
  if (!series.length) {
    const vals = numericArray(resolveValue(p.values ?? p.data, data))
    if (vals) series.push({ label: title, values: vals })
  }
  if (!series.length) return []
  const kind: GenBlock['kind'] = p.kind === 'bar' ? 'bar' : p.kind === 'spark' ? 'spark' : 'line'
  return [{ type: 'chart', kind, title, series }]
}

function imageOf(n: A2Node, data: AnyBlock): { url: string; name?: string } | null {
  const p = n.props
  const url = textOf(p.url, data)
  if (!url) return null
  const name = textOf(p.altText ?? p.alt ?? p.name, data)
  return name ? { url, name } : { url }
}

function checkboxDone(p: AnyBlock, data: AnyBlock): boolean | undefined {
  const v = resolveValue(p.value ?? p.checked ?? p.isChecked, data)
  return typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : undefined
}

function linkBlock(n: A2Node, data: AnyBlock): GenBlock[] {
  const p = n.props
  const a = obj(p.action)
  const actionName = typeof a?.name === 'string' ? a.name : ''
  const raw = a?.url ?? p.url ?? p.href ?? (/^(?:https?:|mailto:)/i.test(actionName) ? actionName : undefined)
  const href = textOf(raw, data)
  if (!href) return []
  const label = textOf(p.label ?? p.text, data)
    || n.kids.map((k) => textOf(k.props.text, data)).find((t) => t !== '')
    || href
  return [{ type: 'links', links: [{ label, href }] }]
}

function emitKids(kids: A2Node[], depth: number, data: AnyBlock, title: string): GenBlock[] {
  if (depth > 6) return []
  const out: GenBlock[] = []
  const rows: TextRow[] = []
  const pairs: Pair[] = []
  const images: { url: string; name?: string }[] = []
  const links: LinkItem[] = []
  let titleUsed = false

  const flush = () => {
    if (pairs.length) { out.push({ type: 'kv', pairs: [...pairs] }); pairs.length = 0 }
    const valid = rows.filter((r) => r.text !== '')
    rows.length = 0
    if (!valid.length) return
    const lines = valid.map((r) => r.text)
    const marked = valid.some((r) => r.done !== undefined)
    const kv = valid.length >= 2 ? lines.map(kvLine) : []
    if (!marked && kv.length > 0 && kv.every((p) => p !== null)) {
      out.push({ type: 'kv', pairs: kv as Pair[] })
    } else if (marked) {
      out.push({ type: 'checklist', ...(title ? { title } : {}), items: valid })
      titleUsed = title !== ''
    } else if (valid.length === 1) {
      const row = valid[0]
      if (row) out.push({ type: 'callout', tone: 'neutral', ...(title ? { title } : {}), text: row.text })
      titleUsed = title !== ''
    } else if (title) {
      out.push({ type: 'cards', cards: valid.map((r) => cardOf(r.text)) })
    } else {
      out.push({ type: 'checklist', items: valid })
    }
  }

  const flushMedia = () => {
    if (images.length) { out.push({ type: 'gallery', images: [...images] }); images.length = 0 }
    if (links.length) { out.push({ type: 'links', links: [...links] }); links.length = 0 }
  }

  for (const k of kids) {
    if (k.kind === 'Text') {
      rows.push(textRow(textOf(k.props.text, data)))
      continue
    }
    if (k.kind === 'CheckBox') {
      const row = textRow(textOf(k.props.label ?? k.props.text, data))
      const done = checkboxDone(k.props, data)
      if (row.text) rows.push(done === undefined ? row : { ...row, done })
      continue
    }
    if (k.kind === 'TextField') {
      const label = textOf(k.props.label, data)
      if (label) pairs.push({ k: label, v: textOf(k.props.text ?? k.props.value, data) })
      continue
    }
    if (k.kind === 'Image') {
      const img = imageOf(k, data)
      if (img) images.push(img)
      continue
    }
    if (k.kind === 'Button') {
      const block = linkBlock(k, data)[0]
      if (block?.links) links.push(...block.links)
      continue
    }
    flush()
    flushMedia()
    out.push(...emitNode(k, depth, data))
  }
  flush()
  flushMedia()
  if (title && !titleUsed) out.unshift({ type: 'callout', tone: 'neutral', text: title })
  return out
}

function emitNode(n: A2Node, depth: number, data: AnyBlock): GenBlock[] {
  if (depth > 6) return []
  const p = n.props
  if (CONTAINER[n.kind]) {
    let kids = n.kids
    let title = textOf(p.title, data)
    if (!title) {
      const heading = kids.find((k) => k.kind === 'Text' && HEADING_RE.test(textOf(k.props.usageHint, data)))
      if (heading) {
        kids = kids.filter((k) => k !== heading)
        title = textOf(heading.props.text, data)
      }
    }
    return emitKids(kids, depth + 1, data, title)
  }
  switch (n.kind) {
    case 'Text': {
      const row = textRow(textOf(p.text, data))
      return row.text ? [{ type: 'callout', tone: 'neutral', text: row.text }] : []
    }
    case 'Button':
      return linkBlock(n, data)
    case 'Image': {
      const img = imageOf(n, data)
      return img ? [{ type: 'gallery', images: [img] }] : []
    }
    case 'CheckBox': {
      const row = textRow(textOf(p.label ?? p.text, data))
      const done = checkboxDone(p, data)
      return row.text ? [{ type: 'checklist', items: [done === undefined ? row : { ...row, done }] }] : []
    }
    case 'TextField': {
      const k = textOf(p.label, data)
      return k ? [{ type: 'kv', pairs: [{ k, v: textOf(p.text ?? p.value, data) }] }] : []
    }
    case 'Chart':
      return chartFromProps(p, data)
    case 'Divider':
      return []
    default:
      return n.kids.length ? emitKids(n.kids, depth + 1, data, '') : []
  }
}

function renderA2ui(components: unknown[], rootId: string, data: AnyBlock): GenBlock[] {
  const raw = new Map<string, AnyBlock>()
  for (const c of components) {
    const w = obj(c)
    if (!w) continue
    const id = str(w.id)
    if (id) raw.set(id, w)
  }
  if (!raw.size) return []
  const ids = Array.from(raw.keys())
  const first = ids[0] ?? ''
  const root = rootId && raw.has(rootId) ? rootId : raw.has('root') ? 'root' : first
  const node = buildNode(root, raw, 0, new Set())
  if (!node) return []
  return [...emitNode(node, 0, data), ...chartsFromData(data)].slice(0, 24)
}

function renderEnvelopes(envelopes: unknown[]): GenBlock[] {
  let components: unknown[] = []
  let data: AnyBlock = {}
  let root = ''
  for (const item of envelopes) {
    const o = obj(item)
    if (!o) continue
    const su = obj(o.surfaceUpdate) ?? obj(o.updateComponents)
    if (su && Array.isArray(su.components)) components = su.components
    if (Array.isArray(o.components)) components = o.components
    const dm = obj(o.dataModelUpdate) ?? obj(o.updateDataModel)
    if (dm) ingestContents(dm.contents ?? dm.data ?? dm, data)
    const br = obj(o.beginRendering) ?? obj(o.createSurface)
    if (br && typeof br.root === 'string') root = br.root
  }
  return components.length ? renderA2ui(components, root, data) : []
}
