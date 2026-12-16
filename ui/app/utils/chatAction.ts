// Pure rules for chat action chips: what a click means and how a carried first-turn prompt
// (`?q=` / `?prompt=`) survives redirects and is consumed exactly once.

export const PROMPT_QUERY_KEYS = ['q', 'prompt'] as const
export const SHARE_QUERY_KEYS = ['title', 'text', 'url'] as const

export type ChatAction =
  | { kind: 'noop' }
  | { kind: 'send'; text: string }
  | { kind: 'new-chat'; title: string; prompt: string }

/** Where a parsed action goes: a regular chip always targets the chat it was clicked in. */
export type ChipTarget =
  | { kind: 'noop' }
  | { kind: 'send'; sessionKey: string; text: string }
  | { kind: 'new-chat'; sourceKey: string; title: string; prompt: string }

/**
 * A chip's text is sent in the current chat, except an explicitly flagged `@new <title>` chip.
 * For a new-chat chip the first line is the title and any following lines are the first prompt;
 * with no body line the title itself is sent so the new chat is never left empty.
 */
export function parseChatAction(raw: string): ChatAction {
  const text = (raw ?? '').trim()
  if (!text) return { kind: 'noop' }
  const m = text.match(/^@new(?:\s+([\s\S]*))?$/i)
  if (!m) return { kind: 'send', text }
  const body = (m[1] ?? '').trim()
  if (!body) return { kind: 'noop' }
  const [first, ...rest] = body.split(/\r?\n/)
  const title = (first ?? '').trim().slice(0, 60)
  const prompt = rest.join('\n').trim() || title
  return { kind: 'new-chat', title, prompt }
}

function queryValue(query: Record<string, unknown> | undefined | null, key: string): string {
  const v = query?.[key]
  const s = Array.isArray(v) ? v[0] : v
  return typeof s === 'string' ? s.trim() : ''
}

export function chipTarget(action: ChatAction, currentKey: string): ChipTarget {
  if (action.kind === 'send') return { kind: 'send', sessionKey: currentKey, text: action.text }
  if (action.kind === 'new-chat') return { kind: 'new-chat', sourceKey: currentKey, title: action.title, prompt: action.prompt }
  return { kind: 'noop' }
}

/** The first-turn prompt carried in a route query (`?q=` preferred over `?prompt=`). */
export function promptFromQuery(query: Record<string, unknown> | undefined | null): string {
  for (const key of PROMPT_QUERY_KEYS) {
    const s = queryValue(query, key)
    if (s) return s
  }
  return ''
}

/** Route query with the one-shot prompt keys removed (keeps everything else). */
export function stripPromptQuery(
  query: Record<string, string | null | (string | null)[]> | undefined | null,
): Record<string, string | null | (string | null)[]> {
  const out = { ...(query ?? {}) }
  for (const key of PROMPT_QUERY_KEYS) delete out[key]
  return out
}

/** Content shared into the app (PWA share target: `/?title=&text=&url=`), ready for the composer. */
export function shareFromQuery(query: Record<string, unknown> | undefined | null): string {
  const title = queryValue(query, 'title')
  const text = queryValue(query, 'text')
  const url = queryValue(query, 'url')
  if (!text && !url) return ''
  const parts: string[] = []
  if (title && title !== text && title !== url && !(text && text.startsWith(title))) parts.push(title)
  if (text && text !== title) parts.push(text)
  if (url && !text.includes(url)) parts.push(url)
  return parts.join('\n\n').trim()
}

/** True when the route carries share-target query params. */
export function hasShareQuery(query: Record<string, unknown> | undefined | null): boolean {
  return SHARE_QUERY_KEYS.some((key) => !!queryValue(query, key))
}

/** Route query with share-target keys removed (keeps everything else). */
export function stripShareQuery(
  query: Record<string, string | null | (string | null)[]> | undefined | null,
): Record<string, string | null | (string | null)[]> {
  const out = { ...(query ?? {}) }
  for (const key of SHARE_QUERY_KEYS) delete out[key]
  return out
}

/** Prompt or share-target query, for carrying it across login/setup/welcome redirects. */
export function carryPromptQuery(query: Record<string, unknown> | undefined | null): Record<string, string> {
  const prompt = promptFromQuery(query)
  if (prompt) return { q: prompt }
  const out: Record<string, string> = {}
  for (const key of SHARE_QUERY_KEYS) {
    const value = queryValue(query, key)
    if (value) out[key] = value
  }
  return out
}
