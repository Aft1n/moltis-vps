<script setup lang="ts">
// Renders agent-authored UI blocks (see app/utils/genui.ts) with the app's design tokens.
// Data-only: JSON in, curated components out. Raw HTML artifacts are opt-in (Settings → Appearance).
import type { GenBlock, GenItem, GenTreeNode } from '~/utils/genui'
import type { CardDetailKind } from '~/utils/genui-detail'
import CardDetailSheet from '~/components/chat/CardDetailSheet.vue'
import { useSessions } from '~/api/sessions'
import { normalizeBrowserUrl } from '~/utils/browser'
import { genBlockId, useGenResolved } from '~/composables/useGenResolved'
import type { BrowserHandoffMode } from '~/composables/useBrowserHandoff'
import GenConfirm from '~/components/chat/gen/GenConfirm.vue'
import GenDraft from '~/components/chat/gen/GenDraft.vue'
import GenForm from '~/components/chat/gen/GenForm.vue'
import GenPoll from '~/components/chat/gen/GenPoll.vue'
import GenEvent from '~/components/chat/gen/GenEvent.vue'
import GenProduct from '~/components/chat/gen/GenProduct.vue'
import GenWeather from '~/components/chat/gen/GenWeather.vue'
import GenContact from '~/components/chat/gen/GenContact.vue'
import GenCode from '~/components/chat/gen/GenCode.vue'
import GenTerminal from '~/components/chat/gen/GenTerminal.vue'
import GenTestResults from '~/components/chat/gen/GenTestResults.vue'
import GenSources from '~/components/chat/gen/GenSources.vue'
import GenPlace from '~/components/chat/gen/GenPlace.vue'
import GenOffers from '~/components/chat/gen/GenOffers.vue'
import GenRecipe from '~/components/chat/gen/GenRecipe.vue'
import GenItinerary from '~/components/chat/gen/GenItinerary.vue'
import GenReceipt from '~/components/chat/gen/GenReceipt.vue'
import GenFiles from '~/components/chat/gen/GenFiles.vue'
import GenBeforeAfter from '~/components/chat/gen/GenBeforeAfter.vue'
import GenFlashcards from '~/components/chat/gen/GenFlashcards.vue'

const { sessions } = useSessions()
const router = useRouter()

const SESSIONS_MAX = 8
const itemObj = (it: GenItem | string): GenItem => (typeof it === 'string' ? { text: it } : it)
const checkItems = (b: GenBlock): GenItem[] => (b.items ?? []).map(itemObj)

interface SessionRow { key: string; title: string; snippet: string; updatedAt: number; agentId: string | null; divider?: boolean }

