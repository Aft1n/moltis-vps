# Moltis UI: shared contract (READ FIRST)

Goal: a beautiful, playful, responsive Nuxt 4 SPA + PWA front end for Moltis (a Rust AI agent server). Not
coding-centric: a generic personal-assistant app (think Grok app + OpenBot + the "Dot" assistant): big friendly chat,
a living dot-orb agent, soft gradients, springy animation. It hides Moltis' complexity (friendly names, progressive
disclosure, an "Advanced" corner) but must cover EVERY Moltis feature reachable via its API.

Stack (already installed, do NOT run installs/builds/formatters/typecheck yourself; the orchestrator does that once):
Nuxt 4 (`ssr:false`, source dir `app/`), Vue 3 `<script setup lang="ts">`, Pinia, Tailwind v4 (`@tailwindcss/vite`,
CSS-first `@theme`), `motion-v` (Motion for Vue: `<Motion>`, `AnimatePresence`, spring/stagger), `@vueuse/core`, `@nuxt/icon`
(use `<Icon name="lucide:send" />`; ONLY the lucide collection is bundled), `markdown-it`, `dompurify`, `shiki` (lazy-load).
Fonts: `@fontsource-variable/bricolage-grotesque` (display/UI), `@fontsource-variable/geist-mono` (mono).
No external CDNs/fonts/images at runtime (PWA must work offline-shell).

## Transport (already written: use it, do not rewrite)

- `app/core/rpc.ts` exports `moltis` (WebSocket `/ws/chat` JSON-RPC client), `RpcFailure`, `SUBSCRIBED_EVENTS`.
- `app/composables/useMoltis.ts`: `useMoltis()` -> `{ rpc, on, onReady, state }` (listeners auto-removed on scope dispose);
  `useRpcQuery(method, params?, {refreshOn?: string[]})` -> `{ data, pending, error, refresh }` (refetches on reconnect).
- `app/core/api.ts`: `api(path, {method?, body?})` REST helper (cookie auth, same-origin), `ApiError`, `mediaUrl(sessionKey, file)`.
- `app/stores/connection.ts`: `useConnection()` -> `auth`, `bootstrap`, `identity`, `models`, `counts`, `status`, `login(pw)`, `logout()`, `init()`.
- `app/middleware/auth.global.ts` gates routes; `/login` and `/setup` are the only open routes.
- RPC is the primary API: `const { rpc } = useMoltis(); await rpc('sessions.list')`. The full list of ~107 RPC methods with
  their types is in `docs/moltis-ref/rpc-methods.ts`; event payload types in `docs/moltis-ref/ws-events.ts`. The native
  UI source you can mine for exact param names/behaviour is under `docs/moltis-ref/` (`pages/*.tsx`, `pages/sections/*.tsx`,
  `chat-send.ts`, `chat-handlers.ts`, `session-render.ts`, `login-app.tsx`, `onboarding-view.tsx`, `voice-input.ts`, `push.ts`,
  `media-drop.ts`) and Moltis docs under `docs/moltis-ref/docs/*.md`. `docs/schema.graphql` is the GraphQL schema (we use RPC, not GraphQL).
- REST used besides RPC: `GET /api/auth/status`, `POST /api/auth/login|logout|setup|password/change`, passkeys under
  `/api/auth/passkey/*`, `GET /api/bootstrap`, `GET /api/gon`, `GET /api/sessions`, `POST /api/sessions/{key}/upload`
  (raw bytes; see `docs/moltis-ref/upload_routes.rs`), `GET /api/sessions/{key}/media/{file}`, `/api/skills`, `/api/mcp`,
  `/api/hooks`, `/api/ssh*`, `/api/push/*` (web push), `/share/{id}`. Read the native page sources to find which a feature needs.

### Chat essentials (verified against the native UI)
- Send: `rpc('chat.send', { text, _session_key, model?, _seq? })`; with images use
  `{ content: [{type:'text', text}, {type:'image_url', image_url:{url: dataUrl}}], _session_key }`. Other params:
  `_document_files` (uploaded docs), `_ephemeral`, `_tool_policy`. `chat.abort`, `chat.cancel_queued`, `chat.clear`, `chat.compact`.
