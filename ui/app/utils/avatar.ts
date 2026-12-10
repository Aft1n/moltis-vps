// Deterministic, self-hosted agent avatars (DiceBear core + collection, generated at runtime so the
// PWA stays offline-capable and no CDN is involved). Same id always yields the same character.
import { createAvatar } from '@dicebear/core'
import { adventurer, bottts, croodles, notionists, thumbs } from '@dicebear/collection'

const STYLES = { notionists, adventurer, bottts, croodles, thumbs }
export type AvatarStyle = keyof typeof STYLES
/** Style names in picker order. */
export const AVATAR_STYLES = Object.keys(STYLES) as AvatarStyle[]
const cache = new Map<string, string>()
const NOTES = ['#f6c453', '#e9b8a5', '#9d8cff', '#7dd3a0', '#f38ba8', '#89b4fa']

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Random DiceBear seed for the avatar picker. */
export function avatarSeed(): string {
  return Math.random().toString(36).slice(2, 10)
}

/** The deterministic style an id gets without an override. */
export function defaultAvatarStyle(id: string): AvatarStyle {
  return AVATAR_STYLES[hash(id || 'agent') % AVATAR_STYLES.length]!
}

/** Inline SVG for an agent: deterministic style + palette per id, overridable seed/style. */
export function agentAvatar(id: string, opts: { size?: number; style?: AvatarStyle; seed?: string } = {}): string {
  const seed = opts.seed ?? (id || 'agent')
  const key = `${id}:${seed}:${opts.size ?? 0}:${opts.style ?? ''}`
  const hit = cache.get(key)
  if (hit) return hit
  const h = hash(seed)
  const style = opts.style ?? AVATAR_STYLES[h % AVATAR_STYLES.length]!
  const make = STYLES[style] as unknown as typeof notionists
  const backgroundColor = [NOTES[(h >>> 3) % NOTES.length]!.replace('#', '')]
  const svg = createAvatar(make, {
    seed,
    size: opts.size,
    radius: 50,
    backgroundColor,
  }).toString()
  cache.set(key, svg)
  return svg
}