const sessionText = (title: string, preview?: string | null) => `${title} ${preview ?? ''}`.toLowerCase().replace(/[_\-]+/g, ' ')
/** Distinctive words (>=3 chars, punctuation stripped) for AND matching; the phrase is tried whole first. */
function sessionTokens(q: string): string[] {
  return q.replace(/[_\-]+/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((t) => t.length >= 3)
}

/** Known chats for a `sessions` block: exact `keys` win, else phrase-then-token matching plus recent fallback. */
function sessionRows(b: GenBlock): SessionRow[] {
  const limit = Math.min(Math.max(1, Number(b.limit) || 4), SESSIONS_MAX)
  // Keys may arrive percent-encoded; match the store's raw key too.
  const rawKey = (k: string) => { try { return decodeURIComponent(k) } catch { return k } }
  const known = (k: string) => sessions.value.find((s) => s.key === k || s.key === rawKey(k))
  if (b.keys?.length) {
    return b.keys.slice(0, limit).map((k) => {
      const hit = known(k)
      return { key: k, title: hit?.title ?? '', snippet: hit?.preview ?? '', updatedAt: hit?.updatedAt ?? 0, agentId: hit?.agentId ?? null }
    })
  }
  const q = (b.query ?? '').trim().toLowerCase().replace(/[_\-]+/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
  const toks = sessionTokens(q)
  const matches = (s: { title: string; preview: string | null }) => {
    if (!q) return true
    const hay = sessionText(s.title, s.preview)
    if (hay.includes(q)) return true
    return toks.length > 0 && toks.every((t) => hay.includes(t))
  }
  const row = (s: (typeof sessions.value)[number]): SessionRow =>
    ({ key: s.key, title: s.title, snippet: s.preview ?? '', updatedAt: s.updatedAt, agentId: s.agentId })
  const hitRows = sessions.value.filter(matches).slice(0, limit).map(row)
  // Nothing close? Offer the newest chats so the picker still has choices; a divider keeps them honest.
  if (hitRows.length < 2) {
    const taken = new Set(hitRows.map((r) => r.key))
    const extra = sessions.value
      .filter((s) => !taken.has(s.key))
      .slice(0, Math.min(limit - hitRows.length, 2 - hitRows.length))
      .map(row)
    if (extra.length) {
      if (hitRows.length) hitRows.push({ key: '__recent__', title: '', snippet: '', updatedAt: 0, agentId: null, divider: true })
      hitRows.push(...extra)
    }
  }
  return hitRows
}
/** Session keys may arrive already encoded; decode first so the route helper never double-encodes. */
function sessionHref(key: string): string {
  let raw = key
  try { raw = decodeURIComponent(key) } catch { /* keep as-is */ }
  return `/c/${encodeURIComponent(raw)}`
}
function sessionTime(ts: number): string {
  if (!ts) return ''
  const d = Date.now() - ts
  if (d < 60_000) return 'now'
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

import GenTable from '~/components/chat/GenTable.vue'
import { markBroken } from '~/utils/media'

const props = withDefaults(defineProps<{ blocks: GenBlock[]; variant?: 'native' | 'a2ui' }>(), { variant: 'native' })
const expandedTable = ref<GenBlock | null>(null)
const closeTableBtn = useTemplateRef<{ $el?: HTMLElement }>('closeTableBtn')
// Window-level Escape (cleanup on unmount) plus focus on the Close button when the dialog opens.
function onDialogKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !expandedTable.value) return
  e.preventDefault()
  expandedTable.value = null
}
watch(expandedTable, async (open) => {
  if (!open) return
  await nextTick()
  closeTableBtn.value?.$el?.focus?.()
})
onMounted(() => window.addEventListener('keydown', onDialogKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onDialogKey))
const emit = defineEmits<{ image: [url: string, all?: { url: string; name?: string }[]]; action: [text: string] }>()
function forwardImage(url: string, all?: { url: string; name?: string }[]) {
  emit('image', url, all)
}

// A source the browser refused (CSP, 404, offline) still needs something tappable.
const broken = ref<Record<string, true>>({})

// Bot-wall handoff: only absolute http(s) URLs are rendered; the page itself runs
// in the Canvas browser pane, never in this document.
const browserHandoff = useBrowserHandoff()
const { copy } = useClipboard({ copiedDuring: 1600, legacy: true })
const toast = useToast()
function browserHref(raw?: string): URL | null {
  const normalized = normalizeBrowserUrl(raw ?? '')
  if (!normalized) return null
  try {
    const url = new URL(normalized)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}
function browserHostOf(b: GenBlock): string {
  const url = browserHref(b.url)
  return url ? url.hostname.replace(/^www\./, '') : (b.site || 'this page')
}
function browserDigest(b: GenBlock): string | undefined {
  const url = browserHref(b.url)
  return url ? browserHandoff.digestFor(url.toString()) : undefined
}
function solveInBrowser(b: GenBlock, i: number, mode?: BrowserHandoffMode) {
  const url = browserHref(b.url)
  if (!url) return
  browserHandoff.open({
    url: url.toString(),
    title: b.title,
    reason: b.reason,
    site: b.site,
    chatKey: chatKey.value,
    blockId: blockIds.value[i],
    mode,
  })
}
/** This handoff card was answered: Done was pressed in a panel, overlay or pop-up window. */
function browserResolved(i: number): boolean {
  return !!genResolved.get(blockIds.value[i]!)
}
/** The always-available ways to open; the primary button reuses the last one chosen. */
function browserMenu(b: GenBlock, i: number) {
  const disabled = !browserHref(b.url)
  return [
    { label: 'Open in a window', icon: 'lucide:app-window', disabled, onSelect: () => solveInBrowser(b, i, 'window') },
    { label: 'Open in a pop-up over the chat', icon: 'lucide:square-dashed-mouse-pointer', disabled, onSelect: () => solveInBrowser(b, i, 'modal') },
    { label: 'Open in the side panel', icon: 'lucide:panel-right', disabled, onSelect: () => solveInBrowser(b, i, 'panel') },
  ]
}
async function copyBrowserLink(b: GenBlock) {
  const url = browserHref(b.url)
  if (!url) return
  try {
    await copy(url.toString())
    toast.success('Link copied', 'The page address is on your clipboard.')
  } catch {
    toast.error("Couldn't copy the link")
  }
}


const calloutBorder: Record<string, string> = {
  accent: 'border-accent/40',
  success: 'border-success/40',
  warning: 'border-warning/40',
  danger: 'border-danger/40',
  neutral: 'border-line',
}
const toneIcons: Record<string, string> = {
  accent: 'lucide:lightbulb',
  success: 'lucide:check-circle-2',
  warning: 'lucide:alert-triangle',
  danger: 'lucide:x-circle',
  neutral: 'lucide:info',
}
const toneChips: Record<string, string> = {
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  neutral: 'bg-surface-3 text-muted',
}
function toneIcon(tone: string | undefined) { return toneIcons[tone || 'neutral'] || toneIcons.neutral! }
function toneChip(tone: string | undefined) { return toneChips[tone || 'neutral'] || toneChips.neutral! }

// Cards open a detail sheet (side on desktop, bottom on phones). It shows only fields the card
// does not already draw, plus an explicit on-demand lookup; see CardDetailSheet.vue.
const detail = reactive<{ open: boolean; kind: CardDetailKind; blockIndex: number; itemIndex: number }>({
  open: false, kind: 'card', blockIndex: -1, itemIndex: 0,
})
function openDetail(kind: CardDetailKind, itemIndex: number, blockIndex: number) {
  detail.kind = kind
  detail.itemIndex = itemIndex
  detail.blockIndex = blockIndex
  detail.open = true
}
const detailBlock = computed(() => (detail.blockIndex >= 0 ? blocks.value[detail.blockIndex] ?? null : null))
function isDetailOpen(kind: CardDetailKind, itemIndex: number, blockIndex: number) {
  return detail.open && detail.kind === kind && detail.blockIndex === blockIndex && detail.itemIndex === itemIndex
}

// One chart component draws line/bar/spark with inline SVG; no chart library, tokens only.
function chartPath(values: (number | null)[], w: number, h: number, min: number, max: number, kind: GenBlock['kind']) {
  const n = values.length
  if (!n) return { line: '', bars: [] as { x: number; w: number; y: number; h: number }[] }
  const span = max - min || 1
  const x = (i: number) => (n === 1 ? w / 2 : (i / (n - 1)) * w)
  const y = (v: number) => h - ((v - min) / span) * h
  if (kind === 'bar') {
    const bw = (w / n) * 0.62
    return {
      line: '',
      bars: values.map((v, i) => {
        const val = v ?? min
        const top = y(val)
        return { x: x(i) - bw / 2, w: bw, y: top, h: Math.max(0, h - top) }
      }),
    }
  }
  let line = ''
  let started = false
  values.forEach((v, i) => {
    if (v == null) { started = false; return }
    line += `${started ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)}`
    started = true
  })
  return { line, bars: [] }
}
function chartScale(blocks: GenBlock[]) {
  const vals = blocks.flatMap((b) => (b.series ?? []).flatMap((s) => s.values ?? [])).filter((v): v is number => typeof v === 'number')
  const min = vals.length ? Math.min(...vals) : 0
  const max = vals.length ? Math.max(...vals) : 1
  return { min: min > 0 ? 0 : min, max: max === min ? min + 1 : max }
}

// ── expressive visuals ──────────────────────────────────────────────────────
const PALETTE = ['var(--c-accent)', 'var(--c-peach)', 'var(--c-periwinkle)', 'var(--c-success)', 'var(--c-warning)']
function colorAt(i: number): string { return PALETTE[i % PALETTE.length] ?? 'var(--c-accent)' }

// Agents sometimes use a sibling key (e.g. kanban `cards` for `items`). Every collection defaults to an
// array so a wrong-typed payload renders an empty widget instead of throwing.
const COLLECTIONS = ['columns', 'items', 'cards', 'rows', 'events', 'segments', 'pairs', 'actions', 'choices', 'points', 'series', 'nodes', 'edges', 'stages', 'axes', 'steps', 'tasks', 'links', 'images', 'cells', 'sources', 'offers', 'lines', 'files', 'flashcards', 'cases', 'ingredients', 'instructions', 'days'] as const
function safeBlock(b: GenBlock): GenBlock {
  const o = { ...b } as unknown as Record<string, unknown>
  for (const k of COLLECTIONS) {
    const v = o[k]
    o[k] = Array.isArray(v) ? (v as unknown[]).slice(0, k === 'series' ? 12 : k === 'cells' ? 7 * 26 : 40) : []
  }
  if (b.type === 'kanban' && Array.isArray(o.cards)) {
    const cols = Array.isArray(o.columns) ? (o.columns as unknown[]) : []
    if (!cols.length) o.columns = o.cards
  }
  return o as unknown as GenBlock
}
const blocks = computed(() => props.blocks.map(safeBlock))

// Answered-card memory is keyed per chat, so the same card in two chats stays independent.
const route = useRoute()
const chatKey = computed(() => {
  const m = route.path.match(/^\/c\/([^/]+)/)
  if (!m) return 'main'
  try { return decodeURIComponent(m[1]!) } catch { return m[1]! }
})
const blockIds = computed(() => blocks.value.map((b) => genBlockId(chatKey.value, b)))
const genResolved = useGenResolved()
/** `@new …` chips start a fresh chat and stay reusable; every other chip/choice answers its card once. */
const reusable = (send?: string) => !!send?.startsWith('@new ')
function pick(i: number, label: string, send: string) {
  if (reusable(send)) { emit('action', send); return }
  const id = blockIds.value[i]!
  if (genResolved.get(id)) return
  genResolved.resolve(id, { label, outcome: 'done' })
  emit('action', send)
}
const pickedLabel = (i: number) => genResolved.get(blockIds.value[i]!)?.label

interface FlowCell { label: string; kind: string; out: { label: string; hint: string }[] }
function flowLayers(b: GenBlock): FlowCell[][] {
  const nodes = b.nodes ?? []
  const edges = b.edges ?? []
  const idx = new Map(nodes.map((n, i) => [n.id, i] as const))
  const outs: number[][] = nodes.map(() => [])
  const indeg = nodes.map(() => 0)
  for (const e of edges) {
    const a = idx.get(e.from)
    const z = idx.get(e.to)
    if (a === undefined || z === undefined || a === z) continue
    outs[a]!.push(z)
    indeg[z]! += 1
  }
  const layer = nodes.map(() => -1)
  const queue = nodes.map((_, i) => i).filter((i) => indeg[i] === 0)
  for (const q of queue) layer[q] = 0
  let head = 0
  while (head < queue.length) {
    const cur = queue[head++]!
    for (const z of outs[cur]!) {
      indeg[z]! -= 1
      if (layer[z]! < layer[cur]! + 1) layer[z] = layer[cur]! + 1
      if (indeg[z] === 0) queue.push(z)
    }
  }
  // Cycles leave nodes unvisited; put them in one fallback column after the resolved layers.
  let max = 0
  for (const l of layer) if (l > max) max = l
  for (let i = 0; i < layer.length; i++) if (layer[i] === -1) layer[i] = max + 1
  const layers: FlowCell[][] = []
  nodes.forEach((n, i) => {
    const cell = (layers[layer[i] ?? 0] ??= [])
    cell.push({
      label: n.label,
      kind: n.kind ?? '',
      out: outs[i]!.map((z) => ({
        label: nodes[z]?.label ?? '',
        hint: edges.find((e) => e.from === n.id && e.to === nodes[z]?.id)?.label ?? '',
      })),
    })
  })
  return layers.filter(Boolean)
}

function funnelRows(b: GenBlock) {
  const stages = b.stages ?? []
  const max = Math.max(1, ...stages.map((s) => Math.max(0, Number(s.value)) || 0))
  return stages.map((s, i) => {
    const v = Math.max(0, Number(s.value) || 0)
    const prev = i > 0 ? Math.max(0, Number(stages[i - 1]?.value) || 0) : v
    return { label: s.label, value: v, width: (v / max) * 100, pct: prev > 0 ? Math.round((v / prev) * 100) : 0 }
  })
}

interface Tile { x: number; y: number; w: number; h: number; label: string; value: number; color: string }
// Squarified treemap: lay rows along the shorter side until the worst aspect ratio stops improving.
function treemapRects(b: GenBlock): Tile[] {
  const items = (b.items ?? []).map(itemObj)
    .map((it, i) => ({ label: (it.label ?? it.text ?? '').trim(), value: Math.max(0, Number(it.value) || 0), i }))
    .filter((d) => d.value > 0)
  const total = items.reduce((n, d) => n + d.value, 0)
  if (!total) return []
  const W = 320
  const H = 180
  const out: Tile[] = []
  let x = 0
  let y = 0
  let w = W
  let h = H
  let rest = items.map((d) => ({ ...d, area: (d.value / total) * W * H }))
  const worst = (row: { area: number }[], side: number) => {
    let sum = 0
    let min = Infinity
    let max = 0
    for (const r of row) { sum += r.area; min = Math.min(min, r.area); max = Math.max(max, r.area) }
    if (!sum || !Number.isFinite(min) || min <= 0) return Infinity
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min))
  }
  while (rest.length) {
    const side = Math.min(w, h)
    if (side <= 0.01) break // float drift at the tail: leave the remaining items unplaced rather than divide by ~0
    const row = [rest[0]!]
    let best = worst(row, side)
    for (let i = 1; i < rest.length; i++) {
      const cand = [...row, rest[i]!]
      const wr = worst(cand, side)
      if (wr <= best) { row.push(rest[i]!); best = wr } else break
    }
    rest = rest.slice(row.length)
    const rowSum = row.reduce((n, r) => n + r.area, 0)
    if (w >= h) {
      const sw = rowSum / Math.max(h, 1)
      let ry = y
      for (const r of row) {
        const rh = r.area / Math.max(sw, 0.01)
        out.push({ x, y: ry, w: sw, h: rh, label: r.label, value: r.value, color: colorAt(r.i) })
        ry += rh
      }
      x += sw
      w -= sw
    } else {
      const sh = rowSum / Math.max(w, 1)
      let rx = x
      for (const r of row) {
        const rw = r.area / Math.max(sh, 0.01)
        out.push({ x: rx, y, w: rw, h: sh, label: r.label, value: r.value, color: colorAt(r.i) })
        rx += rw
      }
      y += sh
      h -= sh
    }
  }
  return out
}
function tileText(t: Tile) { return t.label.length > Math.floor(Math.max(0, t.w) / 5.4) ? t.label.slice(0, Math.max(2, Math.floor(Math.max(0, t.w) / 5.4))) : t.label }

function radarPlot(b: GenBlock) {
  const axes = b.axes ?? []
  const n = axes.length
  const cx = 120
  const cy = 118
  const r = 78
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, n)
    const rr = r * Math.min(1, Math.max(0, v))
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr] as const
  }
  const rings = [1, 0.75, 0.5, 0.25].map((f) => ({
    points: axes.map((_, i) => pt(i, f)).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '),
  }))
  const spokes = axes.map((a, i) => ({ x1: cx, y1: cy, x2: pt(i, 1)[0], y2: pt(i, 1)[1], label: a.label }))
  const polygon = axes.map((a, i) => {
    const [px, py] = pt(i, Number(a.value) / Math.max(1, Number(a.max) || 100))
    return `${px.toFixed(1)},${py.toFixed(1)}`
  }).join(' ')
  const labels = axes.map((a, i) => {
    const [x, y] = pt(i, 1.16)
    return { x, y, text: a.label, anchor: x < cx - 4 ? 'end' : x > cx + 4 ? 'start' : 'middle' }
  })
  return { rings, spokes, polygon, labels }
}

function scatterPlot(b: GenBlock) {
  const W = 320
  const H = 152
  const L = 34
  const T = 8
  const R = 8
  const B = 24
  const groups = (b.series ?? []).map((s, si) => ({
    color: s.color || colorAt(si),
    label: s.label,
    points: (s.points ?? []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
  }))
  const all = groups.flatMap((g) => g.points)
  if (!all.length) return { dots: [], xticks: [] as { x: number; text: string }[], yticks: [] as { y: number; text: string }[], legend: groups }
  let xmin = Math.min(...all.map((p) => p.x))
  let xmax = Math.max(...all.map((p) => p.x))
  let ymin = Math.min(...all.map((p) => p.y))
  let ymax = Math.max(...all.map((p) => p.y))
  if (xmin === xmax) { xmin -= 1; xmax += 1 }
  if (ymin === ymax) { ymin -= 1; ymax += 1 }
  const px = (x: number) => L + ((x - xmin) / (xmax - xmin)) * (W - L - R)
  const py = (y: number) => T + (1 - (y - ymin) / (ymax - ymin)) * (H - T - B)
  const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(Number(v.toFixed(2))))
  const dots = groups.flatMap((g) => g.points.map((p) => ({ cx: px(p.x), cy: py(p.y), color: g.color })))
  const xticks = [xmin, (xmin + xmax) / 2, xmax].map((v) => ({ x: px(v), text: fmt(v) }))
  const yticks = [ymin, (ymin + ymax) / 2, ymax].map((v) => ({ y: py(v), text: fmt(v) }))
  return { dots, xticks, yticks, legend: groups }
}

