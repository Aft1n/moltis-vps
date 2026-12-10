// Deterministic, self-hosted agent avatars (DiceBear core + collection, generated at runtime so the
// PWA stays offline-capable and no CDN is involved). Same id always yields the same character.
import { createAvatar } from '@dicebear/core'
import { adventurer, bottts, croodles, notionists, thumbs } from '@dicebear/collection'

const STYLES = { notionists, adventurer, bottts, croodles, thumbs }
export type AvatarStyle = keyof typeof STYLES
const cache = new Map<string, string>()
const NOTES = ['#f6c453', '#e9b8a5', '#9d8cff', '#7dd3a0', '#f38ba8', '#89b4fa']

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Inline SVG for an agent: deterministic style + palette per id. */
export function agentAvatar(id: string, opts: { size?: number; style?: AvatarStyle } = {}): string {
  const key = `${id}:${opts.size ?? 0}:${opts.style ?? ''}`
  const hit = cache.get(key)
  if (hit) return hit
  const h = hash(id || 'agent')
  const names = Object.keys(STYLES) as AvatarStyle[]
  const style = opts.style ?? names[h % names.length]!
  const make = STYLES[style] as unknown as typeof notionists
  const backgroundColor = [NOTES[(h >> 3) % NOTES.length]!.replace('#', '')]
  const svg = createAvatar(make, {
    seed: id || 'agent',
    size: opts.size,
    radius: 50,
    backgroundColor,
  }).toString()
  cache.set(key, svg)
  return svg
}
