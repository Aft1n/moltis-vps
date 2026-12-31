// Quick Ask: a fast, read-only side question in a floating overlay (ephemeral, not saved to chat).
// Pure prompt assembly so the overlay stays thin and the context caps are unit-tested.
import { messageProse } from './genui.ts'

export const QUICK_MODEL_STORAGE_KEY = 'moltis-quick-model'
export const QUICK_ASK_SESSION_KEY = 'session:eph-quick-ask'

/** Read-only research is allowed (web_search, memory_search); page fetch, shell and file writes are not. */
export const QUICK_ASK_TOOL_DENY = ['web_fetch*', 'exec', 'Write', 'Edit', 'MultiEdit', 'spawn_agent']

export const MAX_QUICK_CONTEXT_CHARS = 2500
const MAX_RECENT = 4
const MAX_MESSAGE_CHARS = 250
const MAX_SELECTION_CHARS = 1200
const MAX_PRIOR_TURNS = 3
const MAX_PRIOR_ANSWER_CHARS = 200

export interface QuickAskTurn { q: string; a: string }

export interface QuickAskPromptOptions {
  question: string
  pagePath?: string
  chatTitle?: string
  recentMessages?: { role: string; text: string }[]
  selection?: string
  includeContext: boolean
  /** Earlier Q/A turns in this overlay session. */
  priorTurns?: QuickAskTurn[]
}

function oneLine(text: string): string {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…` : text
}

export function buildQuickAskPrompt(opts: QuickAskPromptOptions): string {
  const question = String(opts.question ?? '').trim()
  if (!opts.includeContext) return question

  const lines: string[] = ['Context:']
  const pagePath = oneLine(opts.pagePath || '')
  if (pagePath) lines.push(`Screen: ${cap(pagePath, 160)}`)
  const chatTitle = oneLine(opts.chatTitle || '')
  if (chatTitle) lines.push(`Chat: ${cap(chatTitle, 120)}`)

  const recent = (opts.recentMessages ?? [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .slice(-MAX_RECENT)
    .map((m) => ({ role: m.role, text: cap(oneLine(messageProse(m.text || '')), MAX_MESSAGE_CHARS) }))
    .filter((m) => m.text)
  if (recent.length) {
    lines.push('Recent messages:')
    for (const m of recent) lines.push(`- ${m.role}: ${m.text}`)
  }

  const prior = (opts.priorTurns ?? []).slice(-MAX_PRIOR_TURNS).filter((t) => t.q.trim() || t.a.trim())
  if (prior.length) {
    lines.push('Earlier in this quick ask:')
    for (const t of prior) {
      lines.push(`Q: ${cap(oneLine(t.q), MAX_MESSAGE_CHARS)}`)
      lines.push(`A: ${cap(oneLine(messageProse(t.a || '')), MAX_PRIOR_ANSWER_CHARS)}`)
    }
  }

  const selection = oneLine(opts.selection || '')
  if (selection) {
    const base = lines.join('\n')
    const room = Math.min(MAX_SELECTION_CHARS, Math.max(0, MAX_QUICK_CONTEXT_CHARS - base.length - 12))
    if (room > 20) {
      lines.push('Selection:')
      lines.push(cap(selection, room))
    }
  }

  const context = cap(lines.join('\n'), MAX_QUICK_CONTEXT_CHARS)
  return question ? `${context}\n\n${question}` : context
}