function stackSeries(b: GenBlock) {
  const series = b.series ?? []
  const n = series.reduce((m, s) => Math.max(m, (s.values ?? []).length), 0)
  const cum = (si: number, i: number) => {
    let v = 0
    for (let k = 0; k <= si; k++) v += Number(series[k]?.values?.[i] ?? 0) || 0
    return v
  }
  const max = Math.max(1, ...Array.from({ length: n }, (_, i) => cum(series.length - 1, i)))
  return { series, n, cum, max }
}
function areaPaths(b: GenBlock, w = 320, h = 96) {
  const { series, n, cum, max } = stackSeries(b)
  const x = (i: number) => (n === 1 ? w / 2 : (i / Math.max(1, n - 1)) * w)
  const y = (v: number) => h - (v / max) * h
  return series.map((s, si) => {
    let d = ''
    for (let i = 0; i < n; i++) d += `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(cum(si, i)).toFixed(2)}`
    for (let i = n - 1; i >= 0; i--) d += `L${x(i).toFixed(2)},${y(si > 0 ? cum(si - 1, i) : 0).toFixed(2)}`
    return { d: `${d}Z`, color: s.color || colorAt(si) }
  })
}
function stackedBars(b: GenBlock, w = 320, h = 96) {
  const { series, n, cum, max } = stackSeries(b)
  const bw = (w / Math.max(1, n)) * 0.62
  return series.flatMap((s, si) => Array.from({ length: n }, (_, i) => {
    const base = si > 0 ? cum(si - 1, i) : 0
    const top = cum(si, i)
    return { x: ((n === 1 ? w / 2 : (i / (n - 1)) * w) - bw / 2), y: h - (top / max) * h, w: bw, h: Math.max(0, ((top - base) / max) * h), color: s.color || colorAt(si) }
  }))
}

function waterfallPlot(b: GenBlock) {
  let run = 0
  const steps = (b.steps ?? []).map((s, i) => {
    const v = Number(s.value) || 0
    const kind = s.kind ?? 'delta'
    let from = run
    let to = run
    if (kind === 'start' || kind === 'total') { from = 0; to = v; run = v }
    else { to = run + v; run = to }
    return { label: s.label, from, to, value: v, kind, i }
  })
  const lo = Math.min(0, ...steps.map((s) => Math.min(s.from, s.to)))
  const hi = Math.max(1, ...steps.map((s) => Math.max(s.from, s.to)))
  const W = 320
  const H = 150
  const T = 12
  const B = 34
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B)
  const slot = W / Math.max(1, steps.length)
  const bw = Math.min(36, slot * 0.66)
  const bars = steps.map((s, i) => {
    const top = y(Math.max(s.from, s.to))
    return {
      x: slot * i + (slot - bw) / 2,
      y: top,
      w: bw,
      h: Math.max(1, Math.abs(y(s.from) - y(s.to))),
      color: s.kind === 'start' || s.kind === 'total' ? 'var(--c-accent)' : s.value >= 0 ? 'var(--c-success)' : 'var(--c-danger)',
      label: s.label,
      value: `${s.value > 0 && s.kind === 'delta' ? '+' : ''}${s.value}`,
      center: slot * i + slot / 2,
      short: s.label.length > Math.floor(slot / 5.4) ? s.label.slice(0, Math.max(2, Math.floor(slot / 5.4))) : s.label,
    }
  })
  return { bars, zero: y(0) }
}

interface TreeRow { label: string; depth: number; last: boolean }
function treeRows(root?: GenTreeNode): TreeRow[] {
  const rows: TreeRow[] = []
  const walk = (nodes: GenTreeNode[], depth: number) => {
    nodes.forEach((n, i) => {
      if (rows.length >= 40) return
      rows.push({ label: n.label, depth, last: i === nodes.length - 1 })
      if (n.children?.length) walk(n.children, depth + 1)
    })
  }
  if (root) walk([root], 0)
  return rows
}

function timeNum(v: number | string): number {
  if (typeof v === 'number') return v
  const d = Date.parse(v)
  return Number.isFinite(d) ? d : NaN
}
function ganttPlot(b: GenBlock) {
  const tasks = (b.tasks ?? []).slice(0, 20).map((t) => ({ label: t.label, start: timeNum(t.start), end: timeNum(t.end), from: t.start, to: t.end }))
    .filter((t) => Number.isFinite(t.start) && Number.isFinite(t.end) && t.end >= t.start)
  if (!tasks.length) return { rows: [], startLabel: '', endLabel: '' }
  const lo = Math.min(...tasks.map((t) => t.start))
  const hi = Math.max(...tasks.map((t) => t.end))
  const span = hi - lo || 1
  const dates = tasks.some((t) => typeof t.from === 'string')
  const label = (v: number) => (dates ? new Date(v).toISOString().slice(5, 10) : String(v))
  const rows = tasks.map((t) => ({
    label: t.label,
    left: ((t.start - lo) / span) * 100,
    width: Math.max(2, ((t.end - t.start) / span) * 100),
    range: dates ? `${label(t.start)} → ${label(t.end)}` : `${t.start}–${t.end}`,
  }))
  return { rows, startLabel: label(lo), endLabel: label(hi) }
}

function matrixDots(b: GenBlock) {
  const W = 240
  const H = 240
  const P = 20
  return (b.items ?? []).map(itemObj)
    .filter((it) => Number.isFinite(Number(it.x)) && Number.isFinite(Number(it.y)))
    .slice(0, 40)
    .map((it, i) => {
      const x = Math.min(1, Math.max(0, Number(it.x)))
      const y = Math.min(1, Math.max(0, Number(it.y)))
      return { cx: P + x * (W - 2 * P), cy: H - P - y * (H - 2 * P), label: (it.label ?? it.text ?? '').trim(), color: colorAt(i) }
    })
}