- Streaming arrives as server event `chat` with `payload.state` in: `thinking`, `thinking_text`, `thinking_done`,
  `voice_pending`, `tool_call_start`, `tool_call_end`, `channel_user`, `user_message`, `delta`, `final`, `auto_compact`,
  `compact`, `retrying`, `error`, `aborted`, `notice`, `queue_cleared`, `session_cleared`. Payload carries `sessionKey`,
  `runId`, `text`, `reasoning`, `model`, token counts, `toolName/toolCallId/arguments/result/success`, `error`. See
  `docs/moltis-ref/ws-events.ts` (`ChatPayload`) and `chat-handlers.ts` for exact delta/final semantics (check whether `text` is cumulative).
- Sessions: `sessions.list`, `sessions.preview`, `sessions.search`, `sessions.patch`, `sessions.fork`, `sessions.delete`,
  `sessions.reset`, `sessions.compact`, share create/revoke, `chat.history`; default session key is `main`. Entries have
  `key,label,model,messageCount,preview,archived,replying,agentId,...` (`GET /api/sessions` shows the shape).
- Approvals: event `exec.approval.requested` -> user decides -> `rpc('exec.approval.resolve', ...)` (see ws-events/native page).
- Models: from `useConnection().models` (`id` like `custom-opendesign::deepseek-v4-pro`, `displayName`, `provider`,
  `supportsVision/Tools/Reasoning`). Reasoning effort is a model suffix `@reasoning-low|medium|high`.

## UI kit (written by the design-system agent; everyone else CONSUMES it). Spec: `docs/UI-KIT.md`.

## Route map and ownership (each agent edits ONLY its own files)

`app/nav.ts` (already written) lists every destination. Page files:

| Owner | Files |
|---|---|
| shell | `app/app.vue`, `app/layouts/**`, `app/assets/css/**`, `app/components/ui/**`, `app/components/shell/**`, `app/pages/login.vue`, `app/pages/setup.vue`, `app/pages/welcome.vue`, `app/composables/{useTheme,useToast,useConfirm,useInstall}.ts`, `app/plugins/**`, `app/middleware/**` (may extend), `nuxt.config.ts`, `public/**`, `app/sw/**` |
| chat | `app/pages/index.vue`, `app/pages/c/[key].vue`, `app/components/chat/**`, `app/stores/chat.ts`, `app/composables/useChat*.ts`, `app/composables/useVoice*.ts`, `app/utils/markdown.ts` |
| crew | `app/pages/{agents,skills,projects,memory}/**`/`.vue`, `app/components/{agents,skills,projects,memory}/**` |
| connect | `app/pages/{models,tools,channels}/**`/`.vue`, `app/components/{models,tools,channels}/**` |
| routines+settings | `app/pages/routines/**`, `app/pages/settings/**`, `app/pages/settings.vue`, `app/components/{routines,settings}/**` |
| advanced | `app/pages/advanced/**`, `app/components/advanced/**` |
| infra | `Dockerfile`, `Caddyfile`, `.github/workflows/**`, `../docker-compose.yml`, `../README.md` |

Shared files NOT in your column: do not edit. Need something from another slice? Use its documented name; the orchestrator reconciles.
Cross-slice names you may rely on: component `ChatSessionList` (chat agent provides, shell renders in its sidebar),
`useToast()`, `useConfirm()`, `useTheme()` (shell). Chat agent also provides `ChatAttachmentPreview`-style pieces internally only.

## Rules
- TypeScript strict-ish; avoid `any` except at the RPC payload boundary (`rpc<any>`) - prefer small local interfaces.
- Every page: wrap in `<UiPage>`, handle loading (skeleton), empty (`UiEmpty`) and error states, mobile-first, works at 360px
  wide, touch targets >= 44px, safe-area aware. Animate entrances (stagger lists, spring sheets) but respect
  `prefers-reduced-motion`.
- Friendly copy, no jargon in primary UI (e.g. "Crew" not "agent presets"); expose raw config/JSON only behind an "Advanced"/"Details" disclosure.
- Cover ALL actions the native page offers (create/edit/delete/toggle/test/import etc.), not just listing.
- Skip gates: do NOT run npm/nuxt/tsc/eslint/prettier. Edit files only. Re-read your own files once for syntax before finishing.
- Finish with a short report: files written, RPC methods/REST endpoints used, anything you could not cover and why.

## Reference sources
The COMPLETE native Moltis UI source is in `docs/moltis-ref/native-src/` (pages/, pages/sections/, pages/chat/, pages/channels/,
pages/skills/, sessions/, ws/, stores/, onboarding/, locales/en). Mine it for exact RPC method names, params, payload shapes and feature
coverage. The top-level copies in `docs/moltis-ref/` are the same files for quick access.
