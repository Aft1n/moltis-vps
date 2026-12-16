# Feature gaps: Grok / Dot / Muse vs Moltis UI

Read-only analysis, 2026-12-16. Scope: which features make the Moltis UI **simpler, more intuitive, more
interactive**, benchmarked against Grok (xAI), Dot (New Computer) and Muse (Meta). No app code changed.

**Evidence labels:** `[V]` verified in this repo (`ui/app`, `ui/docs`, `/tmp/moltis-up` source) or on a public
page linked below. `[I]` inferred from product knowledge/search snippets, not verified in-app.

---

## 1. What we already ship `[V]`

| Area | Already in `ui/` |
|---|---|
| Chat | Streaming WS RPC, steer (`⌘Enter`), queue + cancel, abort, edit, retry/continue, rewind/split/fork/unite, bulk select, chat search (`⌘K`), offline IDB cache + outbox, push notifications |
| Message UX | Quote/selection popup (Elaborate, Read, Copy, More, Save to memory, Reply with quote, Ask follow-up), ephemeral sidechat modal, "Try again" |
| Surfaces | Launchpad `/` (starters, agent starters, routine strip), Canvas **side dock** with per-chat Overview (Focus / Suggested next / Made / Recent / Gaps), Crew tab, Sources, Chat info |
| Rich replies | ~50 GenUI blocks incl. confirm, draft, form, poll, checklist, stepper, sources, weather, itinerary, flashcards, receipt, files, before/after (`UI-KIT.md`, `ELEMENT-AUDIT.md`) |
| Companion | Crew personas + teams (leader delegates), projects, routines (cron + heartbeat + one-shot `at`), memory (status/config/files tree; `MEMORY.md`; auto-extract every 20 user msgs on `main`), skills, channels, tools/MCP |
| Voice/browser | Local Kokoro TTS + whisper STT, Talking mode, voice notes (`stt.transcribe` → text only), camera capture input, drag/paste images, browser handoff/control pane |
| Sharing | Public/private share links (`sessions.share.*`, `/share/{id}`), Markdown export, "Share chat" button |
| Navigation | Sidebar: Chat, Crew, Skills, Memory, Routines, Projects. Settings: 20+ tiles across 6 groups |
| PWA | Offline SW, manifest, push subscription, no share target |

Known gaps in baseline: no command palette beyond chat search, no message pin/star/reaction, no undo send, no
"remember this" confirmation state, no launchpad widgets/briefing surface, no tasks board, no image-gen UI, no
mood/tone controls, no per-agent voice, no PDF export, no PWA share target.

---

## 2. Competitor signature interactions

