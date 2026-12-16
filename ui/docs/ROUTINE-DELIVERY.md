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

1. **Hidden execution session + origin-first delivery** (`ui/app/utils/routineDelivery.ts`):
   - No Moltis cron field targets an arbitrary existing web session: `SessionTarget::Named(name)`
     always maps to `cron:{name}` (`crates/gateway/src/server/prepare_core.rs:768-773`), and
     `AgentTurnRequest` has no `session_key` field (`crates/cron/src/service.rs:120-131`).
     `chat.inject` is registered (`crates/gateway/src/methods/services/core.rs:723`) but returns
     `"inject not yet implemented"` (`crates/chat/src/service/chat_impl.rs:304-306`). Hooks exist
     (`MessageSent`, etc.) but need server config, not UI assets. The deterministic user-facing
     route is therefore the `sessions_send` tool plus a client safety net.
   - New routines still run as `sessionTarget: { named: "routine-<slug>-<suffix>" }`
     (`cron:routine-...`) as a hidden execution session, but the prompt now ends with a
     **REQUIRED FINAL STEP**: call `sessions_send` with the exact origin key and a
     `Routine report: ...` message; do not finish without calling it.
   - Origin chat is stored in `localStorage` under `moltis:routine-origins` keyed by job id
     (`originSessionKey`, `routineName`, `targetSessionKey`). A one-time `cron.list` sync rebuilds
     this map from the job prompt (`Routine delivery (internal)` key), so RPC-retargeted jobs work
     without localStorage (`syncRoutineOriginsFromJobs`).
   - Client safety net (`ui/app/stores/chat.ts`): when a `cron:routine-*` session emits `final`,
     the UI checks the origin chat history for a message containing `Routine report:` or the
     report snippet (after a 2.5 s grace period). If missing, it forwards the report into the
     origin chat via `chat.send` with `_session_key = origin` and text `Routine report: ...`.
   - Routine (`cron:*`) sessions are hidden from the normal chat list and rail; they remain
     reachable from the Launchpad card fallback and the side panel routine row.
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
   plain-text excerpt. Clicking opens the **originating chat** (falling back to the hidden routine
   chat when no origin is known, then `/routines`). Jobs still posting into Launchpad show a
   one-click **Move to routine chat** action.
5. **Existing routines can be re-targeted** (`ui/app/components/side/SideChatInfo.vue`): the chat's
   Recurring and reminders list includes routines linked to that chat **and** unlinked routines
   still posting to Launchpad. Each shows **Deliver results here** (or **Move out of Launchpad**
   inside Launchpad). It patches the job to `{ named: "routine-..." }`, converts `systemEvent` to
   `agentTurn` if needed, appends the `sessions_send` delivery instruction for that chat, and
   records the origin. The user's Cyprus/Solis water-tank routine can therefore be opened in that
   chat → side panel → Plans → **Deliver results here**.

## Folded routine prompts

Cron-injected user messages are never shown as normal chat bubbles. `detectRoutinePrompt`
(`ui/app/utils/routineDelivery.ts`) tags them in both history (`historyToMessages`) and live
`user_message` events, and `ChatMessage.vue` renders a tiny collapsed row
`⟳ Routine ran · <routine name> · HH:MM` that expands to reveal the prompt text; the assistant
reply renders normally. Detection covers:

- any user message in a `cron:*` session;
- text containing `Routine delivery (internal)` or the `sessions_send tool with key` instruction;
- `sessions_send` forwarded reports (`Routine report: ...`, with or without a `[From: ...]` prefix);
- Moltis cron/heartbeat prefixes (`Events occurred since your last check.`, `Cron job fired [cron:...]`);
- old `systemEvent` prompts matched against the job `promptHead` synced from `cron.list`.

Hidden rows have no rewind/split/copy context menu, and `buildRecap` skips them so Elaborate /
ephemeral threads never see the injected prompt as user context.

Legacy `systemEvent` injections (plain user messages in `main` with no marker) are matched against
the synced cron jobs' normalized prompt hash and head (`promptHash`/`promptHead` stored in
`moltis:routine-origins` on every `cron.list` refresh; historical signatures also accumulate in
`moltis:routine-prompts` so prompts edited after a run still fold). In a routine-targeted session
(`cron:*` or a recorded target key), the first user message of each run is folded even without a
text match. Side-panel Overview turns/wrap-up and the Plans prefill skip routine prompts, and
Voice history omits them. `ChatMessage.vue` also derives the folded
state at render time from current origin metadata, so cached or late-synced messages fold without
waiting for a reload. The IndexedDB chat cache is versioned (`chat:v2:<key>`), stores raw messages
without routine flags, and re-derives them on hydrate/merge (schema bump discards pre-fix copies).
Launchpad card excerpts pass through `isRoutinePromptText` and are stripped of `[From: ...]`
prefixes, so prompts cannot leak into cards; the side panel list shows only routine name + schedule.

## Routine activity in the sidebar

- `chat` events in a `cron:*` session, or incoming messages (no client `seq`) in a session recorded
  as a routine origin (including origins synced from RPC-retargeted job text), set
  `SessionStatus.routine = true` alongside `unread` when the chat is not active
  (`ui/app/stores/chat.ts`). Opening the chat clears both.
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
