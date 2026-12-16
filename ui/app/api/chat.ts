// Chat domain: types, pure helpers and REST calls. Live state + actions live in the Pinia store `~/stores/chat`.
// Protocol notes (verified against the native UI + Moltis source): `delta` text is incremental, `thinking_text` is
// cumulative, `final` carries the authoritative full text and `messageIndex` (= REST `historyIndex`).
import { api, mediaUrl } from '~/core/api'
import { moltis } from '~/core/rpc'
import { baseName, errMsg } from './shared'
import { useChatStore } from '~/stores/chat'
import { detectRoutinePrompt, rederiveRoutinePrompts, type RoutinePromptInfo } from '~/utils/routineDelivery'

export type ChatRole = 'user' | 'assistant' | 'tool' | 'notice' | 'error'

export interface ChatImage { url: string; name?: string }
export interface ChatDocument { url: string; name: string; mime?: string; size?: number }
export interface MapPoint { label?: string; latitude?: number; longitude?: number; map_links?: Record<string, string> }

/** Tool output; known fields typed, anything else passes through. */
export interface ToolResult {
  stdout?: string
  stderr?: string
  exit_code?: number
  screenshot?: string
  screenshot_scale?: number
  caption?: string
  document_ref?: string
  filename?: string
  mime_type?: string
  size_bytes?: number
  points?: MapPoint[]
  latitude?: number
  longitude?: number
  label?: string
  map_links?: Record<string, string>
  [k: string]: unknown
}

export interface ChatToolCall {
  id: string
  name: string
  args: Record<string, unknown>
  status: 'running' | 'ok' | 'error' | 'rejected'
  summary: string
  result?: ToolResult | null
  error?: string
  executionMode?: string
}

export interface ChatUsage { input: number; output: number; cacheRead: number; cacheWrite: number; durationMs: number }

export interface ChatErrorInfo {
  title?: string
  detail: string
  type?: string
  canContinue?: boolean
  retryAfterMs?: number
  resetsAt?: number
  provider?: string
}

export interface CompactInfo {
  mode?: string
  messageCount?: number
  totalTokens?: number
  estimatedNextInputTokens?: number
  contextWindow?: number
  compactionTotalTokens?: number
  settingsHint?: string
  /** Summary text when loaded from history. */
  summary?: string
}

export interface ChannelInfo {
  channel_type?: string
  username?: string
  sender_name?: string
  message_kind?: string
  [k: string]: unknown
}

export interface ChatMessage {
  id: string
  role: ChatRole
  text: string
  createdAt: number
  reasoning?: string
  images?: ChatImage[]
  documents?: ChatDocument[]
  tool?: ChatToolCall
  runId?: string
  historyIndex?: number
  seq?: number
  model?: string
  provider?: string
  usage?: ChatUsage
  replyMedium?: 'text' | 'voice'
  streaming?: boolean
  pending?: boolean
  failed?: boolean
  queued?: boolean
  /** Local outbox id: the prompt is persisted and will be sent when the socket is ready. */
  outboxId?: string
  aborted?: boolean
  channel?: ChannelInfo
  title?: string
  error?: ChatErrorInfo
  compact?: CompactInfo
  context?: ChatContext
  /** Cron-injected task prompt or sessions_send report: rendered as a tiny folded routine row. */
  routinePrompt?: RoutinePromptInfo
  feedback?: 'positive' | 'negative' | null
}

export interface SessionView {
  key: string
  messages: ChatMessage[]
  queue: ChatMessage[]
  loaded: boolean
  loading: boolean
  loadingOlder: boolean
  error: string | null
  hasMore: boolean
  nextCursor: number | null
  total: number | null
  lastHistoryIndex: number
  lastSeq: number
  commandMode: boolean
  /** Server history for this view has landed at least once. */
  historyLoaded: boolean
  /** Messages are currently on screen from the offline cache. */
  cached?: boolean
}