| Product | Verified `[V]` | Inferred `[I]` |
|---|---|---|
| **Grok** (xAI) | Live web/X search; multi-agent mode; Imagine (image + short video); Voice (5 named voices, orb reacts); Projects; Memory + "Saved to memory" confirmations; suggested follow-up ("Ask a follow-up"); Grok Bot proactive teammates that offer work and ask "Yes, do that / Not now"; Grok Build; connectors/MCP; Canvas docs. ([x.ai/grok](https://x.ai/grok), [grok.com/product/grok](https://grok.com/product/grok), [Softwired feature explainer](https://softwired.com.au/post/grok-features-explained)) | iOS character companions [I] (reported as iOS-only, later status unclear); Tasks/toggles "Think/DeepSearch" naming has shifted to models + multi-agent [I] |
| **Dot** (New Computer) | Personal AI companion that builds a long-term picture of you; onboarding asks "getting to know you" questions (work, TV show, typical Sunday); "chronicles" = zoomed-out recap of your conversations (subscription); accepts text, voice memos, photos, PDFs, web search; winding down Sept 2025. ([new.computer/dot](https://new.computer/dot), [TechCrunch launch](https://techcrunch.com/2024/06/21/dots-ai-really-really-wants-to-get-to-know-you/), [TechCrunch shutdown](https://techcrunch.com/2025/09/05/personalized-ai-companion-app-dot-is-shutting-down/)) | Single-thread iMessage feel [I]; proactive memory-based nudges and "remember" confirmations [I] (not confirmed on the public pages read) |
| **Muse** (Meta, launched 8 Sep 2026) | Personal AI agent; chat feels like messaging (not turn-by-turn); **side chats** aware of main chat; reminders by chat with confirm + Upcoming list; artifacts (PDF, sheets, docs, images, podcasts) saved to **Library**; voice mode with background listening; customize name/personality/preferences by telling it; proactive suggestions from memory; goals → plans; approval before acting; runs in secure VM; available in app/WhatsApp. ([Meta launch](https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/), [Getting started](https://www.meta.com/help/superintelligence/1331373868832401/), [ai.meta.com/muse](https://ai.meta.com/muse/)) | — |

UIZZE catalogue API returned zero results for the iOS-filter queries tried (and title search only matched app
names), so no screenshot references are included; canonical product pages above are used instead. No direct
device testing of competitors was done — competitor behaviour is from public docs + press.

Common thread: all three win on **fewer surfaces, more follow-through** — one conversation, confirmations before
acting/remembering, natural side threads, proactive briefings, and suggestions that are one tap away.

---

## 3. Key server API readiness

From `ui/docs/API-MAP.md` and `/tmp/moltis-up/crates`:

- **Available today (no server patch):** `chat.send/abort/cancel_queued/clear/compact/context`, `sessions.*`
  (fork, branches, share.create/list/revoke, patch, search, generate_title), `cron.add/list/update/run/runs`
  (`kind: cron|every|at`; `systemEvent|agentTurn`), `heartbeat.*`, `agents.*` (personas, presets, teams via soul),
  `memory.*` + `memory_save`/`memory_search`/`memory_get` tools, `skills.*`, `providers.*`/`models.*`,
  `tts.convert`/`stt.transcribe`, `feedback.submit`, `/api/files` tree + content (memory files), `/api/push/*`,
  `exec.approval.*`.
- **v2 source only (`/tmp/moltis-up`, not confirmed in deployed `20261023.01`):** `generate_image` tool
  (`crates/tools/src/image_generation.rs`, OpenAI Codex OAuth image provider), `chat.prompt_memory.refresh`,
  `sessions.organize`, `projects.changed` event.
- **No API found:** cross-chat task model, memory provenance/source links, per-agent voice routing, place/people
  graph, public PDF export, iOS/Android home-screen widgets, video generation, payment/browser-buy checkout.

---

## 4. Gap analysis

### A. Simplify what we have

| # | Feature | Why simpler/intuitive | Who | Server | Effort | Risk |
|---|---|---|---|---|---|---|
| A1 | Trim sidebar to **Chat, Crew, Routines, Projects**; move Skills into Crew (tab) or Settings; Memory accessible from sidebar chip + `/memory` | 6 top-level entries still compete; chat must dominate | Grok (Chats + Projects), Muse (Chat + Library + Assistant) | none | S | Low — deep links unchanged |
| A2 | Settings progressive disclosure: 5 groups (Assistant, Personalization, Connected apps, Security, Advanced); fold Config, Instrumentation, SSH, Remote, Plugins, Browser under "Advanced" | 20+ tiles reads like an admin console; defaults first | Grok (customize), Muse | `config.*` unchanged | M | Low; keep `/settings/*` routes |
| A3 | **One-tap onboarding** replacing the tour: pick model OR skip, 3 "get to know you" questions → seed `MEMORY.md`, pick a morning briefing → create cron routine | Dot onboarding makes memory personal from minute one; Muse "no learning curve" | Dot, Muse | memory files + `cron.add` existing | M | Low; user can dismiss, writes need consent copy |
| A4 | Smarter defaults: collapse model/tone/mode into one composer chip; auto-title on first reply (`sessions.generate_title`); default "auto-remember" off with visible toggle | Fewer knobs per chat; matches Dot single-thread calm | Dot, Grok | existing | S | Low |
| A5 | Composer/header quieting (DESIGN-AUDIT items 1, 3): one mobile header, flat composer, ≤3 primary controls | Reduces chrome; text-first | All | none | M | Low UI churn |

### B. Quick interactive wins

| # | Feature | Why interactive | Who | Server | Effort | Risk |
|---|---|---|---|---|---|---|
| B1 | **Suggested follow-up chips** after each reply (3 max, from GenUI `actions`/`choices` when present, else client heuristic from reply + recent files) | Grok's "Ask a follow-up", zero typing | Grok, Muse | existing; optional prompt hint server-side | S | Chips must be deterministic, dismissible per turn |
| B2 | **Global ⌘K command palette** (new chat, switch crew member, switch model, open chat, run routine, memory, share, theme, settings) | One key for every action; current ⌘K only searches chats | Grok/Muse search-like nav | existing actions; keep slash commands | M | Focus trap, mobile entry point needed |
| B3 | **Launchpad "Today" strip**: next routine run, latest briefing/run result, last active project, 2 recent memory edits, "continue where you left off" | Makes home alive instead of empty; surfaces proactive work | Dot daily feel, Muse Upcoming | `cron.list` + `cron.runs` + `sessions.list` + `/api/files` | M | Empty state must stay calm; no extra polling (reuse events/refresh) |
| B4 | **Inline "Remember this" confirmation**: selection menu Save to memory posts a confirm card (GenConfirm), pending fact shown, undo within N s, list updated in Memory | Trust + visibility in what assistant keeps | Dot "remember" confirm, Grok "Saved to memory" | existing `quote` flow + `memory_save`; editable via `/api/files` | S | Only explicit actions, never silent extraction |
| B5 | Message actions: **pin/star**, **reaction** (👍/👎/❤️/🔁) optionally offering "remember this" from a reaction, **copy as card** (image/markdown), **export PDF** (print CSS of Markdown) | Reuses existing selection menu; richer than thumbs | Grok, Dot | reactions need no server (local cache) or `feedback.submit`; PDF client-side | S/M | Local-only data must survive offline cache keys |
| B6 | **Undo send** (4s hold before `chat.send`, cancel queued) + "Edit & resend" using existing edit/rewind | Safety net for mistakes; Grok-level polish | Grok, Muse | `chat.cancel_queued`, `chat.abort` existing | S | Don't delay voice/steered messages; show countdown |
| B7 | **Regenerate / variants**: keep existing "Try again" but fork branch and show 2–3 drafts picker (uses `sessions.fork` + `branches`) | Lets user compare without losing the old answer | Grok (retry) | existing | M | Token cost; cap at one parallel branch |
| B8 | **Share target / URL intake**: PWA `share_target` in manifest (GET/POST URL+text) → opens new chat with URL prefilled; "Send to Moltis" on mobile share sheet | Muse/WhatsApp-style low-friction entry | Muse | manifest-only + composer prefill; server `/share/{id}` proxy exists | S | iOS PWA share target support is partial; fallback paste |
| B9 | **Quick reminders by chat**: "remind me at 5pm to…" → parsed confirm card → `cron.add kind:'at'` one-shot, visible in routines/Upcoming | Muse reminders, zero form | Muse, Dot | `cron.add` supports `at` (`api/routines.ts`) | S | Timezone clarity; confirm before create |
| B10 | Voice notes polish: record → transcript preview → send (already transcribes); add push-to-talk in composer and background "talk mode" hint | Natural mobile input; Muse/Grok voice | Grok, Muse | `stt`/`tts` existing | S | Mic permission, battery/privacy |

### C. Proactive / companion

| # | Feature | Why | Who | Server | Effort | Risk |
|---|---|---|---|---|---|---|
| C1 | **Daily briefing as a first-class card**: default "Morning briefing" routine template + Launchpad card + push notification linking to the briefing session | Turns routines into a habit; Dot/Muse proactive feel | Dot, Muse, Grok Bots | cron + heartbeat + push existing; prompt template only | S/M | Notification fatigue — one/day default, user-editable |
| C2 | **Memory timeline & editor**: group memory files by day, show "what I learned", edit/delete facts, link back to source chat | Makes memory inspectable and correctable; Dot's "dots" | Dot, Muse | `/api/files` existing; provenance needs server patch (L) | M | Large files truncate; keep edits optimistic |
| C3 | **Tone / persona controls per crew member**: 3 presets (Concise, Warm, Direct) compiled into persona soul; optional per-agent voice | Matches "customize name/personality" without prompt engineering | Muse, Grok companions | `agents.update`/presets existing; per-agent voice needs patch | S (tone) / M (voice) | Don't bloat persona editor; preview one line |
| C4 | **Needs-you inbox / nudges**: sidebar badge + card for pending approvals, failed routines, heartbeat "nothing needs you" state, snooze/dismiss | Proactive agent must have one inbox, not scattered toasts | Grok Bots, Muse | approvals + `heartbeat.runs` + cron runs existing; nudges require prompt/server patch | M | Dedupe with push; snooze persisted locally |
| C5 | **People / places memory graph** (Dot-style): entities surfaced from memory notes with links | Long-term relationship feel | Dot | needs extraction + structured store (server patch, L) | L | Privacy; keep local-file derived |
| C6 | Goal / project plan view: project + checklist + weekly review routine | Muse goals → plans | Muse | projects + GenUI checklist + cron existing | M | Avoid task-manager creep |

### D. Bigger bets

| # | Feature | Why | Who | Server | Effort | Risk |
|---|---|---|---|---|---|---|
| D1 | **Image generation panel**: "Imagine" composer mode → calls `generate_image` tool (v2 `OpenAiCodexImageProvider`), renders image inline via existing media frame, saves to Canvas/visuals | High-visibility interactive feature | Grok Imagine | **v2 source only in `/tmp/moltis-up`**; deployed server lacks tool it seems; external API cost | L | Provider/cost; no local model; wait for v2 or patch; RAM fine |
| D2 | **Deep research mode**: plan card → multi-step web_search/web_fetch with live progress + sources + exportable report | Multi-step agent work made legible | Grok multi-agent / Muse tasks | web_search + tools + GenUI + WS events existing; may need a server "plan/run" prompt preset | L | Token/time cost, no streaming-partial widgets (emit steps per tool event) |
| D3 | **Tasks board** (cross-chat): collect checklists from GenUI + routines into a board | Continuity across chats | Muse, Grok Build | No server task model; needs patch or local cache | M/L | Local-only breaks multi-device; don't duplicate projects |
| D4 | **Multi-agent group chat**: multiple crew personas answer in one thread with roles | Interactive, shows crew value | Grok multi-agent | Existing teams are leader-delegation only; needs routing patch | L | Cost, latency, confusion; don't fake it client-side |
| D5 | **Share page polish**: reader view for `sessions.share` links, OG metadata, PDF/Markdown download | Already half-built (`sessions.share.*`, `exportMarkdown`) | Grok share | existing | S/M | Public page sanitization (DOMPurify already used for markdown) |
| D6 | **PWA shortcuts + share target + "ask Moltis" quick action** (web share target, app shortcuts in manifest); no Promise of iOS home-screen widgets | Installable companion feel | Muse | manifest + SW existing; widgets platform-limited | S (shortcuts/share) / L/blocked (iOS widgets) | Web PWA cannot ship WidgetKit widgets; Android widgets need native shell |
| D7 | **Connectors quick-add wizards** (CalDAV/Google/email already in server; surface "connect calendar" chip on Launchpad) | Removes setup friction for proactive features | Muse connectors | connectors + channels existing | M | OAuth flows; keep in settings, surface one chip |

---

## 5. Recommended Next 10

1. **B3/C1 Launchpad "Today" card + morning briefing template** — the home screen becomes a living dashboard (next routine, last briefing, continue chat) using only existing cron/files/sessions APIs; biggest perceived "companion" change for smallest risk.
2. **B2 Global ⌘K command palette** — one entry point to every existing action; cuts navigation cost more than removing tiles ever will.
3. **B1 Suggested follow-up chips** — turns every reply into a conversation; leverage GenUI `actions`/`choices` immediately, add a prompt hint later.
4. **B4 + C2 Remember confirmation + memory timeline editing** — makes memory trustworthy and visible; builds on existing Save-to-memory and `/api/files`, then add provenance later.
5. **B9 Quick reminders by chat** — one sentence creates a one-shot cron with a confirm card; uses existing `cron.add kind:'at'`.
6. **A3 One-tap onboarding with Dot-style questions** — replaces the tour; seeds memory and an optional morning briefing, getting users to value in one screen.
7. **A1 + A2 Navigation and settings diet** — fewer top-level entries and progressive disclosure in settings; sets the calm frame for everything else.
8. **B6 + B7 Undo send and regenerate variants** — low-risk interaction safety, fork/branches APIs already exist; stops accidental sends and lets users compare answers.
9. **B5 + B8 Share polish + PWA share target** — copy-as-card/PDF, share links reader polish, and "send URL to Moltis" from the OS share sheet; mostly client/manifest.
10. **C4 + C3 Needs-you inbox + tone presets** — surface approvals/failed routines in one calm place, and give crew members a one-line tone preset; no server patch for tone, inbox uses existing approval + heartbeat runs.

**Rationale:** items 1–9 require no new server APIs (only existing RPC/REST and WS events), respect low RAM and
single-owner auth, and each makes the app feel more like Dot/Muse (one calm thread + proactive cards) and Grok
(one-tap follow-ups, palette, voices) rather than adding surface area. Big bets (D1–D4) are deferred until v2
image tool is in the deployed image or a server patch is budgeted.

### Ordered build plan (worker touch points)

1. **Launchpad Today**: `ui/app/pages/index.vue`, new `ui/app/components/side/overview/OverviewToday.vue` (or `home/`), reuse `useRoutines`, `useSessions`, `useMemory`/`/api/files`; routine template in `ui/app/pages/routines/index.vue`.
2. **⌘K palette**: `ui/app/composables/useShortcuts.ts`, new `ui/app/components/shell/ShellCommandPalette.vue`, `ui/app/components/shell/ShellTopBar.vue`/`ShellSidebar.vue`; reuse `ChatSessionList` search.
3. **Follow-up chips**: `ui/app/components/chat/ChatMessage.vue`, `ChatGenUi.vue`/`utils/genui.ts` (read `actions`/`choices`), optional `ui/app/stores/chat.ts` hint.
4. **Memory confirm + timeline**: `ChatMessage.vue` (quote `memory` flow → GenConfirm), `ui/app/pages/memory/index.vue`, `ui/app/components/memory/MemoryFiles.vue`.
5. **Reminders by chat**: new `ui/app/utils/reminderParse.ts` + `ui/app/api/routines.ts` helper, GenConfirm in `ChatMessage`/`ChatGenUi`, `ChatRoutineStrip.vue`.
6. **Onboarding**: `ui/app/pages/welcome.vue` + `ui/app/pages/setup.vue` reuse; memory writes via `/api/files`, routine via `useRoutines.create`.
7. **Nav/settings diet**: `ui/app/nav.ts`, `ShellSidebar.vue`, `ui/app/pages/settings.vue`, `pages/skills` route stays.
8. **Undo send + variants**: `ui/app/components/chat/ChatComposer.vue`, `ui/app/stores/chat.ts`, `ChatMessage.vue` "Try again" → fork/branches UI in `ChatSessionRail.vue`/`SideChatInfo.vue`.
9. **Share polish + share target**: `ui/app/pages/c/[key].vue`, shared `/share` reader component, `nuxt.config.ts` PWA manifest `share_target`, print CSS for Markdown (`assets/css/main.css`).
10. **Inbox + tone**: `ui/app/components/shell/ShellSidebar.vue` badge, new `ui/app/components/inbox/NeedsInbox.vue`, `ui/app/api/agents.ts`/`pages/agents/index.vue` tone presets.

---

## 6. Do not build

| Item | Why not |
|---|---|
| Multi-user / teams / org RBAC / shared workspaces | Moltis auth is single-owner; would need server identity model, not just UI. |
| Local always-on voice companion / background listening | Battery, mic privacy, and low RAM; keep push-to-talk + Talking mode. |
| Real-time collaboration / co-editing chats | No multiplayer server; conflicts with single-owner model. |
| Video generation (Imagine-like) | No server tool, heavy compute, external cost; image-gen is already a stretch. |
| Autonomous purchases / checkout / agent payment wallet | Financial risk and legal exposure; no provider integration; requires explicit approval architecture. |
| GraphQL or SSE-dependent features | Constraint: WebSocket RPC + REST only; app works offline via IDB and events. |
| Streaming partial GenUI widgets | Explicit constraint; parse/render only complete blocks (existing `splitGenUi`). |
| iOS home-screen widgets / Live Activities via PWA | Platform limit (no WidgetKit for web apps); do not ship a fake widget. |
| People/places knowledge graph (first pass) | Requires entity extraction + structured store; memory files + search cover 80% with less privacy surface. |
| Chat DB rewrite for full-text/reactions/tasks | Overkill vs local cache + existing `/api/files`; revisit only if multi-device sync becomes a requirement. |
| More top-level pages | Every addition pushes the UI away from Dot/Muse calm; extend ⌘K and Launchpad cards instead. |

---

## 7. Simplification manifesto (5 rules)

1. **One home, one thread:** `/` is the conversation and a small Today card; everything else is one tap or ⌘K away.
2. **Show the next step, not the machinery:** collapse thinking/tools into one quiet line; surface one Focus and at most three next actions.
3. **Defaults first, knobs later:** model, tone and memory sit behind one composer chip; advanced settings live under "Advanced".
4. **Ask before remembering, confirm before acting:** every memory write and routine/reminder shows a one-line confirm with undo or dismiss.
5. **Calm surfaces:** one accent for action/selection, no left-border accent stripes, no streaming partial widgets, motion only for meaningful transitions.

---

## 8. Confidence & open checks

- Verified against repo docs/source at `HEAD` of `ui/` plus `/tmp/moltis-up` (v2 main). Deployed server is
  `20261023.01` (`V2-READINESS.md`), so v2-only APIs (`generate_image`, `sessions.organize`,
  `projects.changed`) are flagged.
- Competitor details verified from public canonical URLs listed in §2; not from live device tests.
- UIZZE screenshot API returned empty for queries attempted; no screenshot claims made.
- No requests were made to `moltis.lotor.in` or Coolify; no app code or deployment was touched.