const segTotal = (segments: { value: number }[]) => segments.reduce((n, seg) => n + (seg.value || 0), 0)
function donutArcs(segments: { label: string; value: number; color?: string }[]) {
  const total = segments.reduce((n, s) => n + (s.value || 0), 0) || 1
  let at = 0
  return segments.map((seg, i) => {
    const sweep = (seg.value / total) * 360
    const arc = { start: at, sweep, color: seg.color || colorAt(i), label: seg.label, value: seg.value }
    at += sweep
    return arc
  })
}
// Levels are relative to the block's own peak, so small counts (0–9) still show contrast.
function heatLevel(v: number | null | undefined, max: number) {
  if (v == null || v <= 0) return 'bg-surface-3'
  const f = v / Math.max(1, max)
  if (f < 0.25) return 'bg-accent/20'
  if (f < 0.5) return 'bg-accent/40'
  if (f < 0.75) return 'bg-accent/65'
  return 'bg-accent'
}
const heatMax = (b: GenBlock) => Math.max(0, ...(b.cells ?? []).map((c) => Number(c.value) || 0))
const HEAT_DAYS: Record<string, number> = {
  mon: 0, monday: 0, tue: 1, tues: 1, tuesday: 1, wed: 2, wednesday: 2,
  thu: 3, thur: 3, thurs: 3, thursday: 3, fri: 4, friday: 4, sat: 5, saturday: 5, sun: 6, sunday: 6,
}
function heatDayIndex(day: unknown): number {
  const raw = String(day ?? '').trim().toLowerCase()
  if (raw in HEAT_DAYS) return HEAT_DAYS[raw]!
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 && n <= 6 ? n : -1
}
type HeatCell = { day: string; week: number; value: number | null }
/** Weeks become rows, weekdays columns. A payload without usable day/week falls back to row-major order. */
function heatRows(b: GenBlock): (HeatCell | null)[][] {
  const cells = (b.cells ?? []) as HeatCell[]
  const aligned = cells.every((c) => heatDayIndex(c.day) >= 0 && Number.isFinite(Number(c.week)))
  if (!aligned) {
    const rows: (HeatCell | null)[][] = []
    for (let i = 0; i < cells.length; i += 7) {
      const row: (HeatCell | null)[] = cells.slice(i, i + 7)
      while (row.length < 7) row.push(null)
      rows.push(row)
    }
    return rows
  }
  const weeks = [...new Set(cells.map((c) => Number(c.week)))].sort((a, b) => a - b)
  const byWeek = new Map<number, (HeatCell | null)[]>(weeks.map((w) => [w, Array.from({ length: 7 }, () => null)]))
  for (const c of cells) {
    const row = byWeek.get(Number(c.week))
    if (row) row[heatDayIndex(c.day)] = c
  }
  return weeks.map((w) => byWeek.get(w)!)
}
function osmSrc(b: GenBlock) {
  const zoom = b.zoom ?? 12
  if (typeof b.lat === 'number' && typeof b.lon === 'number') {
    const span = 360 / 2 ** zoom
    const bbox = [b.lon - span, b.lat - span / 2, b.lon + span, b.lat + span / 2].map((n) => n.toFixed(4)).join(',')
    return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&marker=${b.lat},${b.lon}&zoom=${zoom}`
  }
  return null
}
function mapLink(b: GenBlock) {
  return `https://www.openstreetmap.org/?mlat=${b.lat}&mlon=${b.lon}#map=${b.zoom ?? 14}/${b.lat}/${b.lon}`
}
/** https-only URL parsing for embeds; anything else renders a link card instead. */
function httpsUrl(u: unknown): URL | null {
  if (typeof u !== 'string') return null
  try { const url = new URL(u); return url.protocol === 'https:' ? url : null } catch { return null }
}
// Frame-friendly hosts only: unknown sites get a rich link card instead of a blocked iframe.
const EMBED_ALLOW: ((u: URL) => boolean)[] = [
  (u) => u.hostname === 'www.openstreetmap.org' || u.hostname === 'openstreetmap.org',
  (u) => (u.hostname === 'www.google.com' || u.hostname === 'maps.google.com') && u.pathname.startsWith('/maps'),
  (u) => /^([a-z0-9-]+\.)*youtube(-nocookie)?\.com$/.test(u.hostname) || u.hostname === 'youtu.be',
  (u) => u.hostname === 'player.vimeo.com',
  (u) => u.hostname === 'open.spotify.com',
  (u) => u.hostname === 'www.figma.com' || u.hostname === 'embed.figma.com',
  (u) => u.hostname === 'www.loom.com',
]
function embedUrl(b: GenBlock): URL | null { return httpsUrl(b.embed) }
function embedSrc(b: GenBlock): string | null {
  const url = embedUrl(b)
  return url && EMBED_ALLOW.some((allowed) => allowed(url)) ? url.href : null
}
function embedHost(b: GenBlock): string { return embedUrl(b)?.hostname ?? '' }
// A blocked/opaque frame never shows the browser's own error card: an 8s timer swaps in our fallback.
const frameState = reactive<Record<number, 'pending' | 'ok' | 'failed'>>({})
const frameTimers: Record<number, ReturnType<typeof setTimeout>> = {}
function frameOk(i: number) {
  frameState[i] = 'ok'
  if (frameTimers[i]) { clearTimeout(frameTimers[i]); delete frameTimers[i] }
}
function frameFailed(i: number) {
  frameState[i] = 'failed'
  if (frameTimers[i]) { clearTimeout(frameTimers[i]); delete frameTimers[i] }
}
watch(blocks, () => {
  for (const key of Object.keys(frameTimers)) { clearTimeout(frameTimers[key as unknown as number]); delete frameTimers[key as unknown as number] }
  for (const key of Object.keys(frameState)) delete frameState[key as unknown as number]
  blocks.value.forEach((b, i) => {
    if ((b.type === 'map' && osmSrc(b)) || (b.type === 'embed' && embedSrc(b))) {
      frameState[i] = 'pending'
      frameTimers[i] = setTimeout(() => { if (frameState[i] !== 'ok') frameState[i] = 'failed' }, 8000)
    }
  })
}, { immediate: true })
function kanbanColumns(b: GenBlock): { title: string; items: string[] }[] {
  const cols = b.columns ?? []
  if (!Array.isArray(cols) || !cols.length) return []
  if (typeof cols[0] === 'string') return [{ title: b.title || 'Items', items: cols as string[] }]
  return (cols as { title?: string; items?: string[]; cards?: string[] }[]).map((c) => ({
    title: typeof c?.title === 'string' ? c.title : '',
    items: Array.isArray(c?.items) ? c.items : Array.isArray(c?.cards) ? c.cards : [],
  }))
}
const htmlOn = ref(false)
onMounted(() => { try { htmlOn.value = localStorage.getItem('moltis-genui') === 'html' } catch { /* private mode */ } })
</script>

<template>
  <div :class="['flex flex-col', variant === 'a2ui' ? 'gap-2' : 'gap-2.5']">
    <template v-for="(b, i) in blocks" :key="i">
      <!-- stat tiles -->
      <div v-if="b.type === 'stat'" class="rounded-2xl bg-surface-2/40 px-4 py-3.5">
        <div class="flex items-center justify-between gap-3">
          <p class="min-w-0 truncate text-[13px] text-muted">{{ b.label || b.title }}</p>
          <span v-if="typeof b.trend === 'number'" :class="['inline-flex h-6 shrink-0 items-center gap-1 rounded-pill px-2 text-[12px] font-medium tabular-nums', b.trend >= 0 ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger']">
            <Icon :name="b.trend >= 0 ? 'lucide:trending-up' : 'lucide:trending-down'" class="size-3.5" aria-hidden="true" />
            <span class="sr-only">{{ b.trend >= 0 ? 'Up' : 'Down' }}</span>{{ Math.abs(b.trend) }}%
          </span>
        </div>
        <p class="mt-1 text-[28px] leading-tight font-semibold tracking-tight text-fg tabular-nums">{{ b.value }}<span v-if="b.unit" class="ml-1 text-[14px] font-normal text-muted">{{ b.unit }}</span></p>
        <p v-if="b.hint" class="mt-0.5 text-[12px] text-faint">{{ b.hint }}</p>
      </div>

      <!-- charts: line / bar / spark, inline SVG -->
      <div v-else-if="b.type === 'chart'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <svg viewBox="0 0 320 120" class="h-32 w-full" role="img" :aria-label="b.title || 'chart'" preserveAspectRatio="none">
          <line v-for="g in [0, 0.5, 1]" :key="g" x1="0" :y1="8 + g * 96" x2="320" :y2="8 + g * 96" stroke="var(--c-line)" stroke-width="1" />
          <template v-if="b.kind === 'area'">
            <path v-for="(seg, ai) in areaPaths(b)" :key="'a' + ai" :d="seg.d" :fill="seg.color" fill-opacity="0.26" :stroke="seg.color" stroke-width="1.5" stroke-linejoin="round" transform="translate(0 8)" />
          </template>
          <template v-else-if="b.kind === 'stacked-bar'">
            <rect v-for="(bar, bi) in stackedBars(b)" :key="'sb' + bi" :x="bar.x" :y="bar.y + 8" :width="bar.w" :height="bar.h" :fill="bar.color" opacity="0.85" />
          </template>
          <template v-else>
            <template v-for="(s, si) in b.series || []" :key="si">
              <!-- Scale per chart: a shared scale flattened small series next to big ones. -->
              <path v-if="b.kind !== 'bar'" :d="chartPath(s.values || [], 320, 96, chartScale([b]).min, chartScale([b]).max, b.kind).line" fill="none"
                :stroke="s.color || colorAt(si)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" transform="translate(0 8)" />
              <rect v-for="(bar, bi) in (b.kind === 'bar' ? chartPath(s.values || [], 320, 96, chartScale([b]).min, chartScale([b]).max, 'bar').bars : [])" :key="bi"
                :x="bar.x" :y="bar.y + 8" :width="bar.w" :height="bar.h" rx="2" :fill="s.color || colorAt(si)" opacity="0.85" />
            </template>
          </template>
        </svg>
        <div v-if="b.labels?.length" class="mt-1 flex justify-between text-[11px] text-faint tabular-nums">
          <span>{{ b.labels[0] }}</span><span>{{ b.labels.at(-1) }}</span>
        </div>
        <div class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
          <span v-for="(s, si) in b.series || []" :key="si" class="flex items-center gap-1.5">
            <span class="size-2 rounded-full" :style="{ background: s.color || colorAt(si) }" />
            {{ s.label }}<template v-if="b.unit"><span class="text-faint"> · {{ b.unit }}</span></template>
          </span>
        </div>
      </div>

      <!-- table -->
      <GenTable v-else-if="b.type === 'table'" :block="b" expandable class="my-0" @expand="expandedTable = b" />

      <!-- checklist -->
      <div v-else-if="b.type === 'checklist'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <ul class="flex flex-col gap-2">
          <li v-for="(it, ii) in checkItems(b)" :key="ii" class="flex items-start gap-2.5 text-[14px]">
            <Icon :name="it.done ? 'lucide:check-circle-2' : 'lucide:circle'" :class="['mt-0.5 size-4 shrink-0', it.done ? 'text-success' : 'text-faint']" aria-hidden="true" />
            <span class="min-w-0"><span :class="it.done ? 'text-muted line-through' : 'text-fg'">{{ it.text }}</span>
              <span v-if="it.hint" class="block text-[12px] text-faint">{{ it.hint }}</span></span>
          </li>
        </ul>
      </div>

      <!-- timeline -->
      <div v-else-if="b.type === 'timeline'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <ol class="relative flex flex-col gap-3 pl-5">
          <span class="absolute top-1 bottom-1 left-[7px] w-px bg-line" aria-hidden="true" />
          <li v-for="(ev, ei) in b.events || []" :key="ei" class="relative">
            <span :class="['absolute -left-5 top-1 size-3.5 rounded-full border-2 border-bg', ev.tone === 'success' ? 'bg-success' : ev.tone === 'warning' ? 'bg-warning' : ev.tone === 'danger' ? 'bg-danger' : 'bg-accent']" />
            <p class="text-[14px] font-medium text-fg">{{ ev.title }} <span v-if="ev.at" class="ml-1 text-[11px] font-normal text-faint">{{ ev.at }}</span></p>
            <p v-if="ev.text" class="text-[13px] leading-relaxed text-muted">{{ ev.text }}</p>
          </li>
        </ol>
      </div>

      <!-- cards -->
      <div v-else-if="b.type === 'cards'" class="grid gap-2 sm:grid-cols-2">
        <div v-for="(c, ci) in b.cards || []" :key="ci" :class="['rounded-2xl bg-surface-2/40 p-3.5', c.to && 'transition-colors hover:bg-surface-2']">
          <div class="flex items-start gap-3">
            <Icon v-if="c.icon" :name="c.icon" class="mt-0.5 size-4.5 shrink-0 text-accent" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <NuxtLink v-if="c.to" :to="c.to" class="press block min-w-0">
                <span class="block text-[14px] font-medium text-fg">{{ c.title }}</span>
                <span v-if="c.text" class="mt-0.5 block text-[12.5px] leading-relaxed text-muted">{{ c.text }}</span>
              </NuxtLink>
              <button
                v-else
                type="button"
                class="press block w-full min-w-0 rounded-lg text-left"
                :aria-expanded="isDetailOpen('card', ci, i)"
                :aria-label="`Details for ${c.title}`"
                @click="openDetail('card', ci, i)"
              >
                <span class="block text-[14px] font-medium text-fg">{{ c.title }}</span>
                <span v-if="c.text" class="mt-0.5 block text-[12.5px] leading-relaxed text-muted">{{ c.text }}</span>
              </button>
            </div>
            <button
              v-if="c.to"
              type="button"
              class="press grid size-7 shrink-0 place-items-center rounded-pill text-faint hover:bg-surface-3 hover:text-fg"
              :aria-expanded="isDetailOpen('card', ci, i)"
              :aria-label="`Details for ${c.title}`"
              @click="openDetail('card', ci, i)"
            >
              <Icon name="lucide:info" class="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <!-- progress -->
      <div v-else-if="b.type === 'progress'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <div class="mb-1.5 flex items-baseline justify-between text-[13px]"><span class="text-fg">{{ b.title || b.label }}</span><span class="font-semibold text-fg tabular-nums">{{ Math.round(b.percent ?? 0) }}%</span></div>
        <UiProgress :value="b.percent ?? 0" />
        <p v-if="b.hint" class="mt-1.5 text-[12px] text-faint">{{ b.hint }}</p>
      </div>

      <!-- key/value -->
      <dl v-else-if="b.type === 'kv'" class="grid min-w-0 gap-x-6 gap-y-2 rounded-2xl bg-surface-2/40 p-3.5 text-[13px] break-words sm:grid-cols-[auto_1fr]">
        <template v-for="(p, pi) in b.pairs || []" :key="pi">
          <dt class="min-w-0 break-words text-muted">{{ p.k }}</dt><dd class="min-w-0 break-words text-fg tabular-nums sm:text-right">{{ p.v }}</dd>
        </template>
      </dl>

      <!-- callout -->
      <div v-else-if="b.type === 'callout'" class="flex min-w-0 items-start gap-3 rounded-2xl bg-surface-2/40 p-3.5 text-[13.5px]">
        <span :class="['grid size-8 shrink-0 place-items-center rounded-xl', toneChip(b.tone)]">
          <Icon :name="toneIcon(b.tone)" class="size-4" aria-hidden="true" />
        </span>
        <div class="min-w-0 flex-1 pt-1 break-words"><p v-if="b.title" class="text-[13px] font-medium text-muted">{{ b.title }}</p><p :class="['min-w-0 break-words leading-relaxed', b.title ? 'mt-0.5 text-muted' : 'text-fg']">{{ b.text }}</p></div>
      </div>

      <!-- gallery: two per row on phones so a thumb stays legible, whole image never cropped -->
      <div v-else-if="b.type === 'gallery'" class="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <template v-for="(img, gi) in (b.images || []).slice(0, 9)" :key="gi">
          <a v-if="broken[img.url]" :href="img.url" target="_blank" rel="noopener noreferrer"
            class="press flex min-h-24 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line px-2 py-3 text-center text-[11.5px] text-faint hover:border-line-strong">
            <Icon name="lucide:image-off" class="size-4" aria-hidden="true" />
            <span class="line-clamp-2 break-all">{{ img.name || 'Image unavailable' }}</span>
            <Icon name="lucide:external-link" class="size-3.5" aria-hidden="true" />
          </a>
          <div v-else class="relative min-w-0">
            <button type="button" class="press block w-full min-w-0 overflow-hidden rounded-xl bg-surface-2"
              :aria-label="`Open ${img.name || 'image'}`" @click="emit('image', img.url, (b.images || []).slice(0, 9))">
              <img :src="img.url" :alt="img.name || 'Image'" class="block h-auto max-h-60 w-full object-contain" loading="lazy" decoding="async" @error="broken[img.url] = true; markBroken(img.url)">
            </button>
            <button type="button" class="press absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-pill bg-bg/80 text-fg shadow-sm hover:bg-surface-3"
              :aria-expanded="isDetailOpen('gallery', gi, i)" :aria-label="`Details for ${img.name || 'image'}`" @click.stop="openDetail('gallery', gi, i)">
              <Icon name="lucide:info" class="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </template>
      </div>

      <!-- links: clicking a row opens its detail; the external icon opens the page -->
      <div v-else-if="b.type === 'links'" class="flex flex-col gap-1.5">
        <div v-for="(l, li) in b.links || []" :key="li"
          class="flex min-w-0 items-center gap-0.5 rounded-xl bg-surface-2/40 text-[13px] transition-colors hover:bg-surface-2">
          <button type="button" class="press flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2 text-left"
            :title="l.hint ? `${l.label} — ${l.hint}` : l.label"
            :aria-expanded="isDetailOpen('link', li, i)"
            :aria-label="`Details for ${l.label}${l.hint ? ` (${l.hint})` : ''}`"
            @click="openDetail('link', li, i)">
            <Icon name="lucide:link" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-fg">{{ l.label }}</span>
            <span v-if="l.hint" class="hidden shrink-0 text-[11px] text-faint sm:inline">{{ l.hint }}</span>
          </button>
          <a :href="l.href" target="_blank" rel="noopener noreferrer"
            class="press grid size-11 shrink-0 place-items-center rounded-xl text-faint hover:bg-surface-3 hover:text-fg"
            :aria-label="`Open ${l.label}`" @click.stop>
            <Icon name="lucide:arrow-up-right" class="size-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      <!-- quick actions: chips that send a message once; the picked chip stays marked -->
      <div v-else-if="b.type === 'actions'" class="flex flex-wrap gap-2" role="group" :aria-label="pickedLabel(i) ? `Answered: ${pickedLabel(i)}` : 'Quick replies'">
        <button v-for="(a, ai) in b.actions || []" :key="ai" type="button"
          :disabled="!!pickedLabel(i) && !reusable(a.send)"
          :class="['flex items-center gap-1.5 rounded-pill px-3.5 py-2 text-[13px] font-medium transition-colors',
            pickedLabel(i) === a.label && !reusable(a.send) ? 'bg-accent-soft text-fg'
            : pickedLabel(i) && !reusable(a.send) ? 'cursor-default bg-surface-2/50 text-faint opacity-60'
            : 'press bg-surface-2/60 text-fg hover:bg-surface-2']"
          :title="a.label"
          :aria-label="`Send: ${a.label}`"
          :aria-pressed="pickedLabel(i) === a.label && !reusable(a.send) ? true : undefined"
          @click="pick(i, a.label, a.send || a.label)">
          <Icon :name="pickedLabel(i) === a.label && !reusable(a.send) ? 'lucide:check' : a.icon || 'lucide:arrow-right'" class="size-3.5 text-accent" aria-hidden="true" />{{ a.label }}
        </button>
      </div>

      <!-- followups: next-step chips; ChatMessageList renders these under the latest reply -->
      <div v-else-if="b.type === 'followups'" class="flex flex-wrap gap-2" role="group" aria-label="Suggested follow-ups">
        <button v-for="(it, fi) in checkItems(b)" :key="fi" type="button"
          class="press flex max-w-full items-center gap-1.5 rounded-pill bg-surface-2/60 px-3.5 py-2 text-[13px] font-medium text-fg hover:bg-surface-2"
          :title="it.text" :aria-label="`Send: ${it.text}`"
          @click="emit('action', it.text || '')">
          <Icon name="lucide:arrow-up-right" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />{{ it.text }}
        </button>
      </div>

      <!-- choices: expressive clickable cards, answered once -->
      <div v-else-if="b.type === 'choices'" class="grid gap-2 sm:grid-cols-2" role="group" :aria-label="pickedLabel(i) ? `Answered: ${pickedLabel(i)}` : 'Choices'">
        <button v-for="(c, ci) in b.choices || []" :key="ci" type="button"
          :disabled="!!pickedLabel(i)"
          :class="['flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors',
            pickedLabel(i) === c.title ? 'border-accent bg-accent-soft/40'
            : pickedLabel(i) ? 'cursor-default border-line bg-surface-2/50 opacity-50'
            : 'press border-line bg-surface-2/50 hover:border-accent hover:bg-accent-soft/40']"
          :title="c.title"
          :aria-label="c.text ? `${c.title} — ${c.text}` : c.title"
          :aria-pressed="pickedLabel(i) === c.title ? true : undefined"
          @click="pick(i, c.title, c.send || c.title)">
          <Icon :name="pickedLabel(i) === c.title ? 'lucide:check-circle-2' : c.icon || 'lucide:circle-dot'" class="mt-0.5 size-4.5 shrink-0 text-accent" aria-hidden="true" />
          <span class="min-w-0"><span class="block text-[14px] font-medium text-fg">{{ c.title }}</span>
            <span v-if="c.text" class="mt-0.5 block text-[12.5px] leading-relaxed text-muted">{{ c.text }}</span></span>
        </button>
      </div>

      <!-- gauge: one value against a range -->
      <div v-else-if="b.type === 'gauge'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="text-[14px] font-medium text-fg">{{ b.title }}</p>
        <svg viewBox="0 0 200 110" class="mx-auto mt-2 h-28 w-full max-w-64" role="img" :aria-label="`${b.title || 'Gauge'}: ${b.value}${b.max ? ` of ${b.max}` : ''}`">
          <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke="var(--c-surface-3)" stroke-width="10" stroke-linecap="round" />
          <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke="var(--c-accent)" stroke-width="10" stroke-linecap="round"
            :stroke-dasharray="`${(Math.min(1, Math.max(0, Number(b.value) / Number(b.max ?? 100) || 0)) * Math.PI * 80).toFixed(1)} 999`" />
        </svg>
        <p class="-mt-3 text-center text-2xl font-semibold tracking-tight text-fg tabular-nums">{{ b.value }}</p>
        <p v-if="b.max" class="text-center text-[12px] text-faint tabular-nums">of {{ b.max }}</p>
      </div>

      <!-- donut -->
      <div v-else-if="b.type === 'donut'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <div class="flex items-center gap-5">
          <svg viewBox="0 0 100 100" class="size-28 shrink-0" role="img" :aria-label="b.title || 'donut'">
            <circle cx="50" cy="50" r="40" fill="none" stroke="var(--c-surface-3)" stroke-width="14" />
            <circle v-for="(arc, ai) in donutArcs(b.segments || [])" :key="ai" cx="50" cy="50" r="40" fill="none" :stroke="arc.color" stroke-width="14"
              :stroke-dasharray="`${(arc.sweep / 360) * 251.3} 251.3`" :transform="`rotate(${arc.start - 90} 50 50)`" />
            <text x="50" y="55" text-anchor="middle" fill="var(--c-fg)" font-size="16" font-weight="600" style="font-variant-numeric: tabular-nums">{{ segTotal(b.segments || []) }}</text>
          </svg>
          <ul class="flex min-w-0 flex-1 flex-col gap-1.5 text-[13px]">
            <li v-for="(arc, ai) in donutArcs(b.segments || [])" :key="ai" class="flex items-center gap-2">
              <span class="size-2.5 shrink-0 rounded-full" :style="{ background: arc.color }" /><span class="truncate text-fg">{{ arc.label }}</span>
              <span class="ml-auto pl-2 text-faint tabular-nums">{{ Math.round((arc.value / (segTotal(b.segments || []) || 1)) * 100) }}%</span>
            </li>
          </ul>
        </div>
      </div>

      <!-- heatmap: one row per week, cells placed by weekday so day/week stay aligned -->
      <div v-else-if="b.type === 'heatmap'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <div class="w-max" role="img" :aria-label="b.title || 'Activity heatmap'">
          <div class="grid grid-cols-[repeat(7,1.5rem)] gap-1">
            <span v-for="(d, di) in ['M','T','W','T','F','S','S']" :key="di" class="text-center text-[10px] text-faint" aria-hidden="true">{{ d }}</span>
          </div>
          <div v-for="(row, ri) in heatRows(b)" :key="ri" class="mt-1 grid grid-cols-[repeat(7,1.5rem)] gap-1">
            <span
              v-for="(cell, ci) in row"
              :key="ci"
              :class="['size-6 rounded-md', heatLevel(cell?.value, heatMax(b))]"
              :title="cell ? (cell.value == null ? 'No data' : String(cell.value)) : 'No data'"
              :aria-label="cell ? `${cell.day} week ${cell.week}: ${cell.value == null ? 'no data' : cell.value}` : 'No data'"
            />
          </div>
        </div>
        <div class="mt-3 flex items-center gap-1 text-[11px] text-faint" aria-hidden="true">
          <span class="mr-1">Less</span>
          <span v-for="lvl in ['bg-surface-3', 'bg-accent/20', 'bg-accent/40', 'bg-accent/65', 'bg-accent']" :key="lvl" :class="['size-3 rounded-[3px]', lvl]" />
          <span class="ml-1">More</span>
        </div>
      </div>

      <!-- kanban -->
      <div v-else-if="b.type === 'kanban'" class="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 sm:grid sm:snap-none sm:grid-cols-3 sm:overflow-visible sm:pb-0">
        <div v-for="(col, ci) in kanbanColumns(b)" :key="ci" class="w-[78%] min-w-[78%] shrink-0 snap-start rounded-2xl bg-surface-2/40 p-3 sm:w-auto sm:min-w-0">
          <p class="mb-2 flex items-center justify-between text-[13px] font-medium text-fg">{{ col.title }}<span class="text-[12px] font-normal text-faint tabular-nums">{{ col.items.length }}</span></p>
          <div class="flex flex-col gap-1.5">
            <p v-for="(it, ii) in col.items" :key="ii" class="min-w-0 break-words rounded-xl bg-surface/70 px-2.5 py-1.5 text-[12.5px] text-fg">{{ it }}</p>
          </div>
        </div>
      </div>

      <!-- flow: layered process boxes with arrows -->
      <div v-else-if="b.type === 'flow'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <div class="flex gap-2 overflow-x-auto pb-1">
          <div v-for="(layer, li) in flowLayers(b)" :key="li" class="flex min-w-36 flex-1 flex-col gap-2">
            <div v-for="(n, ni) in layer" :key="ni" class="min-w-0 rounded-xl bg-surface/70 px-2.5 py-2">
              <p class="text-[12.5px] font-medium text-fg">{{ n.label }}</p>
              <p v-if="n.kind" class="text-[11px] text-faint">{{ n.kind }}</p>
              <p v-for="(o, oi) in n.out" :key="oi" class="mt-1 flex gap-1 text-[11px] text-muted">
                <span class="shrink-0 text-accent" aria-hidden="true">→</span>
                <span class="min-w-0 truncate">{{ o.label }}<template v-if="o.hint"> · {{ o.hint }}</template></span>
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- funnel: taper bars with conversion -->
      <div v-else-if="b.type === 'funnel'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <div class="flex flex-col gap-1.5">
          <div v-for="(s, si) in funnelRows(b)" :key="si" class="flex items-center gap-2">
            <span class="w-20 shrink-0 truncate text-[12px] text-muted">{{ s.label }}</span>
            <div class="h-7 min-w-0 flex-1 rounded-md bg-surface-2">
              <div class="h-7 rounded-md bg-accent/80 transition-[width] duration-300" :style="{ width: `${s.width}%` }" />
            </div>
            <span class="w-14 shrink-0 text-right text-[12px] text-fg tabular-nums">{{ s.value }}</span>
            <span class="w-10 shrink-0 text-right text-[11px] text-faint tabular-nums">{{ si === 0 ? '—' : `${s.pct}%` }}</span>
          </div>
        </div>
      </div>

      <!-- treemap: squarified area proportions -->
      <div v-else-if="b.type === 'treemap'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <svg viewBox="0 0 320 180" class="h-44 w-full" role="img" :aria-label="b.title || 'Treemap'">
          <g v-for="(t, ti) in treemapRects(b)" :key="ti">
            <rect :x="t.x" :y="t.y" :width="Math.max(0, t.w)" :height="Math.max(0, t.h)" rx="3" :fill="t.color" fill-opacity="0.26" stroke="var(--c-bg)" stroke-width="1" />
            <text v-if="t.w > 26 && t.h > 14" :x="t.x + 5" :y="t.y + 14" fill="var(--c-fg)" font-size="10">{{ tileText(t) }}</text>
            <text v-if="t.w > 34 && t.h > 28" :x="t.x + 5" :y="t.y + 26" fill="var(--c-muted)" font-size="9">{{ t.value }}</text>
          </g>
        </svg>
      </div>

      <!-- radar: spider chart -->
      <div v-else-if="b.type === 'radar'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <svg viewBox="0 0 240 236" class="h-56 w-full" role="img" :aria-label="b.title || 'Radar'">
          <polygon v-for="(ring, ri) in radarPlot(b).rings" :key="ri" :points="ring.points" fill="none" stroke="var(--c-line)" stroke-width="1" />
          <line v-for="(ln, li) in radarPlot(b).spokes" :key="`s${li}`" :x1="ln.x1" :y1="ln.y1" :x2="ln.x2" :y2="ln.y2" stroke="var(--c-line)" stroke-width="1" />
          <polygon :points="radarPlot(b).polygon" fill="var(--c-accent)" fill-opacity="0.26" stroke="var(--c-accent)" stroke-width="2" stroke-linejoin="round" />
          <text v-for="(t, ti) in radarPlot(b).labels" :key="`t${ti}`" :x="t.x" :y="t.y" :text-anchor="t.anchor" fill="var(--c-muted)" font-size="9.5">{{ t.text }}</text>
        </svg>
      </div>

      <!-- scatter: points with axes -->
      <div v-else-if="b.type === 'scatter'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <div class="overflow-x-auto">
          <svg viewBox="0 0 320 152" class="h-44 w-full min-w-64" role="img" :aria-label="b.title || 'Scatter'">
            <line v-for="(t, ti) in scatterPlot(b).yticks" :key="`yg${ti}`" x1="34" :y1="t.y" x2="312" :y2="t.y" stroke="var(--c-line)" stroke-width="1" />
            <text v-for="(t, ti) in scatterPlot(b).yticks" :key="`yt${ti}`" x="30" :y="t.y + 3" text-anchor="end" fill="var(--c-faint)" font-size="8.5">{{ t.text }}</text>
            <text v-for="(t, ti) in scatterPlot(b).xticks" :key="`xt${ti}`" :x="t.x" y="148" text-anchor="middle" fill="var(--c-faint)" font-size="8.5">{{ t.text }}</text>
            <circle v-for="(d, di) in scatterPlot(b).dots" :key="`d${di}`" :cx="d.cx" :cy="d.cy" r="3.4" :fill="d.color" fill-opacity="0.9" />
          </svg>
        </div>
        <div class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-faint">
          <span v-for="(g, gi) in b.series || []" :key="gi" class="flex items-center gap-1.5">
            <span class="size-2 rounded-full" :style="{ background: g.color || colorAt(gi) }" />{{ g.label }}
          </span>
        </div>
      </div>

      <!-- waterfall: cumulative change per step -->
      <div v-else-if="b.type === 'waterfall'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <svg viewBox="0 0 320 150" class="h-40 w-full" role="img" :aria-label="b.title || 'Waterfall'">
          <line x1="0" :y1="waterfallPlot(b).zero" x2="320" :y2="waterfallPlot(b).zero" stroke="var(--c-line)" stroke-width="1" />
          <g v-for="(bar, bi) in waterfallPlot(b).bars" :key="bi">
            <rect :x="bar.x" :y="bar.y" :width="bar.w" :height="bar.h" rx="2" :fill="bar.color" opacity="0.85" />
            <text :x="bar.center" :y="bar.y - 3" text-anchor="middle" fill="var(--c-muted)" font-size="8.5">{{ bar.value }}</text>
            <text :x="bar.center" y="142" text-anchor="middle" fill="var(--c-faint)" font-size="9">{{ bar.short }}</text>
          </g>
        </svg>
      </div>

      <!-- bullet: one KPI against a target -->
      <div v-else-if="b.type === 'bullet'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <div class="flex items-baseline justify-between gap-2">
          <p class="min-w-0 truncate text-[12px] text-muted">{{ b.title }}</p>
          <p class="shrink-0 text-[15px] font-semibold text-fg tabular-nums">{{ b.value }}<span class="text-[11px] font-normal text-faint"> / {{ b.max ?? 100 }}</span></p>
        </div>
        <div class="relative mt-2 h-3 rounded-pill bg-surface-3">
          <div class="h-3 rounded-pill bg-accent" :style="{ width: `${Math.min(100, (Number(b.value) / Math.max(1, Number(b.max ?? 100))) * 100)}%` }" />
          <span v-if="typeof b.target === 'number'" class="absolute inset-y-0 w-0.5 bg-fg" :style="{ left: `${Math.min(100, (b.target / Math.max(1, Number(b.max ?? 100))) * 100)}%` }" />
        </div>
        <p v-if="b.hint" class="mt-1.5 text-[11.5px] text-faint">{{ b.hint }}<template v-if="typeof b.target === 'number'"> · target {{ b.target }}</template></p>
      </div>

      <!-- tree: indented hierarchy -->
      <div v-else-if="b.type === 'tree'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <ul class="flex flex-col gap-0.5">
          <li v-for="(r, ri) in treeRows(b.root)" :key="ri" class="flex items-center gap-1" :style="{ paddingLeft: `${r.depth * 16}px` }">
            <span v-if="r.depth" class="w-3 shrink-0 font-mono text-[11px] text-faint" aria-hidden="true">{{ r.last ? '└' : '├' }}</span>
            <span class="text-[13px]" :class="r.depth ? 'text-muted' : 'font-medium text-fg'">{{ r.label }}</span>
          </li>
        </ul>
      </div>

      <!-- stepper: numbered progress -->
      <div v-else-if="b.type === 'stepper'" class="overflow-x-auto rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <div class="flex min-w-max items-start">
          <div v-for="(s, si) in b.steps || []" :key="si" class="flex min-w-24 flex-col items-center">
            <div class="flex w-full items-center">
              <span class="h-px flex-1" :class="si > 0 ? (s.status === 'todo' ? 'bg-line' : 'bg-accent') : 'bg-transparent'" />
              <span :class="['flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold',
                s.status === 'done' ? 'border-accent bg-accent text-accent-fg' : s.status === 'current' ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface-2 text-faint']">{{ s.status === 'done' ? '✓' : si + 1 }}</span>
              <span class="h-px flex-1" :class="si < (b.steps || []).length - 1 ? ((b.steps?.[si + 1]?.status === 'todo') ? 'bg-line' : 'bg-accent') : 'bg-transparent'" />
            </div>
            <p class="mt-1 px-1 text-center text-[12px]" :class="s.status === 'todo' ? 'text-muted' : 'font-medium text-fg'">{{ s.label }}</p>
            <p v-if="s.hint" class="px-1 text-center text-[10.5px] text-faint">{{ s.hint }}</p>
          </div>
        </div>
      </div>

      <!-- comparison: two sides plus a verdict -->
      <div v-else-if="b.type === 'comparison'" class="min-w-0 rounded-2xl bg-surface-2/40 p-3.5 break-words">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <div class="grid gap-2 sm:grid-cols-2">
          <div class="min-w-0">
            <p class="text-[13px] font-semibold text-fg">{{ b.left?.title }}</p>
            <ul class="mt-1.5 flex flex-col gap-1">
              <li v-for="(p, pi) in b.left?.points || []" :key="pi" class="flex gap-1.5 text-[12.5px] leading-relaxed text-muted">
                <span class="shrink-0 text-faint" aria-hidden="true">·</span><span class="min-w-0 break-words">{{ p }}</span>
              </li>
            </ul>
          </div>
          <div class="min-w-0">
            <p class="text-[13px] font-semibold text-fg">{{ b.right?.title }}</p>
            <ul class="mt-1.5 flex flex-col gap-1">
              <li v-for="(p, pi) in b.right?.points || []" :key="pi" class="flex gap-1.5 text-[12.5px] leading-relaxed text-muted">
                <span class="shrink-0 text-faint" aria-hidden="true">·</span><span class="min-w-0 break-words">{{ p }}</span>
              </li>
            </ul>
          </div>
        </div>
        <p v-if="b.verdict" class="mt-2 min-w-0 rounded-xl bg-accent-soft px-3 py-2 text-[13px] break-words text-fg"><span class="font-semibold">Verdict:</span> {{ b.verdict }}</p>
      </div>

      <!-- summary: quiet surface card, tone icon, headline -->
      <div v-else-if="b.type === 'summary'" class="min-w-0 rounded-2xl bg-surface-2/40 px-3.5 py-3 break-words">
        <div class="flex items-start gap-2.5">
          <span :class="['grid size-7 shrink-0 place-items-center rounded-lg', toneChip(b.tone)]">
            <Icon :name="toneIcon(b.tone)" class="size-4" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="min-w-0 text-[15px] font-medium text-fg">{{ b.headline || b.title }}</p>
            <ul class="mt-1.5 flex flex-col gap-1">
              <li v-for="(p, pi) in b.points || []" :key="pi" class="flex gap-2 text-[13px] leading-relaxed text-muted">
                <span class="shrink-0 text-faint" aria-hidden="true">·</span><span class="min-w-0 break-words">{{ p }}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>

      <!-- gantt: bars on a relative timeline -->
      <div v-else-if="b.type === 'gantt'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <div class="flex flex-col gap-1">
          <div v-for="(row, ri) in ganttPlot(b).rows" :key="ri" class="flex items-center gap-2">
            <span class="w-24 shrink-0 truncate text-[11.5px] text-muted">{{ row.label }}</span>
            <div class="relative h-3.5 min-w-0 flex-1 rounded-sm bg-surface-2/60">
              <div class="absolute inset-y-0 rounded-sm bg-accent/80" :style="{ left: `${row.left}%`, width: `${row.width}%` }" />
            </div>
            <span class="w-20 shrink-0 text-right text-[10.5px] text-faint">{{ row.range }}</span>
          </div>
        </div>
        <div class="mt-1 flex justify-between text-[10px] text-faint"><span>{{ ganttPlot(b).startLabel }}</span><span>{{ ganttPlot(b).endLabel }}</span></div>
      </div>

      <!-- matrix: 2×2 quadrant plot -->
      <div v-else-if="b.type === 'matrix'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p v-if="b.title" class="mb-2.5 text-[13px] font-medium text-muted">{{ b.title }}</p>
        <svg viewBox="0 0 240 240" class="h-60 w-full" role="img" :aria-label="b.title || 'Matrix'">
          <rect x="20" y="20" width="100" height="100" rx="6" fill="var(--c-warning-soft)" fill-opacity="0.5" />
          <rect x="120" y="20" width="100" height="100" rx="6" fill="var(--c-danger-soft)" fill-opacity="0.5" />
          <rect x="20" y="120" width="100" height="100" rx="6" fill="var(--c-surface-2)" fill-opacity="0.5" />
          <rect x="120" y="120" width="100" height="100" rx="6" fill="var(--c-success-soft)" fill-opacity="0.5" />
          <line x1="120" y1="20" x2="120" y2="220" stroke="var(--c-line-strong)" stroke-width="1" />
          <line x1="20" y1="120" x2="220" y2="120" stroke="var(--c-line-strong)" stroke-width="1" />
          <g v-for="(d, di) in matrixDots(b)" :key="di">
            <circle :cx="d.cx" :cy="d.cy" r="4.2" :fill="d.color" fill-opacity="0.9" />
            <text :x="d.cx + 7" :y="d.cy + 3" fill="var(--c-muted)" font-size="9">{{ d.label }}</text>
          </g>
          <text x="120" y="235" text-anchor="middle" fill="var(--c-faint)" font-size="9">{{ b.xAxis || 'x' }}</text>
          <text x="9" y="120" :transform="'rotate(-90 9 120)'" text-anchor="middle" fill="var(--c-faint)" font-size="9">{{ b.yAxis || 'y' }}</text>
        </svg>
      </div>

      <!-- quote: typographic mark and attribution, no stripe -->
      <blockquote v-else-if="b.type === 'quote'" class="relative min-w-0 rounded-2xl bg-surface-2/40 py-3 pr-4 pl-10 break-words">
        <span class="absolute top-1.5 left-3 text-[26px] leading-none text-accent" aria-hidden="true">“</span>
        <p class="min-w-0 break-words text-[15px] leading-relaxed text-fg">{{ b.text }}</p>
        <p v-if="b.by" class="mt-1.5 text-[12px] text-faint">— {{ b.by }}</p>
      </blockquote>

      <!-- audio player -->
      <div v-else-if="b.type === 'audio'" class="rounded-2xl bg-surface-2/40 p-3.5">
        <p class="mb-2.5 flex items-center gap-2 text-[13px] font-medium text-muted"><Icon name="lucide:volume-2" class="size-4 text-muted" aria-hidden="true" />{{ b.title || 'Audio' }}</p>
        <audio v-if="b.src" :src="b.src" controls preload="metadata" class="w-full" />
        <p v-else class="text-[13px] text-faint">No audio to play.</p>
      </div>

      <!-- unified diff -->
      <div v-else-if="b.type === 'diff'" class="overflow-hidden rounded-2xl bg-surface-2/40">
        <pre class="max-h-72 overflow-auto bg-surface-2 p-3 font-mono text-[12px] leading-relaxed"><code>