export interface SessionStatus {
  replying: boolean
  runId: string | null
  thinking: boolean
  thinkingText: string
  retry: { at: number; inMs: number; rateLimited: boolean } | null
  unread: boolean
  /** Latest activity in this chat came from a routine run (cron session or recorded origin). */
  routine: boolean
}

export interface ApprovalRequest {
  requestId: string
  command: string
  sessionKey: string | null
  receivedAt: number
  expiresAt: number
}

export interface TokenUsage {
  contextWindow?: number
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  currentInputTokens?: number
  currentOutputTokens?: number
  currentCacheReadTokens?: number
  currentCacheWriteTokens?: number
  currentTotal?: number
  estimatedNextInputTokens?: number
  total?: number
}

/** `chat.context` payload (also the /context card). */
export interface ChatContext {
  session?: { key: string; label: string | null; messageCount: number; model: string | null; projectId: string | null; provider?: string }
  tokenUsage?: TokenUsage
  execution?: { mode?: 'sandbox' | 'host'; isRoot?: boolean; hostIsRoot?: boolean; promptSymbol?: string }
  sandbox?: { backend?: string; containerName?: string; enabled?: boolean; image?: string; mode?: string; scope?: string; workspaceMount?: string }
  promptMemory?: { chars?: number; fileSource?: string; mode?: string; path?: string; present?: boolean; snapshotActive?: boolean; style?: string; writeMode?: string } | null
  project?: Record<string, unknown> | null
  tools?: { name: string; description?: string }[]
  skills?: { name: string; description?: string; source?: string }[]
  mcpServers?: unknown[]
  mcpDisabled?: boolean
  supportsTools?: boolean
  [k: string]: unknown
}

/** Raw `chat` event payload (union of all states). */
export interface ChatPayload {
  state?: string
  sessionKey?: string
  runId?: string
  seq?: number
  text?: string
  reasoning?: string
  model?: string
  provider?: string
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  durationMs?: number
  requestInputTokens?: number
  requestOutputTokens?: number
  requestCacheReadTokens?: number
  requestCacheWriteTokens?: number
  messageIndex?: number
  replyMedium?: 'text' | 'voice'
  toolCallId?: string
  toolName?: string
  arguments?: Record<string, unknown>
  executionMode?: string
  success?: boolean
  rejected?: boolean
  result?: ToolResult
  error?: { title?: string; detail?: string; message?: string; type?: string; retryAfterMs?: number; canContinue?: boolean; resetsAt?: number; provider?: string } | string
  message?: string
  title?: string
  phase?: string
  mode?: string
  retryAfterMs?: number
  reason?: string
  count?: number
  channel?: ChannelInfo
  partialMessage?: { content?: string; reasoning?: string; model?: string; provider?: string; inputTokens?: number; outputTokens?: number; durationMs?: number; run_id?: string; created_at?: number }
  [k: string]: unknown
}

/** One entry of `GET /api/sessions/{key}/history` (hidden assistant tool-call frames are already removed). */
export interface HistoryEntry {
  role: 'user' | 'assistant' | 'tool_result' | 'notice' | 'system' | string
  historyIndex?: number
  messageIndex?: number | null
  content?: string | ContentBlock[]
  created_at?: number
  seq?: number
  run_id?: string
  reasoning?: string
  model?: string
  provider?: string
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  durationMs?: number
  documents?: { display_name?: string; stored_filename?: string; mime_type?: string; size_bytes?: number; media_ref?: string }[]
  channel?: ChannelInfo
  tool_call_id?: string
  tool_name?: string
  arguments?: Record<string, unknown>
  success?: boolean
  result?: ToolResult | null
  error?: string | null
  [k: string]: unknown
}

export type ContentBlock = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }

export interface HistoryPage {
  history: HistoryEntry[]
  hasMore: boolean
  nextCursor: number | null
  totalMessages: number | null
}

export interface UploadedDocument {
  display_name: string
  stored_filename: string
  mime_type: string
  size_bytes?: number
  url?: string
}

