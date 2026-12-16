import type { ChatMessage } from '~/api/chat'
import { parseGenUi, splitGenUi } from '~/utils/genui'

export interface Media { url: string; name?: string }

// Images the browser refused. A viewer must never offer a slide that can only be blank,
// and every list filters these out before opening.
const broken = reactive(new Set<string>())
export function markBroken(url?: string | null) {
  if (url) broken.add(url)
}
export function isBroken(url: string) {
  return broken.has(url)
}

/** Images a block list can show: galleries plus the single-image rich cards and before/after pairs. */
export function blocksMedia(blocks: readonly {
  images?: Media[]
  image?: unknown
  title?: unknown
  before?: { url?: unknown; label?: unknown }
  after?: { url?: unknown; label?: unknown }
}[]): Media[] {
  const out: Media[] = []
  for (const b of blocks) {
    for (const m of b.images ?? []) if (m.url) out.push(m)
    if (typeof b.image === 'string' && b.image) {
      out.push({ url: b.image, ...(typeof b.title === 'string' && b.title ? { name: b.title } : {}) })
    }
    for (const side of [b.before, b.after]) {
      if (typeof side?.url === 'string' && side.url) {
        const label = typeof side.label === 'string' && side.label ? side.label : typeof b.title === 'string' ? b.title : undefined
        out.push({ url: side.url, ...(label ? { name: label } : {}) })
      }
    }
  }
  return out
}

const MD_IMAGE = /!\[([^\]]*)\]\((?:<([^>]+)>|([^\s)]+))\)/g

/** Every image one message can show: attachments/screenshots, inline markdown, ui galleries. */
export function messageMedia(msg: ChatMessage): Media[] {
  const out: Media[] = []
  for (const m of msg.images ?? []) if (m.url) out.push({ url: m.url, name: m.name })
  for (const m of msg.documents ?? []) if (m.mime?.startsWith('image/') && m.url) out.push({ url: m.url, name: m.name })
  const text = msg.text || ''
  if (text) {
    for (const md of text.matchAll(MD_IMAGE)) {
      const url = md[2] || md[3]
      if (url) out.push({ url, name: md[1] || undefined })
    }
    for (const seg of splitGenUi(text)) {
      if (seg.kind !== 'ui') continue
      out.push(...blocksMedia(parseGenUi(seg.text)))
    }
  }
  return out
}

/** One deduped, unbroken list for the whole chat: screenshots and galleries in order of appearance. */
export function chatMedia(messages: readonly ChatMessage[]): Media[] {
  const seen = new Map<string, Media>()
  for (const msg of messages) {
    for (const m of messageMedia(msg)) {
      if (isBroken(m.url)) continue
      const prev = seen.get(m.url)
      // keep the first position, but prefer a real name over a placeholder
      if (!prev) seen.set(m.url, m)
      else if (!prev.name && m.name) prev.name = m.name
    }
  }
  return [...seen.values()]
}

/** The same list plus whatever a caller passed, deduped — the lightbox never gets an empty view. */
export function mediaList(url: string, ...lists: (Media[] | undefined)[]): Media[] {
  const out: Media[] = []
  const seen = new Set<string>()
  const add = (m?: Media) => {
    if (!m?.url || seen.has(m.url) || isBroken(m.url)) return
    seen.add(m.url)
    out.push({ url: m.url, name: m.name })
  }
  for (const list of lists) for (const m of list ?? []) add(m)
  add({ url })
  return out
}