<span v-for="(line, li) in (b.diff || b.text || '').split('\n')" :key="li" :class="line.startsWith('+') ? 'text-success' : line.startsWith('-') ? 'text-danger' : line.startsWith('@@') ? 'text-accent' : 'text-muted'">{{ line }}
</span></code></pre>
      </div>

      <!-- map (OpenStreetMap embed from coordinates) -->
      <div v-else-if="b.type === 'map'" class="overflow-hidden rounded-2xl bg-surface-2/40">
        <template v-if="osmSrc(b)">
          <div class="relative">
            <iframe
              :src="osmSrc(b)!"
              sandbox="allow-scripts allow-popups allow-same-origin"
              loading="lazy"
              referrerpolicy="no-referrer-when-downgrade"
              allowfullscreen
              class="h-56 w-full bg-white"
              :title="b.title || 'Map'"
              @load="frameOk(i)"
              @error="frameFailed(i)"
            />
            <div v-if="frameState[i] === 'failed'" class="absolute inset-0 grid place-items-center bg-surface-2/95 px-4 text-center">
              <div>
                <p class="text-[13px] font-medium text-fg">Map couldn't load here</p>
                <a :href="mapLink(b)" target="_blank" rel="noopener noreferrer" class="mt-1 inline-block text-[12.5px] text-accent underline underline-offset-2">Open in Maps</a>
              </div>
            </div>
          </div>
          <div class="flex items-center justify-between gap-2 px-3 pb-1 text-[12px] text-faint">
            <button type="button" class="press inline-flex min-h-11 min-w-0 items-center truncate text-left hover:text-fg" :aria-label="`Details for ${b.title || 'map'}`" :aria-expanded="isDetailOpen('map', 0, i)" @click="openDetail('map', 0, i)">{{ b.title || 'Map' }}</button>
            <div class="flex shrink-0 items-center gap-3">
              <button type="button" class="press inline-flex min-h-11 items-center text-muted hover:text-fg" :aria-expanded="isDetailOpen('map', 0, i)" @click="openDetail('map', 0, i)">Details</button>
              <a :href="mapLink(b)" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center text-accent underline-offset-2 hover:underline">Open</a>
            </div>
          </div>
        </template>
        <div v-else class="flex items-center gap-2 p-3.5 text-[13px] text-faint">
          <Icon name="lucide:map-pin" class="size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 truncate">{{ b.title || 'Map' }} · No location to show.</span>
        </div>
      </div>

            <!-- known frame-friendly embed (sandboxed, https only) -->
      <div v-else-if="b.type === 'embed' && embedSrc(b)" class="overflow-hidden rounded-2xl bg-surface-2/40">
        <div class="relative">
          <iframe
            :src="embedSrc(b)!"
            sandbox="allow-scripts allow-popups allow-presentation"
            loading="lazy"
            referrerpolicy="no-referrer-when-downgrade"
            allowfullscreen
            class="h-72 w-full bg-white"
            :title="b.title || 'Embed'"
            @load="frameOk(i)"
            @error="frameFailed(i)"
          />
          <div v-if="frameState[i] === 'failed'" class="absolute inset-0 grid place-items-center bg-surface-2/95 px-4 text-center">
            <div>
              <p class="text-[13px] font-medium text-fg">This embed didn't load</p>
              <a :href="embedSrc(b)!" target="_blank" rel="noopener noreferrer" class="mt-1 inline-block text-[12.5px] text-accent underline underline-offset-2">Open externally</a>
            </div>
          </div>
        </div>
        <div class="flex items-center justify-between gap-2 bg-surface-2 px-3 py-2 text-[12px] text-faint">
          <span class="truncate">{{ b.title || embedHost(b) }}</span>
          <a :href="embedSrc(b)!" target="_blank" rel="noopener noreferrer" class="shrink-0 text-accent underline-offset-2 hover:underline">Open externally</a>
        </div>
      </div>

      <!-- unknown host: a link card, never a blocked iframe -->
      <div v-else-if="b.type === 'embed' && embedUrl(b)" class="flex items-center gap-3 rounded-2xl bg-surface-2/40 p-3">
        <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-3 text-faint"><Icon name="lucide:external-link" class="size-4" aria-hidden="true" /></span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[13.5px] font-medium text-fg">{{ b.title || embedHost(b) }}</span>
          <span class="block truncate text-[12px] text-muted">{{ embedHost(b) }} · This site doesn't allow embedding</span>
        </span>
        <a :href="embedUrl(b)!.href" target="_blank" rel="noopener noreferrer" class="press shrink-0 rounded-pill bg-surface-2 px-2.5 py-1 text-[12px] text-fg hover:bg-surface-3 hover:text-accent">Open</a>
      </div>

      <div v-else-if="b.type === 'embed'" class="flex items-center gap-2 rounded-2xl bg-surface-2/40 p-3.5 text-[13px] text-faint">
        <Icon name="lucide:external-link" class="size-4 shrink-0" aria-hidden="true" />
        <span class="min-w-0 truncate">{{ b.title || 'Embed' }} · Nothing to embed.</span>
      </div>

      <!-- session picker: the agent proposes existing conversations; the whole row opens one -->
      <div v-else-if="b.type === 'sessions'" class="overflow-hidden rounded-2xl bg-surface-2/40">
        <div class="px-3 pt-2.5 pb-2">
          <p class="text-[13px] font-medium text-muted">{{ b.title || 'Which chat should this go in?' }}</p>
          <p v-if="b.description" class="mt-0.5 text-[12.5px] text-muted">{{ b.description }}</p>
        </div>
        <div class="max-h-64 overflow-y-auto">
          <template v-for="row in sessionRows(b)" :key="row.divider ? `${row.key}-divider` : row.key">
          <p v-if="row.divider" class="px-3 pt-2 pb-1 text-[12px] font-medium text-faint">Recent chats</p>
          <NuxtLink
            v-else
            :to="sessionHref(row.key)"
            class="press flex min-h-11 items-center gap-2.5 px-3 py-2 transition-colors hover:bg-surface-2 focus-visible:bg-surface-2"
            :aria-label="`Open ${row.title || 'untitled chat'}`"
          >
            <UiAgentAvatar v-if="row.agentId" :id="row.agentId" :name="row.title || row.key" :size="24" />
            <span v-else class="size-2.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[13px] font-medium text-fg">{{ row.title || 'Untitled chat' }}</span>
              <span class="block truncate text-[12px] text-faint">
                <span v-if="row.updatedAt">{{ sessionTime(row.updatedAt) }}</span>
                <span v-if="row.updatedAt && row.snippet"> · </span>
                <span v-if="row.snippet">{{ row.snippet }}</span>
              </span>
            </span>
            <Icon name="lucide:chevron-right" class="size-4 shrink-0 text-faint" aria-hidden="true" />
          </NuxtLink>
          </template>
          <p v-if="!sessionRows(b).length" class="px-3 py-3 text-[13px] text-muted">No related chats yet — start one</p>
        </div>
        <div class="px-3 py-1">
          <button type="button" class="press min-h-11 text-[13px] text-muted underline-offset-2 hover:text-fg hover:underline" aria-label="Start a new chat" @click="router.push('/')">New chat</button>
        </div>
      </div>


      <!-- action cards and rich display cards (app/components/chat/gen); string compares keep vue-tsc happy before the union lists them -->
      <GenConfirm v-else-if="(b.type as string) === 'confirm'" :block="b" :block-id="blockIds[i]!" @action="(t: string) => emit('action', t)" />
      <GenDraft v-else-if="(b.type as string) === 'draft'" :block="b" :block-id="blockIds[i]!" @action="(t: string) => emit('action', t)" />
      <GenForm v-else-if="(b.type as string) === 'form'" :block="b" :block-id="blockIds[i]!" @action="(t: string) => emit('action', t)" />
      <GenPoll v-else-if="(b.type as string) === 'poll'" :block="b" :block-id="blockIds[i]!" @action="(t: string) => emit('action', t)" />
      <GenEvent v-else-if="(b.type as string) === 'event'" :block="b" :block-id="blockIds[i]!" @action="(t: string) => emit('action', t)" @detail="openDetail('event', 0, i)" />
      <GenProduct v-else-if="(b.type as string) === 'product'" :block="b" :block-id="blockIds[i]!" @action="(t: string) => emit('action', t)" @detail="openDetail('product', 0, i)" />
      <GenWeather v-else-if="(b.type as string) === 'weather'" :block="b" :block-id="blockIds[i]!" @action="(t: string) => emit('action', t)" />
      <GenContact v-else-if="(b.type as string) === 'contact'" :block="b" :block-id="blockIds[i]!" @action="(t: string) => emit('action', t)" />
      <GenCode v-else-if="(b.type as string) === 'code'" :block="b" :block-id="blockIds[i]!" />
      <GenTerminal v-else-if="(b.type as string) === 'terminal'" :block="b" :block-id="blockIds[i]!" />
      <GenTestResults v-else-if="(b.type as string) === 'test-results'" :block="b" :block-id="blockIds[i]!" />
      <GenSources v-else-if="(b.type as string) === 'sources'" :block="b" :block-id="blockIds[i]!" @detail="(si: number) => openDetail('source', si, i)" />
      <GenPlace v-else-if="(b.type as string) === 'place'" :block="b" :block-id="blockIds[i]!" @action="(t: string) => emit('action', t)" @image="forwardImage" @detail="openDetail('place', 0, i)" />
      <GenOffers v-else-if="(b.type as string) === 'offers'" :block="b" :block-id="blockIds[i]!" @detail="(oi: number) => openDetail('offer', oi, i)" />
      <GenRecipe v-else-if="(b.type as string) === 'recipe'" :block="b" :block-id="blockIds[i]!" @image="forwardImage" />
      <GenItinerary v-else-if="(b.type as string) === 'itinerary'" :block="b" :block-id="blockIds[i]!" />
      <GenReceipt v-else-if="(b.type as string) === 'receipt'" :block="b" :block-id="blockIds[i]!" />
      <GenFiles v-else-if="(b.type as string) === 'files'" :block="b" :block-id="blockIds[i]!" />
      <GenBeforeAfter v-else-if="(b.type as string) === 'before-after'" :block="b" :block-id="blockIds[i]!" @image="forwardImage" />
      <GenFlashcards v-else-if="(b.type as string) === 'flashcards'" :block="b" :block-id="blockIds[i]!" />

      <!-- browser handoff: a bot wall needs the human, in a real UI browser -->
      <div v-else-if="b.type === 'browser' || b.type === 'handoff'" class="overflow-hidden rounded-2xl border" :class="browserResolved(i) ? 'border-success/40 bg-success-soft/30' : 'border-warning/40 bg-warning-soft/40'">
        <div class="flex items-start gap-3 p-3.5">
          <span class="grid size-9 shrink-0 place-items-center rounded-xl" :class="browserResolved(i) ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'">
            <Icon :name="browserResolved(i) ? 'lucide:circle-check' : 'lucide:shield-question'" class="size-5" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="m-0 text-[13.5px] font-semibold text-fg">{{ browserResolved(i) ? 'Solved · page sent to the chat' : (b.title || 'This page needs a human check') }}</p>
            <p v-if="!browserResolved(i)" class="mt-0.5 text-[12.5px] leading-relaxed text-muted">{{ b.reason || 'The agent hit a bot check and cannot continue on its own.' }}</p>
            <p class="mt-1 truncate font-mono text-[11.5px] text-faint">{{ browserHostOf(b) }}</p>
            <p v-if="!browserResolved(i) && browserDigest(b)" class="mt-1 text-[11.5px] text-success">You already sent this site's page to the chat — ask me and I'll reuse it.</p>
          </div>
        </div>
        <div v-if="browserResolved(i)" class="flex items-center gap-2 border-t border-success/30 px-3.5 py-2.5">
          <button type="button" class="press rounded-pill px-2.5 py-1 text-[12px] text-muted hover:bg-success-soft hover:text-fg disabled:opacity-40" :disabled="!browserHref(b.url) || browserHandoff.state.opening" @click="solveInBrowser(b, i)">Open again</button>
        </div>
        <div v-else class="flex flex-wrap items-center gap-2 border-t border-warning/30 px-3.5 py-2.5">
          <UiButton size="sm" variant="solid" icon="lucide:monitor" :disabled="!browserHref(b.url) || browserHandoff.state.opening" :loading="browserHandoff.state.opening" @click="solveInBrowser(b, i)">{{ browserHandoff.state.opening ? 'Opening browser…' : 'Solve in browser' }}</UiButton>
          <UiButton size="sm" icon="lucide:link" :disabled="!browserHref(b.url)" @click="copyBrowserLink(b)">Copy link</UiButton>
          <UiMenu :items="browserMenu(b, i)" label="More ways to open" />
          <span class="ml-auto text-[11px] text-faint">The page runs in a real browser here, not in my browser.</span>
        </div>
      </div>
      <!-- raw HTML artifact: only when the user opted in (Settings → Appearance) -->
      <iframe v-else-if="b.type === 'html' && b.html && htmlOn" :srcdoc="b.html" sandbox="allow-scripts" class="h-72 w-full rounded-2xl bg-white" />
    </template>

    <!-- Card detail: extra fields not on the card, plus an on-demand disposable lookup -->
    <CardDetailSheet
      v-if="detailBlock"
      :key="`${detail.kind}:${detail.blockIndex}:${detail.itemIndex}`"
      v-model:open="detail.open"
      :block="detailBlock"
      :kind="detail.kind"
      :item-index="detail.itemIndex"
      :session-key="chatKey"
      @action="(t: string) => emit('action', t)"
      @image="forwardImage"
    />

    <Teleport to="body">
      <Transition name="fade">
        <div v-if="expandedTable" class="fixed inset-0 z-[var(--z-fullscreen)] flex flex-col gap-3 bg-bg p-3 sm:p-5" role="dialog" aria-modal="true" aria-label="Expanded table">
          <div class="flex shrink-0 items-center justify-between gap-3">
            <p class="min-w-0 truncate text-[15px] font-semibold text-fg">{{ expandedTable.title || 'Table' }}</p>
            <UiButton ref="closeTableBtn" size="sm" variant="soft" icon="lucide:x" @click="expandedTable = null">Close</UiButton>
          </div>
          <div class="min-h-0 flex-1">
            <GenTable :block="expandedTable" fill />
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