export interface SendInput {
  text?: string
  /** Images are compressed and sent inline (vision); other files are uploaded and attached as documents. */
  files?: File[]
  /** Already-prepared image data URLs. */
  images?: string[]
  /** Override the effective model id for this message. */
  model?: string
  sessionKey?: string
}

export type RetryKind = 'again' | 'details' | 'concise'

export interface SlashCommand { name: string; description: string; args?: string }

export const SLASH_COMMANDS: SlashCommand[] = [
  { name: 'btw', description: 'Quick side question (no tools, not saved)', args: '<question>' },
  { name: 'clear', description: 'Clear this conversation' },
  { name: 'compact', description: 'Summarize the conversation to save space' },
  { name: 'context', description: 'Show what the assistant is working with' },
  { name: 'fast', description: 'Toggle fast/priority mode', args: '[on|off]' },
  { name: 'insights', description: 'Usage stats (tokens, providers)', args: '[days]' },
  { name: 'mode', description: 'Switch conversation mode', args: '[name|none]' },
  { name: 'new', description: 'Start a new conversation' },
  { name: 'reset', description: 'Clear this conversation' },
  { name: 'rollback', description: 'File checkpoints (channels/CLI only)' },
  { name: 'split', description: 'Split this chat into a new one' },
  { name: 'sh', description: 'Shell mode: type commands directly', args: '[off]' },
]

export const RETRY_PROMPTS: Record<RetryKind, string> = {
  again: 'Please try again with a different response.',
  details: 'Please provide more details and expand on your answer.',
  concise: 'Please be more concise and brief in your response.',
}

export const CONTINUE_PROMPT = 'Please continue where you left off.'

/** Server-side wait for a command approval before it is auto-denied. */
export const APPROVAL_TIMEOUT_MS = 120_000

/** Max inbound WebSocket frame accepted by Moltis (hello.policy.maxPayload). */
export const MAX_WS_FRAME = 524_288

let localSeq = 0
/** Id for messages that are not (yet) from history. */
export const localId = () => `l${++localSeq}`

