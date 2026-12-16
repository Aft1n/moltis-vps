# Routine delivery — root cause and fix

## Root cause

Moltis cron jobs cannot target an arbitrary web-chat session. Their destination is decided by
`sessionTarget` + `payload.kind`:

- `sessionTarget: "main"` is only valid with `payload.kind: "systemEvent"`
  (`/tmp/moltis-up/crates/cron/src/service.rs:876-888`). A system event is injected with
  `chat.send({ text })` and **no `_session_key`** (`crates/gateway/src/server/prepare_core.rs:711-722`),
  so `resolve_session_key_from_params` falls back to the default `"main"` session
  (`crates/chat/src/service/types.rs:777-798`). Every systemEvent routine therefore lands in
  Launchpad (`main`), no matter which chat created it.
- `sessionTarget: "isolated"` runs an `agentTurn` in a fresh throwaway session key
  `cron:<uuid>`; `sessionTarget: { "named": "<name>" }` (`SessionTarget::Named(String)`,
  `crates/cron/src/types.rs:65-73`) runs in `cron:<name>` and clears that session before each run
  (`crates/gateway/src/server/prepare_core.rs:768-782`). Neither writes into an existing
  `session:<uuid>` web chat.
- `payload.deliver` / `channel` / `to` only forwards the result to an external messaging channel
  (`crates/gateway/src/server/helpers.rs:805-823`); it is not a web-session destination.
  Validation also requires `channel` + `to` whenever `deliver: true` (`service.rs:890-910`).
- The agent-facing `cron` tool description explicitly tells the model to use
  `sessionTarget: "main"` + `payload.kind: "systemEvent"` for recurring responses
  (`crates/tools/src/cron_tool.rs:667-673`). A routine created by the agent from any chat therefore
  defaults to Launchpad.
- `sessionTarget` is a Rust enum serialized externally: `Named` is the JSON object
  `{ "named": "<name>" }`, not a bare string. The `cron` tool schema only advertises
  `"main" | "isolated"` (`crates/tools/src/cron_tool/schema.rs:75-79`).

What our UI did before this fix:

| Creation path | What it sent | Result |
| --- | --- | --- |
| Chat menu → Make a routine (`ui/app/pages/c/[key].vue`) | `sessionTarget: key.value` (e.g. `session:<uuid>`), `agentTurn`, `deliver: true` | Invalid target (`Named` is not a bare string) and `deliver: true` without `channel`/`to` is rejected. |
| Launchpad quick chip → Weekly routine (`ui/app/pages/index.vue`) | `sessionTarget: "main"`, `agentTurn`, `deliver: true` | Rejected (`main` requires `systemEvent`, and `deliver` needs channel/to). Older/manual jobs used `systemEvent` and posted into Launchpad. |
| Side panel → Recurring and reminders (`ui/app/components/side/SideChatInfo.vue`) | Tried `sessionTarget: props.sessionKey`, caught the error, fell back to `"isolated"` | Ran in throwaway `cron:<uuid>` chats, linked only by device-local `moltis:canvas-tasks`. |
| Routines page (`ui/app/pages/routines/index.vue`) | Defaulted to `main` + `systemEvent`; ignored `?session=` | New routines posted into Launchpad. |
| Agent `cron` tool (guided by Moltis tool text) | `main` + `systemEvent` | Posted into Launchpad. |

The reported daily morning report from the Cyprus/Solis water-tank chat was most likely created by
the agent (or the old routines page) with `main` + `systemEvent`, so Moltis injected it into
`main`. `cron.runs` returns each run's `output` and `sessionKey`
(`crates/cron/src/types.rs:135-152`; migration `crates/cron/migrations/20260406100000_cron_runs_session_key.sql`),
which the UI now uses for summaries.

## What Moltis honors

| Field | Values | Destination |
| --- | --- | --- |
| `sessionTarget` | `"main"` + `payload.kind: "systemEvent"` | Injected into session `main` (Launchpad) |
| `sessionTarget` | `"isolated"` + `payload.kind: "agentTurn"` | Throwaway `cron:<uuid>` per run |
| `sessionTarget` | `{ "named": "<name>" }` + `payload.kind: "agentTurn"` | Persistent routine chat `cron:<name>` (cleared before each run) |
| `payload.deliver` + `channel` + `to` | external channel account + destination | Sends output to that channel and records it in the bound channel conversation; does not target a web session |

There is **no field** that targets an existing `session:<uuid>` web chat. However, Moltis exposes
the `sessions_send` tool (`crates/tools/src/sessions_communicate.rs:420-470`), wired to
`chat.send({ text, _session_key: key })` (`crates/gateway/src/server/prepare_core/post_state.rs:1110-1139`).
An `agentTurn` routine can call `sessions_send` to deliver its answer into the originating web
chat. The agent sees its current session key in the Runtime Host line (`session=<key>`,
`docs/src/system-prompt.md`), and the UI knows the key when creating/retargeting a routine.

## v1 vs main

