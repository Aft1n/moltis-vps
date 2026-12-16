// Client-side answer variants: the server session keeps only the latest generated answer; older
// answers live here and are overlaid on the same message slot. Switching variants only changes
// what is shown — the assistant's context still holds the latest answer (warned once in the UI).
export const MAX_VARIANTS = 3

export interface VariantSet {
  variants: string[]
  active: number
  updatedAt: number
}

export interface VariantMessage {
  historyIndex?: number
  text?: string
}

/** Small deterministic content hash for fallback keys (not security-sensitive). */
export function hashText(text: string): string {
  let h = 5381
  const s = text || ''
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0
  return h.toString(36)
}

/** Stable key for a message slot: history index when known, else content hash. */
export function variantKey(msg: VariantMessage): string {
  return msg.historyIndex !== undefined ? `m${msg.historyIndex}` : `h${hashText(msg.text ?? '')}`
}

/** Keys to try when looking a set up: index key first, then the content-hash fallback. */
export function variantLookupKeys(msg: VariantMessage): string[] {
  const primary = variantKey(msg)
  const fallback = `h${hashText(msg.text ?? '')}`
  return primary === fallback ? [primary] : [primary, fallback]
}

export function sanitizeVariantSet(raw: unknown): VariantSet | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const variants = (Array.isArray(o.variants) ? o.variants : [])
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(-MAX_VARIANTS)
  if (!variants.length) return null
  const activeRaw = typeof o.active === 'number' && Number.isFinite(o.active) ? Math.trunc(o.active) : variants.length - 1
  const active = Math.min(variants.length - 1, Math.max(0, activeRaw))
  const updatedAt = typeof o.updatedAt === 'number' && Number.isFinite(o.updatedAt) ? o.updatedAt : 0
  return { variants, active, updatedAt }
}

/** Append a new answer as the active variant; keeps at most 3 (drops the oldest). */
export function appendVariant(prev: VariantSet | null | undefined, text: string, now = Date.now()): VariantSet | null {
  const next = (text ?? '').trim()
  if (!next) return prev ?? null
  const base = prev ? prev.variants.slice() : []
  if (prev && base.at(-1) === next) return { ...prev, active: base.length - 1, updatedAt: now }
  base.push(next)
  const variants = base.slice(-MAX_VARIANTS)
  if (!variants.length) return null
  return { variants, active: variants.length - 1, updatedAt: now }
}

/** Build a set from an ordered list of answers (already generated); active defaults to the latest. */
export function variantSetFrom(texts: string[], active?: number, now = Date.now()): VariantSet | null {
  const variants = texts.map((t) => t.trim()).filter(Boolean).slice(-MAX_VARIANTS)
  if (!variants.length) return null
  const a = active === undefined ? variants.length - 1 : active
  return { variants, active: Math.min(variants.length - 1, Math.max(0, Math.trunc(a))), updatedAt: now }
}

/** Move the active index by `delta`, clamped to the available variants. */
export function stepVariant(set: VariantSet, delta: number): VariantSet {
  const active = Math.min(set.variants.length - 1, Math.max(0, set.active + Math.trunc(delta)))
  return active === set.active ? set : { ...set, active, updatedAt: Date.now() }
}

export function activeVariant(set: VariantSet | null | undefined, fallback: string): string {
  if (!set || !set.variants.length) return fallback
  return set.variants[Math.min(set.variants.length - 1, Math.max(0, set.active))] ?? fallback
}