/** Parses "/name args" (lowercases the name). */
export function parseSlash(text: string): { name: string; args: string } | null {
  if (!text.startsWith('/')) return null
  const body = text.slice(1).trim()
  if (!body) return null
  const space = body.indexOf(' ')
  return space === -1
    ? { name: body.toLowerCase(), args: '' }
    : { name: body.slice(0, space).toLowerCase(), args: body.slice(space + 1).trim() }
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

/** Output tokens per second, or null when unknown. */
export function tokensPerSecond(usage?: ChatUsage): number | null {
  if (!usage || usage.output <= 0 || usage.durationMs <= 0) return null
  return usage.output / (usage.durationMs / 1000)
}

/** Context window fill for the token meter. */
export function contextUsage(ctx: ChatContext | null): { used: number; window: number; percent: number } | null {
  const tu = ctx?.tokenUsage
  if (!tu?.contextWindow) return null
  const used = tu.currentTotal || tu.estimatedNextInputTokens || tu.currentInputTokens || 0
  return { used, window: tu.contextWindow, percent: Math.min(100, Math.round((used / tu.contextWindow) * 100)) }
}

/** Tool arguments without Moltis plumbing (`_session_key`, `_conn_id`, …) and empty values. */
export function cleanToolArgs(args: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(args ?? {})) {
    if (!k.startsWith('_') && v !== null && v !== undefined) out[k] = v
  }
  return out
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const clip = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
function host(url: string): string {
  try { return new URL(url).host || url } catch { return url }
}

/** Friendly one-line description of a tool call. */
export function toolSummary(name: string, args: Record<string, unknown>, executionMode?: string): string {
  const file = baseName(str(args.file_path) || str(args.path))
  switch (name) {
    case 'exec': {
      const node = str(args.node)
      return `Ran \`${clip(str(args.command) || 'a command')}\`${node ? ` on ${node.replace(/^ssh:(target:)?/, '')}` : ''}`
    }
    case 'web_search': return `Searched the web for “${clip(str(args.query))}”`
    case 'web_fetch': return `Read ${host(str(args.url)) || 'a web page'}`
    case 'browser': {
      const url = str(args.url)
      const action = str(args.action) || 'browse'
      return `${url ? `Browsed ${host(url)}` : `Browser: ${action}`}${executionMode ? ` (${executionMode})` : ''}`
    }
    case 'Read': case 'read_skill': return `Read ${file || str(args.name) || 'a file'}`
    case 'Write': return `Wrote ${file || 'a file'}`
    case 'Edit': case 'MultiEdit': return `Edited ${file || 'a file'}`
    case 'Grep': return `Searched files for “${clip(str(args.pattern))}”`
    case 'Glob': return `Looked for ${clip(str(args.pattern)) || 'files'}`
    case 'memory_save': return 'Saved to memory'
    case 'memory_search': return `Searched memory for “${clip(str(args.query))}”`
    case 'memory_get': return 'Looked something up in memory'
    case 'memory_delete': case 'memory_forget': return 'Removed something from memory'
    case 'send_document': return `Shared ${str(args.filename) || file || 'a file'}`
    case 'send_image': return 'Shared an image'
    case 'show_map': return `Showed a map${str(args.label) ? ` of ${str(args.label)}` : ''}`
    case 'get_user_location': return 'Checked your location'
    case 'spawn_agent': return `Asked a helper: ${clip(str(args.task) || str(args.prompt))}`
    case 'create_skill': return `Created skill ${str(args.name)}`.trim()
    case 'update_skill': case 'patch_skill': return `Updated skill ${str(args.name)}`.trim()
    case 'delete_skill': return `Deleted skill ${str(args.name)}`.trim()
    case 'cron': return 'Updated a routine'
    case 'calc': return `Calculated ${clip(str(args.expression))}`.trim()
    case 'speak': return 'Spoke out loud'
    case 'transcribe': return 'Transcribed audio'
    case 'send_message': return 'Sent a message'
    case 'sessions_send': return 'Messaged another conversation'
    default: return name.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
  }
}

/** `[Telegram from x] hi` → `hi` (channel messages carry a sender prefix for the model). */
export const stripChannelPrefix = (text: string) => text.replace(/^\[Telegram(?:\s+from\s+[^\]]+)?\]\s*/, '')

const COMPACTION_PREFIXES = ['[Conversation Summary]\n\n', '[Conversation Compacted]\n\n']

function parseContent(content: HistoryEntry['content']): { text: string; images: ChatImage[] } {
  if (typeof content === 'string') return { text: content, images: [] }
  let text = ''
  const images: ChatImage[] = []
  for (const block of content ?? []) {
    if (block.type === 'text') text = text ? `${text}\n\n${block.text}` : block.text
    else if (block.type === 'image_url' && block.image_url?.url) images.push({ url: block.image_url.url, name: 'image' })
  }
  return { text, images }
}

/** Images/documents a tool result carries (screenshots, send_image, send_document). */
export function toolAttachments(result: ToolResult | null | undefined, sessionKey: string): Pick<ChatMessage, 'images' | 'documents'> {
  const out: Pick<ChatMessage, 'images' | 'documents'> = {}
  const shot = str(result?.screenshot)
  if (shot) {
    // Live results carry a data URI or raw base64; persisted history carries a short media path.
    const isPath = shot.length < 1024 && /\.(png|jpe?g|webp|gif)$/i.test(shot)
    const url = shot.startsWith('data:') ? shot : isPath ? mediaUrl(sessionKey, baseName(shot)) : `data:image/png;base64,${shot}`
    out.images = [{ url, name: result?.caption || 'screenshot' }]
  }
  const ref = str(result?.document_ref)
  if (ref) {
    const stored = baseName(ref)
    out.documents = [{ url: mediaUrl(sessionKey, stored), name: result?.filename || stored, mime: result?.mime_type, size: result?.size_bytes }]
  }
  return out
}

