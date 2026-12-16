// Card detail model: what a detail view can add beyond what the card already shows.
// Pure data helpers (Node-testable) plus per-card-type prompt builders for on-demand lookups.
import type { GenBlock } from './genui.ts'
import { buildEphemeralPrompt } from './ephemeral.ts'

export type CardDetailKind = 'card' | 'place' | 'product' | 'offer' | 'link' | 'event' | 'source' | 'gallery' | 'map'

export interface DetailPair { k: string; v: string }
export interface DetailLink { label: string; href: string; hint?: string }
export interface DetailImage { url: string; name?: string }
export interface DetailSource { title: string; url: string; site?: string; date?: string; snippet?: string }
export interface DetailMap { lat: number; lon: number; href: string }

export interface DetailExtra {
  description: string
  pairs: DetailPair[]
  points: string[]
  pros: string[]
  cons: string[]
  links: DetailLink[]
  images: DetailImage[]
  sources: DetailSource[]
  attendees: string[]
  map: DetailMap | null
  hasExtra: boolean
}

export interface CardPromptContext {
  chatTitle?: string
  project?: string
  recap?: string[]
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): string =>
  typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
const first = (o: Obj, keys: string[]): unknown => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]
  return undefined
}
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!?;:,]+$/, '')
const humanize = (key: string) => {
  const spaced = key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim()
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : ''
}
const safeHttp = (v: unknown): string => {
  const s = text(v)
  if (!s) return ''
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : ''
  } catch { return '' }
}
const safeMedia = (v: unknown): string => {
  const s = text(v)
  if (!s) return ''
  if (/^\/api\/sessions\/[^/?#]+\/media\/[^/?#]+/.test(s)) return s
  return safeHttp(s)
}

function ratingText(v: unknown): string {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n.toFixed(1) : ''
}
function reviewsText(v: unknown): string {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : ''
}

function listTexts(v: unknown, max = 12, cap = 400): string[] {
  const arr = Array.isArray(v) ? v : typeof v === 'string' ? [v] : []
  const out: string[] = []
  for (const raw of arr) {
    if (out.length >= max) break
    const s = isObj(raw)
      ? text(first(raw, ['text', 'label', 'title', 'name', 'value']))
      : text(raw)
    if (s) out.push(clip(s, cap))
  }
  return out
}

function listPairs(v: unknown, max = 12): DetailPair[] {
  const out: DetailPair[] = []
  const push = (k: unknown, val: unknown) => {
    const key = clip(text(k), 60)
    const value = clip(text(val), 400)
    if (!key || !value || out.length >= max) return
    out.push({ k: key, v: value })
  }
  if (Array.isArray(v)) {
    for (const raw of v) {
      if (out.length >= max) break
      if (isObj(raw)) push(first(raw, ['k', 'key', 'label', 'name', 'title', 'field']), first(raw, ['v', 'value', 'text', 'description', 'detail']))
      else {
        const s = text(raw)
        const i = s.indexOf(':')
        if (i > 0) push(s.slice(0, i), s.slice(i + 1))
      }
    }
  } else if (isObj(v)) {
    for (const [k, val] of Object.entries(v)) {
      if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') push(humanize(k), val)
    }
  }
  return out
}

function listLinks(v: unknown, max = 12): DetailLink[] {
  if (!Array.isArray(v)) return []
  const out: DetailLink[] = []
  for (const raw of v) {
    if (out.length >= max) break
    if (!isObj(raw)) continue
    const href = safeHttp(first(raw, ['href', 'url', 'link']))
    if (!href) continue
    const label = clip(text(first(raw, ['label', 'title', 'name'])) || new URL(href).hostname.replace(/^www\./, ''), 120)
    const hint = clip(text(first(raw, ['hint', 'description', 'text'])), 180)
    out.push({ label, href, ...(hint ? { hint } : {}) })
  }
  return out
}

function listImages(v: unknown, max = 8): DetailImage[] {
  if (!Array.isArray(v)) return []
  const out: DetailImage[] = []
  for (const raw of v) {
    if (out.length >= max) break
    const item = isObj(raw) ? raw : { url: raw }
    const url = safeMedia(first(item, ['url', 'src', 'image', 'href']))
    if (!url) continue
    const name = clip(text(first(item, ['name', 'title', 'caption', 'alt'])), 120)
    out.push({ url, ...(name ? { name } : {}) })
  }
  return out
}

function listSources(v: unknown, max = 8): DetailSource[] {
  if (!Array.isArray(v)) return []
  const out: DetailSource[] = []
  for (const raw of v) {
    if (out.length >= max) break
    if (!isObj(raw)) continue
    const url = safeHttp(first(raw, ['url', 'href', 'link']))
    if (!url) continue
    const site = clip(text(first(raw, ['site', 'publisher'])) || new URL(url).hostname.replace(/^www\./, ''), 80)
    const title = clip(text(first(raw, ['title', 'label', 'name'])) || site, 160)
    const date = clip(text(raw.date), 40)
    const snippet = clip(text(raw.snippet), 300)
    out.push({ title, url, site, ...(date ? { date } : {}), ...(snippet ? { snippet } : {}) })
  }
  return out
}

/** Item object a detail sheet is about (card/offer/link/source/gallery entry, else the block). */
export function detailItemFor(kind: CardDetailKind, block: GenBlock, itemIndex = 0): Obj {
  const b = block as unknown as Obj
  const pick = (list: unknown): Obj => {
    const arr = Array.isArray(list) ? list : []
    const hit = arr[itemIndex]
    return isObj(hit) ? hit : b
  }
  switch (kind) {
    case 'card': return pick(block.cards)
    case 'offer': return pick(block.offers)
    case 'link': return pick(block.links)
    case 'source': return pick(block.sources)
    case 'gallery': return pick(block.images)
    default: return b
  }
}

export function cardDetailTitle(kind: CardDetailKind, item: unknown, block?: GenBlock): string {
  const it = isObj(item) ? item : {}
  const b = (block ?? it) as unknown as Obj
  switch (kind) {
    case 'card': return text(it.title) || 'Card'
    case 'offer': return text(first(it, ['merchant', 'seller', 'name'])) || text(b.title) || 'Offer'
    case 'link': return text(first(it, ['label', 'title'])) || 'Link'
    case 'source': return text(first(it, ['title', 'label'])) || 'Source'
    case 'gallery': return text(first(it, ['name', 'caption', 'title'])) || 'Image'
    default: return text(b.title) || text(it.title) || 'Details'
  }
}

export function cardDetailTypeLabel(kind: CardDetailKind): string {
  switch (kind) {
    case 'card': return 'Card details'
    case 'place': return 'Place details'
    case 'product': return 'Product details'
    case 'offer': return 'Offer details'
    case 'link': return 'Link details'
    case 'event': return 'Event details'
    case 'source': return 'Source details'
    case 'gallery': return 'Image details'
    case 'map': return 'Map details'
  }
}

function shownValues(kind: CardDetailKind, item: Obj, block: Obj): string[] {
  const out: string[] = []
  const add = (...vals: unknown[]) => {
    for (const v of vals) {
      const s = text(v)
      if (s) out.push(s)
    }
  }
  switch (kind) {
    case 'card':
      add(item.title, first(item, ['text', 'description', 'subtitle', 'body']))
      break
    case 'place':
      add(item.title, item.text, item.category, item.badge, item.price, item.address, item.hours, item.phone, ratingText(item.rating), reviewsText(item.reviews), item.send)
      break
    case 'product':
      add(item.title, item.text, item.price, item.badge, item.hint, ratingText(item.rating), item.send)
      break
    case 'offer':
      add(item.merchant, item.price, item.total, item.shipping, item.note, item.badge, ratingText(item.rating), block.title, block.hint)
      break
    case 'link':
      add(first(item, ['label', 'title']), item.hint)
      break
    case 'event': {
      add(item.title, item.at, item.end, item.place, item.text)
      const attendees = Array.isArray(item.attendees) ? item.attendees.map(text).filter(Boolean) : []
      if (attendees.length === 1) add(attendees[0])
      break
    }
    case 'source':
      add(item.title, item.site, item.date, item.snippet)
      break
    case 'gallery':
      break
    case 'map':
      add(item.title)
      break
  }
  return out.map(norm).filter(Boolean)
}

function isDuplicate(value: string, shown: string[], seen?: Set<string>): boolean {
  const n = norm(value)
  if (!n) return true
  if (seen?.has(n)) return true
  for (const s of shown) {
    if (!s) continue
    if (s === n) return true
    if (n.length >= 12 && s.includes(n)) return true
    if (s.length >= 24 && n.includes(s)) return true
  }
  return false
}

function compactPairs(pairs: DetailPair[], shown: string[], seen: Set<string>): DetailPair[] {
  const out: DetailPair[] = []
  for (const p of pairs) {
    const key = clip(text(p.k), 60)
    const val = clip(text(p.v), 400)
    if (!key || !val) continue
    if (isDuplicate(val, shown, seen)) continue
    const marker = `${norm(key)}::${norm(val)}`
    if (seen.has(marker)) continue
    seen.add(marker)
    seen.add(norm(val))
    out.push({ k: key, v: val })
  }
  return out
}

/** Extra detail for one card: structured fields not already rendered by the card itself. */
export function extraDetailFor(kind: CardDetailKind, item: unknown, block?: GenBlock): DetailExtra {
  const it = isObj(item) ? item : {}
  const b = (block ?? it) as unknown as Obj
  const shown = shownValues(kind, it, b)
  const seen = new Set<string>()
  const empty: DetailExtra = {
    description: '', pairs: [], points: [], pros: [], cons: [], links: [], images: [], sources: [], attendees: [], map: null, hasExtra: false,
  }

  const rawDescription = text(first(it, ['text', 'description', 'body', 'caption']))
  const description = rawDescription && !isDuplicate(rawDescription, shown) ? clip(rawDescription, 1000) : ''
  if (description) seen.add(norm(description))

  const rawPairs = [
    ...listPairs(first(it, ['pairs', 'details', 'facts', 'specs', 'info'])),
    ...listPairs(first(it, ['breakdown', 'priceBreakdown', 'price_breakdown'])),
  ]
  // Offers often carry cost lines as top-level fields rather than a pairs array.
  if (kind === 'offer') {
    const named: [string, string][] = [
      ['tax', 'Tax'], ['fees', 'Fees'], ['fee', 'Fees'], ['discount', 'Discount'], ['deposit', 'Deposit'],
      ['warranty', 'Warranty'], ['returns', 'Returns'], ['returnPolicy', 'Returns'], ['cancellation', 'Cancellation'],
      ['finePrint', 'Fine print'], ['availability', 'Availability'],
    ]
    for (const [key, label] of named) {
      const val = text(it[key])
      if (val) rawPairs.push({ k: label, v: clip(val, 400) })
    }
    if (isObj(b) && b !== it) {
      rawPairs.push(...listPairs(first(b, ['pairs', 'details', 'facts', 'specs', 'info'])))
    }
  }
  // A few card-level fields are not rendered by their card, so they become detail rows.
  const fieldMap: Partial<Record<CardDetailKind, [string[], string][]>> = {
    card: [
      [['address'], 'Address'],
      [['hours'], 'Hours'],
      [['phone'], 'Phone'],
      [['price'], 'Price'],
      [['condition'], 'Condition'],
    ],
    product: [
      [['condition'], 'Condition'],
    ],
    link: [
      [['site', 'source'], 'Site'],
      [['date'], 'Date'],
      [['author', 'publisher'], 'Publisher'],
    ],
    event: [
      [['organizer', 'host'], 'Organizer'],
    ],
    place: [
      [['nearestStation'], 'Nearest station'],
    ],
  }
  for (const [keys, label] of fieldMap[kind] ?? []) {
    const val = text(first(it, keys))
    if (val) rawPairs.push({ k: label, v: clip(val, 400) })
  }
  const pairs = compactPairs(rawPairs, shown, seen)

  const takePoints = (v: unknown): string[] => {
    const out: string[] = []
    for (const s of listTexts(v)) {
      if (isDuplicate(s, shown, seen)) continue
      seen.add(norm(s))
      out.push(s)
    }
    return out
  }
  const points = takePoints(first(it, ['points', 'highlights', 'tips']))
  if (kind === 'offer' && b !== it) points.push(...takePoints(first(b, ['points', 'highlights', 'tips'])))
  const pros = takePoints(first(it, ['pros', 'advantages']))
  const cons = takePoints(first(it, ['cons', 'caveats', 'drawbacks']))

  const primaryUrl = safeHttp(cardDetailPrimaryUrl(kind, it, block))
  const links: DetailLink[] = []
  for (const l of listLinks(it.links)) {
    if (primaryUrl && l.href === primaryUrl) continue
    if (isDuplicate(l.hint || l.label, shown, seen)) continue
    seen.add(norm(l.hint || l.label))
    links.push(l)
  }

  const cardImage = safeMedia(it.image)
  const images = listImages(first(it, ['images', 'gallery'])).filter((img) => img.url !== cardImage)
  const sources = kind === 'source' ? [] : listSources(first(it, ['sources', 'citations']))

  let attendees: string[] = []
  if (kind === 'event') {
    const all = Array.isArray(it.attendees) ? it.attendees.map(text).filter(Boolean) : []
    // The card shows a single name or just the count, so the full list is new for 2+ people.
    if (all.length > 1) attendees = all.map((a) => clip(a, 60))
  }

  let map: DetailMap | null = null
  const latN = typeof it.lat === 'number' ? it.lat : Number(it.lat)
  const lonN = typeof it.lon === 'number' ? it.lon : Number(it.lon)
  if (it.lat !== undefined && it.lon !== undefined && Number.isFinite(latN) && Number.isFinite(lonN)) {
    map = {
      lat: latN,
      lon: lonN,
      href: `https://www.openstreetmap.org/?mlat=${latN}&mlon=${lonN}#map=15/${latN}/${lonN}`,
    }
  }

  const hasExtra = !!(description || pairs.length || points.length || pros.length || cons.length || links.length || images.length || sources.length || attendees.length || map)
  return { ...empty, description, pairs, points, pros, cons, links, images, sources, attendees, map, hasExtra }
}

/** External URL the detail footer's "Open link" should use (http/https only). */
export function cardDetailPrimaryUrl(kind: CardDetailKind, item: unknown, block?: GenBlock): string {
  const it = isObj(item) ? item : {}
  const b = (block ?? it) as unknown as Obj
  switch (kind) {
    case 'link': return safeHttp(first(it, ['href', 'url']))
    case 'offer': return safeHttp(first(it, ['url', 'href']))
    case 'source': return safeHttp(first(it, ['url', 'href']))
    case 'gallery': return safeMedia(first(it, ['url', 'src']))
    case 'place':
    case 'product':
    case 'event':
      return safeHttp(b.url)
    case 'map': {
      const lat = Number(b.lat)
      const lon = Number(b.lon)
      return Number.isFinite(lat) && Number.isFinite(lon) && b.lat !== undefined && b.lon !== undefined
        ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${Number(b.zoom) || 14}/${lat}/${lon}`
        : ''
    }
    default: return ''
  }
}

function shownSummary(kind: CardDetailKind, item: Obj, block: Obj): string {
  const lines: string[] = []
  const push = (label: string, ...vals: unknown[]) => {
    const v = vals.map(text).filter(Boolean).join(' · ')
    if (v) lines.push(`${label}: ${v}`)
  }
  push('Title', cardDetailTitle(kind, item, block as unknown as GenBlock))
  switch (kind) {
    case 'card':
      push('Description', first(item, ['text', 'description', 'subtitle', 'body']))
      break
    case 'place':
      push('Description', item.text)
      push('Category', item.category)
      push('Badge', item.badge)
      push('Price', item.price)
      push('Address', item.address)
      push('Hours', item.hours)
      push('Phone', item.phone)
      push('Rating', ratingText(item.rating), reviewsText(item.reviews) ? `${reviewsText(item.reviews)} reviews` : '')
      break
    case 'product':
      push('Description', item.text)
      push('Price', item.price)
      push('Badge', item.badge)
      push('Hint', item.hint)
      push('Rating', ratingText(item.rating))
      break
    case 'offer':
      push('Merchant', item.merchant)
      push('Price', item.price)
      push('Total', item.total)
      push('Shipping', item.shipping)
      push('Note', item.note)
      push('Badge', item.badge)
      push('Rating', ratingText(item.rating))
      push('Comparison', block.hint)
      break
    case 'link':
      push('Label', first(item, ['label', 'title']))
      push('Hint', item.hint)
      break
    case 'event':
      push('When', item.at, item.end ? `to ${text(item.end)}` : '')
      push('Place', item.place)
      push('Details', item.text)
      push('Attendees', Array.isArray(item.attendees) ? item.attendees.map(text).filter(Boolean).join(', ') : '')
      break
    case 'source':
      push('Source', item.title)
      push('Site', item.site)
      push('Date', item.date)
      push('Snippet', item.snippet)
      break
    case 'gallery':
      push('Caption', first(item, ['name', 'caption', 'title']))
      break
    case 'map':
      push('Area', item.title)
      break
  }
  return lines.join('\n').slice(0, 1400)
}

function extraSummary(extra: DetailExtra): string {
  const lines: string[] = []
  if (extra.description) lines.push(`Additional description: ${extra.description}`)
  for (const p of extra.pairs) lines.push(`${p.k}: ${p.v}`)
  for (const p of extra.points) lines.push(`• ${p}`)
  if (extra.pros.length) lines.push(`Pros: ${extra.pros.join('; ')}`)
  if (extra.cons.length) lines.push(`Cons: ${extra.cons.join('; ')}`)
  if (extra.attendees.length) lines.push(`Attendees: ${extra.attendees.join(', ')}`)
  if (extra.map) lines.push(`Coordinates: ${extra.map.lat}, ${extra.map.lon}`)
  return lines.join('\n').slice(0, 1200)
}

/** Purpose-built instruction per card type; all say to add facts rather than repeat the card. */
export function cardDetailInstruction(kind: CardDetailKind): string {
  switch (kind) {
    case 'place':
      return 'Deepen this place entry with genuinely new information: what it is actually like, the best time to visit, practical tips (booking, tickets, parking, accessibility), and 2–3 nearby places worth pairing with it. Do not repeat the name, description, address, hours, phone, price or rating already on the card. If something is uncertain, say so instead of inventing it.'
    case 'product':
      return 'Deepen this product with genuinely new information: key specs, how it compares with 2–3 realistic alternatives, caveats (compatibility, warranty, running costs, who it is not for) and who it suits best. Do not repeat the title, description, price, rating or seller hint already on the card. If something is uncertain, say so instead of inventing it.'
    case 'offer':
      return 'Explain the fine print behind these offers: hidden costs and fees, taxes, shipping or pickup terms, cancellation and return conditions, reliability cues for each seller, and which offer looks like the best value overall. Do not repeat merchant names, prices, ratings, badges or notes already on the card. If a term is unknown, say so instead of inventing it.'
    case 'link':
      return 'Explain what this page says and how credible it is: the main claims or content, who publishes it, how current it appears, limitations or bias, and what the reader should verify themselves. Do not repeat the link label or hint already on the card. If you cannot access or verify the page, say so plainly.'
    case 'source':
      return 'Assess this source: what claim it supports, who publishes it, how recent it is, its reliability and limitations, and what independent check would confirm it. Do not repeat the title, site, date or snippet already on the card. If you cannot verify it, say so plainly.'
    case 'event':
      return 'Cover the practical logistics of this event: how to get there, parking or transit, when to arrive, what to bring, what to expect from the schedule, accessibility, and who to contact with questions. Do not repeat the title, date/time, place, description or attendee count already on the card. If something is unknown, say so instead of inventing it.'
    case 'gallery':
      return 'Describe what is worth noticing in this image and give useful context or next steps. Do not repeat its caption. If you cannot see the image, say so plainly.'
    case 'map':
      return 'Describe the area around these coordinates: what is nearby, how to get there, and practical notes for visiting. Do not repeat the map title already on the card.'
    default:
      return 'Expand this card with genuinely new facts not already stated on the card: context, examples, trade-offs, or practical next steps. Do not repeat the title or description verbatim. If you do not know something, say so instead of inventing it.'
  }
}

const REPLY_FORMAT = 'Reply in at most 3 short UI blocks (```ui JSON, rich-replies schema: kv/cards/checklist/callout/table) plus at most two short sentences. Never emit raw JSON or partial UI.'

/** Full disposable side-question prompt for a card, reusing the Elaborate recap/cap machinery. */
export function buildCardDetailPrompt(kind: CardDetailKind, item: unknown, block?: GenBlock, ctx: CardPromptContext = {}): string {
  const it = isObj(item) ? item : {}
  const b = (block ?? it) as unknown as Obj
  const title = cardDetailTitle(kind, item, block)
  const shown = shownSummary(kind, it, b)
  const extra = extraSummary(extraDetailFor(kind, it, block))
  const instruction = [
    cardDetailInstruction(kind),
    REPLY_FORMAT,
    `The card already shows these facts — do NOT repeat them:\n${shown}`,
    extra ? `Extra data already stored on the card (build on it, do not repeat it):\n${extra}` : '',
  ].filter(Boolean).join('\n\n')
  return buildEphemeralPrompt({
    title: ctx.chatTitle,
    project: ctx.project,
    recap: ctx.recap ?? [],
    sourceExcerpt: `${cardDetailTypeLabel(kind)} · ${kind}\n${shown}${extra ? `\n${extra}` : ''}`,
    selection: title,
    instruction,
  }).prompt
}

/** Quote block sent to the main chat when the user explicitly asks there. */
export function cardDetailQuote(kind: CardDetailKind, item: unknown, block?: GenBlock): string {
  const it = isObj(item) ? item : {}
  const b = (block ?? it) as unknown as Obj
  const title = cardDetailTitle(kind, it, block)
  const lines = [shownSummary(kind, it, b), extraSummary(extraDetailFor(kind, it, block))].filter(Boolean).join('\n')
  const quoted = [`${title} (${kind})`, ...lines.split('\n').filter((l) => l && !l.toLowerCase().startsWith('title:'))]
    .map((l) => `> ${l}`)
    .join('\n')
  return `${quoted}\n\nTell me more about this.`
}

/** Clipboard text for the detail sheet: card + extra fields + any on-demand answer. */
export function cardDetailCopyText(kind: CardDetailKind, item: unknown, block: GenBlock | undefined, extra: DetailExtra, answer = ''): string {
  const title = cardDetailTitle(kind, item, block)
  const parts = [title]
  if (extra.description) parts.push(extra.description)
  for (const p of extra.pairs) parts.push(`${p.k}: ${p.v}`)
  if (extra.points.length) parts.push(extra.points.map((p) => `• ${p}`).join('\n'))
  if (extra.pros.length) parts.push(`Pros: ${extra.pros.join('; ')}`)
  if (extra.cons.length) parts.push(`Cons: ${extra.cons.join('; ')}`)
  if (extra.attendees.length) parts.push(`Attending: ${extra.attendees.join(', ')}`)
  if (extra.map) parts.push(`Map: ${extra.map.href}`)
  if (answer.trim()) parts.push(answer.trim())
  return parts.filter(Boolean).join('\n\n')
}

/** Stable per-(session, card) cache key; hash ignores volatile props. */
export function stableHash(input: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

export function cardDetailHash(kind: CardDetailKind, item: unknown, block?: GenBlock, itemIndex = 0): string {
  const it = isObj(item) ? item : {}
  const b = (block ?? it) as unknown as Obj
  return stableHash(`${kind}|${itemIndex}|${JSON.stringify(it)}|${b.title ?? ''}`)
}

export function cardDetailCacheKey(sessionKey: string, hash: string): string {
  return `card-detail:${sessionKey || 'main'}:${hash}`
}