Compared Moltis release tag `20261211.01` (v1) with `main` (`e99643d`):
`git diff 20261211.01..main -- crates/cron crates/tools/src/cron_tool.rs crates/tools/src/cron_tool docs/src/scheduling.md crates/gateway/src/server/helpers.rs`
is empty. The only change in `prepare_core.rs` is unrelated (trusted-network proxy/approval
wiring). Session targeting, validation, `systemEvent` injection and `cron` tool guidance are
identical in v1 and main. The `cron_runs.session_key` column exists in both.

## Fix implemented

1. **Dedicated per-routine chat + origin metadata** (`ui/app/utils/routineDelivery.ts`):
   - New routines use `sessionTarget: { named: "routine-<slug>-<suffix>" }` -> Moltis session
     `cron:routine-...`. This is a real, persistent routine chat that shows the latest run.
   - Origin chat is stored in `localStorage` under `moltis:routine-origins` keyed by job id
     (`originSessionKey`, `routineName`, `targetSessionKey`).
   - For non-main origins, the routine prompt gets an internal instruction to send its final
     answer to the origin session with `sessions_send`. If `sessions_send` is unavailable or the
     server rejects named targets, the routine falls back to `isolated` and the result still lands
     in its own chat (and is visible in the Launchpad strip).
   - `routines.createForChat` centralizes creation, fallback and metadata recording
     (`ui/app/api/routines.ts`).
2. **Creation paths updated**:
   - Chat menu "Make a routine" (`ui/app/pages/c/[key].vue`) and side-panel "Schedule this chat"
     (`ui/app/components/side/SideChatInfo.vue`) use `createForChat` with the current session as
     origin.
   - Launchpad "Weekly routine" chip (`ui/app/pages/index.vue`) creates a routine chat with origin
     `main` and does not deliver back into Launchpad.
   - Routines page (`ui/app/pages/routines/index.vue`) reads `?session=<key>` as origin, defaults
     new routines to "Routine's own chat", supports editing named targets, and displays the target
     per routine.
   - `deliver: true` is no longer sent without `channel` + `to`.
3. **Agent policy** (`ui/skills/AGENTS-visual.md`, `ui/skills/rich-replies/SKILL.md`): when the
   agent creates a cron job it must not default to `main`/`systemEvent`; it uses `isolated` +
   `agentTurn` and appends a `sessions_send` instruction to the current session key from the
   Runtime Host line (skipped for `main` / `cron:` keys). Messaging channels keep
   `deliver_to_current_chat: true`.
4. **Launchpad summary strip** (`ui/app/components/chat/ChatRoutineStrip.vue`): above the Launchpad
   composer, shows up to three latest routine runs from `cron.runs` (per visible job): routine
   name, time, status badge, extracted GenUI facts (`stat`, `kv`, `table` row count, `summary`,
   `cards`, `checklist`, etc.) or a mini sparkline from chart/donut data, otherwise a ≤200-char
   plain-text excerpt. Clicking opens the routine's own chat (`cron:<name>`) or the recorded
   originating session; if no target exists it opens `/routines`. Jobs still posting into
   Launchpad show a one-click **Move to routine chat** action.
5. **Existing routines can be re-targeted** (`ui/app/components/side/SideChatInfo.vue`): the chat's
   Recurring and reminders list includes routines linked to that chat **and** unlinked routines
   still posting to Launchpad. Each shows **Deliver results here** (or **Move out of Launchpad**
   inside Launchpad). It patches the job to `{ named: "routine-..." }`, converts `systemEvent` to
   `agentTurn` if needed, appends the `sessions_send` delivery instruction for that chat, and
   records the origin. The user's Cyprus/Solis water-tank routine can therefore be opened in that
   chat → side panel → Plans → **Deliver results here**.

## Routine activity in the sidebar

- `chat` events in a `cron:*` session, or incoming messages (no client `seq`) in a session recorded
  as a routine origin, set `SessionStatus.routine = true` alongside `unread` when the chat is not
  active (`ui/app/stores/chat.ts`). Opening the chat clears both.
- `SessionItem.routine` drives a tiny accent dot plus a `lucide:repeat` marker in the sidebar list
  and collapsed rail (`ChatSessionList.vue`, `ChatSessionRail.vue`). Normal unread chats keep only
  the dot.
- Ordering uses `updatedAt`: Moltis touches session metadata on chat send start and completion
  (`crates/chat/src/service/chat_impl/send.rs:623,1345`), the `session` event carries the updated
  entry (`crates/httpd/src/server/runtime.rs:305`), and the UI applies both the event entry and an
  immediate local `updatedAt` bump (`bumpSessionActivity`) before the debounced list refresh.
  `main` stays above unpinned chats; pinned chats keep the existing order rule.
- Push notifications need no extra UI branch: Moltis calls `send_chat_push_notification` on every
  non-empty assistant `final` (`crates/chat/src/streaming.rs:506-523`, also
  `run_with_tools.rs:1320-1337`; present in v1 and main with `push-notifications` default-enabled),
  suppressed only for devices whose presence is watching that exact session. Routine chats and
  `sessions_send` origin chats therefore notify through the existing web-push path.

## Not verified live

No requests were made to moltis.lotor.in or Coolify and nothing was deployed. The behavior was
verified from source, typecheck, unit tests and static build only; live `sessions_send` delivery
and the production routine's retargeting still need one manual check after deploy.