/** Builds a `tool` timeline item from a live tool event or a persisted `tool_result`. */
export function makeToolMessage(
  t: { id: string; name: string; args?: Record<string, unknown>; status: ChatToolCall['status']; result?: ToolResult | null; error?: string; reasoning?: string; executionMode?: string },
  sessionKey: string,
  extra: Partial<ChatMessage> = {},
): ChatMessage {
  const args = cleanToolArgs(t.args)
  const msg: ChatMessage = {
    id: localId(),
    role: 'tool',
    text: '',
    createdAt: Date.now(),
    tool: { id: t.id, name: t.name, args, status: t.status, summary: toolSummary(t.name, args, t.executionMode), result: t.result ?? null, error: t.error, executionMode: t.executionMode },
    ...toolAttachments(t.result, sessionKey),
    ...extra,
  }
  if (t.reasoning) msg.reasoning = t.reasoning
  return msg
}

/** Maps REST history entries to timeline items (skips hidden/LLM-only entries). */
export function historyToMessages(entries: HistoryEntry[], sessionKey: string): ChatMessage[] {
  const out: ChatMessage[] = []
  for (const e of entries) {
    const idx = e.historyIndex ?? e.messageIndex ?? undefined
    const base = { id: idx === undefined ? localId() : `h${idx}`, historyIndex: idx, createdAt: e.created_at ?? 0, runId: e.run_id }
    if (e.role === 'user') {
      const { text, images } = parseContent(e.content)
      const prefix = COMPACTION_PREFIXES.find((p) => text.startsWith(p))
      if (prefix) {
        out.push({ ...base, role: 'notice', title: 'Conversation compacted', text: '', compact: { summary: text.slice(prefix.length) } })
        continue
      }
      const msg: ChatMessage = { ...base, role: 'user', text: e.channel ? stripChannelPrefix(text) : text, seq: e.seq }
      const routine = detectRoutinePrompt(msg.text, sessionKey)
      if (routine) msg.routinePrompt = routine
      if (images.length) msg.images = images
      const docs = (e.documents ?? []).flatMap((d) => {
        const stored = d.stored_filename || baseName(d.media_ref || '')
        return stored ? [{ url: mediaUrl(sessionKey, stored), name: d.display_name || stored, mime: d.mime_type, size: d.size_bytes }] : []
      })
      if (docs.length) msg.documents = docs
      if (e.channel) msg.channel = e.channel
      out.push(msg)
    } else if (e.role === 'assistant') {
      const text = parseContent(e.content).text
      if (!text.trim() && !e.reasoning) continue
      const msg: ChatMessage = {
        ...base,
        role: 'assistant',
        text,
        seq: e.seq,
        model: e.model,
        provider: e.provider,
        usage: { input: e.inputTokens ?? 0, output: e.outputTokens ?? 0, cacheRead: e.cacheReadTokens ?? 0, cacheWrite: e.cacheWriteTokens ?? 0, durationMs: e.durationMs ?? 0 },
      }
      if (e.reasoning) msg.reasoning = e.reasoning
      out.push(msg)
    } else if (e.role === 'tool_result') {
      out.push(makeToolMessage({
        id: e.tool_call_id || '',
        name: e.tool_name || 'tool',
        args: e.arguments,
        status: e.success ? 'ok' : 'error',
        result: e.result,
        error: e.error ?? undefined,
        reasoning: e.reasoning,
      }, sessionKey, base))
    } else if (e.role === 'notice') {
      out.push({ ...base, role: 'notice', text: parseContent(e.content).text })
    }
  }
  return rederiveRoutinePrompts(out, sessionKey)
}

