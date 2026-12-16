// Deterministic follow-up chip selection for the latest assistant reply.
// Priority: actions/choices blocks already render as chips (hide ours), then an explicit
// `followups` block/fence, then content-aware heuristics for substantive replies only.
import { messageProse, parseGenUi, splitGenUi, type GenBlock } from './genui.ts'

export const MAX_FOLLOWUPS = 3
export const MAX_FOLLOWUP_LEN = 60

const BASE_FOLLOWUPS = ['Go deeper', 'Summarize in 3 bullets', 'Turn into a checklist']

/** Trim, de-duplicate, cap each item at 60 chars and keep at most 3. */
export function normalizeFollowupItems(input: unknown): string[] {
  const arr = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/\r?\n/) : []
  const out: string[] = []
  for (const raw of arr) {
    if (typeof raw !== 'string') continue
    const s = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim().slice(0, MAX_FOLLOWUP_LEN)
    if (!s || out.includes(s)) continue
    out.push(s)
    if (out.length >= MAX_FOLLOWUPS) break
  }
  return out
}

function replyBlocks(text: string): GenBlock[] {
  const out: GenBlock[] = []
  for (const seg of splitGenUi(text || '')) {
    if (seg.kind === 'ui' || seg.kind === 'ui-loading') out.push(...parseGenUi(seg.text))
  }
  return out
}

/** True when the reply already carries its own clickable chips (actions/choices). */
export function replyHasInteractiveBlocks(text: string): boolean {
  return replyBlocks(text).some((b) =>
    (b.type === 'actions' && (b.actions?.length ?? 0) > 0) ||
    (b.type === 'choices' && (b.choices?.length ?? 0) > 0))
}

/** Explicit follow-up items emitted by the agent via a `followups` block/fence. */
export function followupsFromReply(text: string): string[] {
  const items: string[] = []
  for (const b of replyBlocks(text)) {
    if (b.type !== 'followups' || !Array.isArray(b.items)) continue
    for (const it of b.items) if (typeof it === 'string') items.push(it)
  }
  return normalizeFollowupItems(items)
}

function blockWeight(blocks: GenBlock[]): number {
  let n = 0
  for (const b of blocks) {
    if (b.type === 'followups' || b.type === 'actions' || b.type === 'choices') continue
    try { n += JSON.stringify(b).length } catch { /* ignore */ }
  }
  return n
}

/** A reply worth offering next steps for: prose or widgets with real substance, not a greeting. */
export function isSubstantiveReply(text: string): boolean {
  const prose = messageProse(text || '').trim()
  if (prose.length >= 180) return true
  return prose.length + blockWeight(replyBlocks(text)) >= 180
}

/** Content-aware fallback chips; always deterministic and at most 3. */
export function heuristicFollowups(text: string): string[] {
  const blocks = replyBlocks(text)
  const prose = messageProse(text || '')
  const hasTable = blocks.some((b) => b.type === 'table') ||
    /\n\s*\|?[^\n|]*\|[^\n]*\n\s*\|?\s*:?-{2,}/.test(prose)
  const hasCode = blocks.some((b) => b.type === 'code' || b.type === 'terminal') ||
    /```(?!ui\b|followups\b|suggestions\b)[\s\S]*?```/.test(prose)
  const hasPlace = blocks.some((b) => b.type === 'place' || b.type === 'map' || b.type === 'itinerary')
  const out: string[] = []
  if (hasTable) out.push('Chart this')
  if (hasCode) out.push('Explain')
  if (hasPlace) out.push('Plan a route')
  for (const item of BASE_FOLLOWUPS) if (!out.includes(item)) out.push(item)
  return out.slice(0, MAX_FOLLOWUPS)
}

/** The single entry point: [] hides the chip row. */
export function suggestFollowups(text: string, opts: { enabled?: boolean } = {}): string[] {
  if (opts.enabled === false) return []
  if (replyHasInteractiveBlocks(text)) return []
  const explicit = followupsFromReply(text)
  if (explicit.length) return explicit
  if (!isSubstantiveReply(text)) return []
  return heuristicFollowups(text)
}
