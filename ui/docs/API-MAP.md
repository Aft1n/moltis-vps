# API map: data layer for pages (READ before coding a page)

Owner: data-layer agent. Every Moltis feature the UI needs is wrapped in `app/api/<domain>.ts` (types + ONE composable)
plus the Pinia chat store `app/stores/chat.ts`. Pages never call `rpc()` directly unless something here is missing
(then ask). Verified against the live server (`20261023.01`) read-only, the native UI source and the Moltis Rust source
(`github.com/moltis-org/moltis`, Dec 2026). Items marked **(unverified)** could not be exercised read-only.

## Conventions

- Import explicitly: `import { useSessions } from '~/api/sessions'` (`app/api/` is NOT auto-imported). The chat store
  `useChatStore` (`~/stores/chat`) IS auto-imported (Pinia stores dir); `useChat()` from `~/api/chat` returns the same store.
- Every composable returns plain refs + async action functions. Actions **throw** on failure (`RpcFailure` / `ApiError`,
  both have `.message`); show `errMsg(e)` in a toast. List state refreshes itself after mutations and on reconnect.
- Composables marked **shared** are singletons (`createSharedComposable`): calling them in many components costs one
  fetch and one set of listeners; listeners are removed when the last user unmounts. Others are per-call (one per page).
- State naming: `loading` (first/refresh load), `error` (load error string | null), `refresh()`.
- Raw server objects are kept as-is (mixed camelCase/snake_case is the server's, e.g. session `agentId` + `sandbox_enabled`).
- Server timestamps are **epoch milliseconds** unless noted.
- WebSocket frames from client are capped at **512 KB** (`hello.policy.maxPayload`); a bigger frame is dropped with an
  `error` event and the RPC never answers. The chat store recompresses images to fit; don't send big blobs over RPC.
- Media produced by the agent or uploaded: `mediaUrl(sessionKey, filename)` from `~/core/api` → `/api/sessions/{key}/media/{file}`.
- Infra note: OAuth provider login redirects to **`/auth/callback`** and shares live at **`/share/{id}`**; both must be
  proxied to Moltis (like `/api`, `/ws`).

## Shared (`app/api/shared.ts`)

| Export | What |
|---|---|
| `errMsg(e, fallback?)` | message string from any error |
| `asArray<T>(payload, key?)` | array from `[...]` or `{key:[...]}` |
| `whenConnected()` | promise resolving when the socket is ready |
| `subscribeExtra(events)` | additive `subscribe` for events missing from core `SUBSCRIBED_EVENTS` (re-subscribes on reconnect) |
| `uuid()`, `baseName(path)` | small utils |
| `useGon()` **shared** | `{ gon: ShallowRef<Gon|null>, refresh }` from `GET /api/gon`: `tts_enabled`, `stt_enabled`, `voice_enabled`, `terminal_enabled`, `connectors_enabled`, `graphql_enabled`, `reasoning_default`, `vault_status`, `update{available,latest_version,release_url}`, `mem{process,available,total}`, `version`, `identity{name,emoji,user_name,soul}`, `deploy_platform`, `heartbeat_config`, `channel_descriptors`, `webhook_profiles`, `counts` |

---

## Chat — `app/stores/chat.ts` (`useChatStore`) + `app/api/chat.ts` (`useChat`, types, helpers)

### Message model (flat timeline, one item per bubble/card)

```ts
interface ChatMessage {
  id: string                    // stable key: 'h<historyIndex>' (from history) or 'l<n>' (live/local)
  role: 'user' | 'assistant' | 'tool' | 'notice' | 'error'
  text: string                  // markdown source (user/assistant/notice); '' for tool
  createdAt: number
  reasoning?: string            // assistant: thinking shown as a disclosure; tool: thinking that led to the call
  images?: { url: string; name?: string }[]          // user: data URLs or media URLs; tool: screenshots
  documents?: { url: string; name: string; mime?: string; size?: number }[]  // user uploads, tool `send_document`
  audio?: string                // media URL (voice message / spoken reply / TTS)
  tool?: ChatToolCall           // role 'tool'
  runId?: string; historyIndex?: number; seq?: number
  model?: string; provider?: string
  usage?: { input: number; output: number; cacheRead: number; cacheWrite: number; durationMs: number }
  replyMedium?: 'text' | 'voice'
  streaming?: boolean           // assistant text still arriving / tool still running
  pending?: boolean             // optimistic user message not yet accepted by the server
  failed?: boolean              // user message the server refused (an 'error' item follows)
  queued?: boolean              // in `view.queue` (server will run it after the current reply)
  aborted?: boolean             // assistant reply stopped by the user (partial text kept)
  channel?: { channel_type?: string; username?: string; sender_name?: string; message_kind?: string }  // came from Telegram etc.
  title?: string                // notice title (e.g. 'Sandbox', 'Auto-continue', 'By the way')
  error?: ChatErrorInfo         // role 'error': { title?, detail, type?, canContinue?, retryAfterMs?, resetsAt?, provider? }
  compact?: CompactInfo         // notice: conversation was compacted { mode?, messageCount?, totalTokens?, contextWindow?, summary? }
  context?: ChatContext         // notice from /context
  feedback?: 'positive' | 'negative' | null
}
interface ChatToolCall {
  id: string; name: string                    // e.g. 'exec', 'browser', 'web_fetch', 'web_search', 'memory_save', 'spawn_agent'
  args: Record<string, unknown>               // internal `_*` keys and nulls removed
  status: 'running' | 'ok' | 'error' | 'rejected'
  summary: string                             // friendly one-liner: "Ran `ls -la`", "Searched the web for “x”"
  result?: ToolResult | null                  // { stdout?, stderr?, exit_code?, screenshot?, document_ref?, filename?, mime_type?, size_bytes?, points?, label?, map_links?, ...any }
  error?: string
  executionMode?: string                      // 'sandbox' | 'host' (browser)
}
```

History mapping: user content arrays → `text` + `images`; `documents` → media URLs; `audio` → media URL; channel
messages get `channel` and the `[Telegram from …]` prefix stripped; persisted compaction summaries (user messages
starting `[Conversation Summary]`/`[Conversation Compacted]`) become a `notice` with `compact.summary`; persisted
`notice` entries → `notice`; `system` entries (LLM-facing) are skipped, as the native UI does; `llmApiResponse` dropped.

### Per-session view & status

```ts
interface SessionView {           // store.views[key]; store.view = active one
  key: string; messages: ChatMessage[]; queue: ChatMessage[]   // queue = user msgs waiting for the current reply
  loaded: boolean; loading: boolean; loadingOlder: boolean; error: string | null
  hasMore: boolean; nextCursor: number | null; total: number | null   // older-history paging
  lastHistoryIndex: number; lastSeq: number; commandMode: boolean      // commandMode = '/sh' shell mode on
}
interface SessionStatus {         // store.statuses[key] / store.statusOf(key) — kept for EVERY session (sidebar dots)
  replying: boolean; runId: string | null
  thinking: boolean               // waiting for first token/tool (show orb 'thinking')
  thinkingText: string            // live reasoning (cumulative) — show under the orb while thinking
  voicePending: boolean           // a voice reply is being prepared
  retry: { at: number; inMs: number; rateLimited: boolean } | null   // provider hiccup, auto-retrying
  unread: boolean
}
interface ApprovalRequest { requestId: string; command: string; sessionKey: string | null; receivedAt: number; expiresAt: number }
```

### `useChatStore()` API

State/getters: `activeKey`, `views`, `statuses`, `approvals` (all sessions), `activeApprovals` (current session),
`view`, `messages`, `queue`, `status`, `replying`, `anyReplying`, `context` (ShallowRef<ChatContext|null>, active
session, refreshed on open/after replies), `contextUsage` (`{used, window, percent} | null`), `model` (effective model id
for the active session incl. reasoning suffix, `''` = server default), `feedbackEnabled`.

| Action | Does | Server |
|---|---|---|
| `open(key, {projectId?, isNew?})` | make session active, load latest history (120), restore model, mark seen | `sessions.switch {key, include_history:false, project_id?}` + `GET /api/sessions/{key}/history?limit=120` |
| `newSession({projectId?}) → key` | creates `session:<uuid>` (server auto-creates on switch; inherits agent) and opens it | `sessions.switch` |
| `loadOlder()` | prepend older page (call when scrolled to top while `view.hasMore`) | `GET …/history?cursor=<nextCursor>&limit=120` |
| `reload()` | re-fetch active history | same |
| `send({text, files?, images?, model?, voice?, sessionKey?})` | optimistic user bubble, uploads non-image files, compresses images (fits 512 KB), handles local slash commands, `/sh` mode | `chat.send {text|content, _session_key, _seq, model?, _document_files?, _input_medium?, _audio_filename?, _stt_provider?}` → `{runId}` or `{queued:true}` |
| `sendVoice(blob, {provider?, language?}) → text` | transcribe recorded audio then send it as a voice message (`replyMedium` may come back 'voice') | `POST /api/sessions/{key}/upload?transcribe=true&provider=` (raw body, `Content-Type` = blob type) |
| `abort(key?)` | stop the reply (partial kept, `aborted:true`) | `chat.abort {sessionKey, runId?}` |
| `cancelQueued(key?)` | drop all queued messages | `chat.cancel_queued {sessionKey}` |
| `clear(key?)` | wipe the conversation | `chat.clear {_session_key}` → event `session_cleared` |
| `compact(key?)` | summarize to save tokens, then reload | `chat.compact {_session_key}` (note: `sessions.compact` is a server no-op) |
| `retry(kind)` | `'again' \| 'details' \| 'concise'` canned follow-ups (native "retry" menu) | `chat.send` |
| `continueRun()` | answer an error with `canContinue` ("iteration limit reached") | `chat.send` |
| `resolveApproval(requestId, 'approved'\|'denied')` | answer a command-approval card (expires after 120 s) | `exec.approval.resolve {requestId, decision, command?}` |
| `voiceIt(msg)` | speak an assistant message; sets `msg.audio` | `sessions.voice.generate {key, runId?, messageIndex?}` → `{audio, ttsProvider}` |
| `rate(msg, 'positive'\|'negative')` | thumbs; same value again clears; only when `feedbackEnabled` and `msg.runId` | `feedback.submit {sessionKey, messageId: runId, signal}` |
| `forkFrom(msg) → newKey` | branch the conversation after this message | `sessions.fork {key, forkPoint: historyIndex+1}` |
| `setModel(id, key?)` | choose model for the session (pass `withReasoning(base, effort)` from models) | `sessions.patch {key, model}` |
| `runSlash(name, args)` | run a local slash command (see `SLASH_COMMANDS`) | various |
| `refreshContext()` | token/context usage, sandbox, tools, skills, prompt memory | `chat.context {_session_key}` |
| `rawPrompt()` / `fullContext()` | "what the assistant sees" (Advanced) | `chat.raw_prompt` / `chat.full_context` |
| `refreshPromptMemory()` | reload MEMORY.md snapshot into the prompt | `chat.prompt_memory.refresh` |
| `dismiss(messageId)` | remove a local notice/error item | — |
| `statusOf(key)` | status for any session (defaults when unknown) | — |

`app/api/chat.ts` also exports: `useChat()`, types above, `SLASH_COMMANDS: {name, description, args?}[]`
(btw, clear, compact, context, fast, fork, insights, mode, new, reset, rollback, sh), `RETRY_PROMPTS`,
`CONTINUE_PROMPT`, `APPROVAL_TIMEOUT_MS`, and pure helpers `parseSlash(text)`, `toolSummary(name, args, mode?)`,
`cleanToolArgs(args)`, `formatTokens(n)`, `tokensPerSecond(usage)`, `historyToMessages(entries, key)`,
`fetchHistory(key, {cursor?, limit?})`, `uploadFile(key, file)`, `transcribe(key, blob, opts)`.

### Streaming events handled (server event `chat`, `payload.state`)

`thinking` → status.thinking · `thinking_text` (**cumulative** text, replaces) → status.thinkingText ·
`thinking_done` (no-op) · `voice_pending` → status.voicePending · `delta` (**incremental**, appended; leading
whitespace-only deltas ignored) → streaming assistant message (gets current thinking as `reasoning`) ·
`tool_call_start` → `tool` message status running (thinking moved into its `reasoning`) · `tool_call_end` → result/
error, status ok/error/rejected (an end arriving before its start is held and applied) · `final` → authoritative
text/reasoning/usage/audio/historyIndex; skipped if `messageIndex <= lastHistoryIndex` (already loaded) · `user_message`
(echo of any client's send; matched to our optimistic bubble by `seq`, so not duplicated; also moves queued messages
into the timeline when the server starts them) · `channel_user` (inbound Telegram/…; marks unread) · `auto_compact` /
`compact` (phase start/done/error → compaction notice, debounced to one card) · `retrying` → status.retry ·
`error` → `error` item (+`canContinue`) · `aborted` → keeps `partialMessage` · `notice` → notice item ·
`queue_cleared` → empties `view.queue` · `session_cleared` → empties the view · `rejected` (channel security) → error ·
`queued` (handled via the send response) · `iteration`, `sub_agent_start/end` ignored (the `spawn_agent` tool card covers it).
Also: `exec.approval.requested {requestId, command, sessionKey}` → `approvals` (pending ones re-fetched with
`exec.approval.request` on reconnect); WS `error` event → error item; `location.request` → answers with browser
geolocation via `location.result`.

Reconnect: on every reconnect the active session is re-switched and its history reloaded; `sessions.switch` returns
`replying`/`thinkingText`/`voicePending` so the orb resumes; tokens missed while offline are lost but `final` carries
the full text. Non-active loaded views are marked stale and reload on next `open`.

---

## Sessions — `app/api/sessions.ts` → `useSessions()` **shared**

Session keys: `main` (default, can't rename/delete), `session:<uuid>` (web), `cron:<…>` (routines),
`<channel>:<account>:<chat>[:<thread>]` (telegram, discord, slack, matrix, msteams, whatsapp, signal, nostr…).

```ts
interface SessionEntry {          // raw from GET /api/sessions (same as sessions.list)
  key: string; id: string; label: string | null; preview: string | null; model: string | null
  messageCount: number; lastSeenMessageCount: number; createdAt: number; updatedAt: number; version: number
  archived: boolean; agentId: string | null; agent_id: string | null; projectId: string | null
  modeId: string | null; mode_id: string | null; node_id: string | null; mcpDisabled: boolean
  sandbox_enabled: boolean | null; sandbox_image: string | null; worktree_branch: string | null
  parentSessionKey: string | null; forkPoint: number | null
  channelBinding: string | null   // JSON {channel_type, account_id, chat_id, thread_id} — see channelBindingOf()
  activeChannel: boolean; externalAgentKind: string | null; replying: boolean
}
interface SessionItem extends SessionEntry { replying: boolean; unread: boolean; title: string; kind: SessionKind }
type SessionKind = 'main' | 'chat' | 'channel' | 'cron'
```

State: `sessions: ComputedRef<SessionItem[]>` (main first, then newest; live `replying`/`unread` from the chat store),
`loading`, `error`, `hasMore`, `total`.

| Action | Server |
|---|---|
| `refresh()` / `loadMore()` | `GET /api/sessions?limit=&cursor=` → `{sessions, hasMore, nextCursor, total}` |
| `get(key)` | — |
| `search(query, {includeArchived?, limit?}) → SearchHit[]` `{sessionKey, snippet, role, messageIndex, label, archived}` | `sessions.search {query, limit, includeArchived}` |
| `rename(key, label)` / `archive(key, archived?)` / `patch(key, fields)` | `sessions.patch {key, label?, archived?, model?, projectId?, sandboxEnabled?, sandboxImage?, sandboxBackend?, mcpDisabled?, modeId?, worktreeBranch?, channelBinding: null}` (null clears) |
| `generateTitle(key) → label` | `sessions.generate_title {key}` |
| `remove(key, {force?})` | `sessions.delete {key, force}` (error containing "uncommitted changes" → confirm, retry with force) |
| `reset(key)` | `sessions.reset {key}` (clears history; `chat.clear` is the chat-store equivalent) |
| `fork(key, {forkPoint?, label?}) → newKey` | `sessions.fork` → `{sessionKey, forkPoint, …}` |
| `branches(key)` | `sessions.branches {key}` → `[{key,label,forkPoint,messageCount,createdAt}]` |
| `share(key, 'public'\|'private') → {url, id, visibility, accessKey?, …}` | `sessions.share.create {key, visibility}` (url = origin + path + `?k=accessKey` for private) |
| `listShares(key)` / `revokeShare(id)` | `sessions.share.list {key}` / `sessions.share.revoke {id}` |
| `setAgent(key, agentId)` | `agents.set_session {session_key, agent_id}` |
| `listModes()` / `setMode(key, modeId\|null)` | `modes.list` → `{modes:[{id,name,description,prompt}]}` / `modes.set_session {session_key, mode_id}` |
| `setNode(key, nodeId\|null)` | `nodes.set_session {session_key, node_id}` |
| `unbindChannel(key)` | `sessions.patch {key, channelBinding:null}` (only for attached sessions, see `canUnbindChannel`) |
| `runDetail(key, runId)` | `sessions.run_detail {sessionKey, runId}` → `{runId, messages, summary{userMessages,toolCalls,assistantMessages}}` |
| `preview(key, limit?)` | `sessions.preview {key, limit}` → `{messages}` |
| `clearAll() → deleted` | `sessions.clear_all` (keeps main, channel-bound and cron sessions) |
| `exportMarkdown(key, title?) → string` | pages through `GET …/history?limit=500` |

Pure helpers (exported): `sessionTitle(entry)`, `sessionKind(key)`, `channelOfKey(key)`, `channelBindingOf(entry)`,
`canUnbindChannel(entry)`, `canRename(key)`, `canArchive(entry)`, `groupByDate(items, now?) → {label, items}[]`
(Today / Yesterday / Previous 7 days / Previous 30 days / Older), `buildForkTree(items) → {item, depth}[]`.
Events: `session {kind: created|patched|deleted, sessionKey}`; chat `final`/`session_cleared`/`channel_user` (debounced refresh).

---

## Models & providers — `app/api/models.ts` → `useModels()` **shared**

Model id format: `<provider>::<model>` (e.g. `custom-opendesign::deepseek-v4-pro`). Reasoning effort is a virtual
suffix `@reasoning-<effort>` (`minimal|low|medium|high|xhigh|max`); `models.list` returns those variants as separate
entries — hide them in pickers (`choices` does) and use `withReasoning(base, effort)`.

```ts
interface ModelInfo { id; provider; displayName; supportsTools; supportsVision; supportsReasoning; preferred; recommended;
  createdAt?: number|null; disabled?: boolean /* list_all only */; unsupported: boolean; unsupportedReason?: string|null }
interface ProviderInfo { name; displayName; authType: 'api-key'|'oauth'|'local'; configured; keyOptional; requiresModel;
  baseUrl: string|null; defaultBaseUrl: string|null; model: string|null; models: unknown[]; uiOrder: number }
interface ProviderGroup { provider; displayName; authType; models: ModelInfo[] /* list_all, sorted preferred→recommended→newest */ }
```

State: `models` (models.list: chat-selectable incl. variants), `choices` (no variants, preferred first), `allModels`
(models.list_all incl. disabled; loaded by `refreshAll()`), `providers`, `configured` (configured providers),
`groups` (ProviderGroup[]), `loading`, `error`, `defaultModelId`, `detect` (`{running, progress{total,checked,supported,
unsupported,errors}|null, error}`), `localDownloads` (Record<modelId, {progress?, downloaded?, total?, complete?, error?}>).

| Action | Server |
|---|---|
| `refresh()` / `refreshAll()` | `models.list` / `models.list_all` + `providers.available` |
| `enableModel(id)` / `disableModel(id)` | `models.enable` / `models.disable {modelId}` |
| `testModel(id) → {ok, error?}` | `models.test {modelId}` (real LLM call) |
| `detectModels(provider?)` / `cancelDetect()` | `models.detect_supported {provider?}` (progress via `models.updated` phases start/progress/complete/cancelled/error) / `models.cancel_detect` |
| `validateKey({provider, apiKey, baseUrl?, model?}, onProgress?) → {valid, models?, error?}` | `providers.validate_key {…, requestId}` + event `providers.validate.progress` (subscribed here) |
| `saveKey({provider, apiKey, baseUrl?, model?})` | `providers.save_key` |
| `removeProvider(provider)` | `providers.remove_key {provider}` |
| `addCustom({baseUrl, apiKey, model}) → {providerName, …}` | `providers.add_custom` |
| `savePreferred(provider, modelIds)` / `saveModel(provider, model)` | `providers.save_models {provider, models}` / `providers.save_model {provider, model}` |
| `oauthStart(provider) → {status:'already'\|'browser'\|'device'\|'error', authUrl?, verificationUrl?, userCode?, error?}` | `providers.oauth.start {provider, redirectUri: origin+'/auth/callback'}` |
| `oauthComplete(provider, callbackUrlOrCode)` / `oauthStatus(provider)` / `waitForOAuth(provider, timeoutMs?) → boolean` | `providers.oauth.complete {provider, callback}` / `providers.oauth.status {provider}` (polls every 2 s) |
| `local.status()` / `.systemInfo()` / `.models()` / `.modelStates()` | `providers.local.status` / `.system_info` / `.models` / `.model_states` |
| `local.searchHf(query, backend, limit?)` | `providers.local.search_hf {query, backend, limit}` |
| `local.configure(modelId, backend)` / `local.configureCustom({hfRepo, backend, hfFilename?})` | `providers.local.configure` / `.configure_custom` → `{modelId}`; download progress → `localDownloads` (`local-llm.download`) |
| `local.load(id)` / `local.unload(id)` / `local.remove(id)` | `providers.local.load` / `.unload` / `.remove_model {modelId}` |

Pure helpers: `REASONING_SEP`, `REASONING_EFFORTS`, `parseModelId(id) → {baseId, effort, provider, name}`,
`withReasoning(baseId, effort)`, `isReasoningVariant(id)`, `modelLabel(m)`.
Events: `models.updated` (debounced refresh; detection progress), `local-llm.download`, `local-llm.lifecycle`.
The connection store's `useConnection().models` (bootstrap) is also refreshed by core on `models.updated`.

---

<!-- Remaining domains (agents, skills, projects, memory, routines, channels, tools, settings, advanced) follow below. -->