/** One page of history, newest last. `cursor` = load entries older than this historyIndex. */
export async function fetchHistory(sessionKey: string, { cursor, limit = 120 }: { cursor?: number | null; limit?: number } = {}): Promise<HistoryPage> {
  const q = new URLSearchParams({ limit: String(limit) })
  if (cursor !== undefined && cursor !== null) q.set('cursor', String(cursor))
  const page = await api<Partial<HistoryPage>>(`/api/sessions/${encodeURIComponent(sessionKey)}/history?${q}`)
  return {
    history: page.history ?? [],
    hasMore: page.hasMore === true && Number.isInteger(page.nextCursor),
    nextCursor: page.hasMore === true && Number.isInteger(page.nextCursor) ? (page.nextCursor as number) : null,
    totalMessages: Number.isInteger(page.totalMessages) ? (page.totalMessages as number) : null,
  }
}

interface UploadResponse {
  ok: boolean
  url?: string
  filename?: string
  contentType?: string
  size?: number
  error?: string
}

const safeHeaderFilename = (name: string) => name.replace(/[^A-Za-z0-9._-]/g, '').replace(/^\.+/, '') || 'upload'

/** Upload a file into the session's media folder (max 25 MB). Returns the `_document_files` entry for chat.send. */
export async function uploadFile(sessionKey: string, file: File): Promise<UploadedDocument> {
  const type = file.type || 'application/octet-stream'
  const res = await api<UploadResponse>(`/api/sessions/${encodeURIComponent(sessionKey)}/upload`, {
    method: 'POST',
    body: file,
    headers: { 'Content-Type': type, 'X-Filename': safeHeaderFilename(file.name) },
  })
  if (!res?.ok) throw new Error(res?.error || 'File upload failed')
  return {
    display_name: file.name,
    stored_filename: res.filename || safeHeaderFilename(file.name),
    mime_type: res.contentType || type,
    size_bytes: res.size ?? file.size,
    url: res.url,
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = String(reader.result ?? '')
      const comma = url.indexOf(',')
      resolve(comma >= 0 ? url.slice(comma + 1) : '')
    }
    reader.onerror = () => reject(new Error('Could not read the recording'))
    reader.readAsDataURL(blob)
  })
}

/** Map a recording's MIME type to Moltis' STT `format` short name. */
function audioFormat(type: string): string {
  const base = type.split(';')[0]?.trim().toLowerCase() ?? ''
  if (base === 'audio/webm') return 'webm'
  if (base === 'audio/ogg' || base === 'audio/opus') return 'ogg'
  if (base === 'audio/wav' || base === 'audio/x-wav') return 'wav'
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/aac') return 'm4a'
  if (base === 'audio/pcm') return 'pcm'
  return 'mp3'
}

/** Max base64 audio per WS frame: Moltis caps frames at 512 KB (MAX_WS_FRAME), base64 inflates 4/3. */
const MAX_STT_AUDIO_BASE64 = 360_000

/** Speech-to-text over the ephemeral `stt.transcribe` RPC: the recording is never stored. */
export async function transcribe(blob: Blob, opts: { provider?: string; language?: string } = {}): Promise<{ text: string }> {
  const audio = await blobToBase64(blob)
  if (audio.length > MAX_STT_AUDIO_BASE64) {
    throw new Error('Recording is too long — keep voice input short, or type it instead.')
  }
  const params: Record<string, unknown> = { audio, format: audioFormat(blob.type || 'audio/webm') }
  if (opts.provider) params.provider = opts.provider
  if (opts.language) params.language = opts.language
  let res: { text?: string } | null
  try {
    res = await moltis.rpc<{ text?: string }>('stt.transcribe', params, 120_000)
  } catch (e) {
    throw new Error(`Transcription failed: ${errMsg(e, 'STT request failed')}`)
  }
  const text = (res?.text || '').trim()
  if (!text) throw new Error('No speech detected')
  return { text }
}

/** The chat store (same as `useChatStore()`), see docs/API-MAP.md. */
export function useChat() {
  return useChatStore()
}
