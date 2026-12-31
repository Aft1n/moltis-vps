# Moltis v2 research & overlap with our custom Nuxt UI

Research date: **2026-12-16**. Read-only against the repo; no requests to `moltis.lotor.in` or Coolify.
Sources: `gh`/GitHub API for `moltis-org/moltis`, a fresh clone of `main` (HEAD `e99643d88d8e3ca1845df4c555e2ae12bc9fd430`, 2026-12-14),
GHCR manifest/config for `ghcr.io/moltis-org/moltis:latest`, our `docker-compose.yml`, `README.md`, `ui/docs/*`, and `ui/app/**`.
Facts marked **[verified]** were read from those sources; **[inference]** is reasoning over them.

---

## 1. TL;DR — version facts

| Thing | Value | Evidence |
|---|---|---|
| Image we deploy | `ghcr.io/moltis-org/moltis:latest`, `pull_policy: always` | `docker-compose.yml` |
| What `:latest` actually is today | **`20261023.01`** — OCI labels `org.opencontainers.image.version=20261023.01`, revision `177f8f13f4e69cf2042eee1b2c5b115671861840`, created `2026-10-23T17:59:02Z`; index digest `sha256:17cdb294521954ca0c4af37531018f79058138bdfc7b1bd5382a7a3027b3b4fd` | GHCR manifest/config fetch **[verified]** |
| Latest GitHub release | **`20261023.01`**, published `2026-10-23T19:29:03Z` — https://github.com/moltis-org/moltis/releases/tag/20261023.01 | `gh release list` **[verified]** |
| Prereleases / betas published | **None** as of 2026-12-16 | releases API **[verified]** |
| Latest GHCR version tag | `20261023.01` (no `20261211.01`, no `v2*`) | GHCR tags API **[verified]** |
| Git tag `20261211.01` | Exists in git at `dae3f4d` (2026-12-11) and has a CHANGELOG section, but **no GitHub release (404)** and **no GHCR image**; `website/releases.json` still says `stable: 20261023.01` | `git show`, releases API, `website/releases.json` **[verified]** |
| `main` today | `e99643d` (2026-12-14), 47 commits ahead of `20261023.01`; includes the merged v2 work | clone **[verified]** |
| Is there an explicit "v2" release/tag? | **No.** No v2 tag, no v2 release, no milestone (milestones API empty). "v2" is the roadmap + merged implementation on `main` + 26 `v2/*` branches + open follow-up PRs | GitHub API **[verified]** |
| Roadmap doc | `docs/src/moltis-v2-roadmap.md` is already on `main`; PR #1366 ("Document the Moltis v2 roadmap") is still open | clone + PR API **[verified]** |
| Beta pipeline | PR #1390 (merged 2026-12-13) adds signed desktop + CLI prereleases from `main` (tags like `20261213.0-beta.100`); `docs/src/installation.md#beta-builds` documents it, but no prerelease has appeared yet | PR #1390, releases API **[verified]** |

**Bottom line:** we run the latest stable release. The v2 work is real but **unreleased** — it landed on `main` via PR #1387 (2026-12-12) and follow-ups #1389–#1394 (2026-12-13/14), with the roadmap PR #1366 still open and no v2 version, tag, release, or GHCR image. Our compose `:latest` will not pick up v2 until the upstream release pipeline publishes a new stable (or we pin a beta tag, which does not exist yet).

### v2 evidence map
- Roadmap: https://github.com/moltis-org/moltis/blob/main/docs/src/moltis-v2-roadmap.md (PR https://github.com/moltis-org/moltis/pull/1366, open).
- Integration PR: https://github.com/moltis-org/moltis/pull/1387 — "feat: integrate Moltis v2 desktop, guests, relay, mobile sessions and deployment", merged 2026-12-12, +34,092 / −2,122 across 786 files.
- Branches (`git ls-remote`): `v2/alpha-base`, `v2/alpha-candidate`, `v2/alpha-guarded`, `v2/alpha-watch`, `v2/integration`, `v2/desktop-dmg`, `v2/desktop-local-setup`, `v2/desktop-guest-lifecycle`, `v2/desktop-guest-turn`, `v2/guest-*`, `v2/virtual-mac`, `v2/linux-guests`, `v2/relay-pairing`, `v2/ios-sessions`, `v2/android-sessions`, `v2/cloud-*`, `v2/channel-onboarding` (26 total).
- Follow-up merged PRs: #1389 (native onboarding, rich replies, shared chat organization), #1390 (beta releases), #1391 (iPhone Sheprd Relay pairing), #1392 (New chat button), #1393 (reply actions), #1394 (Settings redesign).
- Open v2-related PRs: #1366 (roadmap doc), #1375/#1385 (DigitalOcean cost review), #1377–#1384 (guest leases, Watch lifecycle, one guest turn, virtual Mac provisioning), #1367/#1374/#1380 (SSH/private gateway/relay verification), #1368/#1370 (iOS/Android sessions). Other open PRs of interest: #1311 (MiniMax TTS), #1358 (Context web search), #1386 (Perplexity header), #1388 (Teams OAuth/JWT), #531 (browser CDP viewing UI), #466 (prompt profiles), #1199 (Coder sandbox), #1082 (tmux control).
- No GitHub Discussions about v2 (latest relevant is #1142 "development slowdown & future?" 2026-10-26).

---

## 2. What v2 actually contains

The v2 goal in the roadmap is **"a standalone, full-featured Moonframe desktop app"** — one macOS DMG that runs a bundled local daemon, gives sessions a virtual Mac, pairs phones through Sheprd relays, and manages remote VMs. The server-side changes that reach our Docker deployment are mostly auth/security hardening, project/pin organization, rich-reply prompt support, guest RPCs, and relay/device grants. **There is no web-UI rewrite.**

### 2.1 Desktop app (the main v2 deliverable)
- **PR #1344** https://github.com/moltis-org/moltis/pull/1344 — rebuilds `apps/desktop` on [Moonframe](https://moonframe.dev) (Rust + GPU UI + hot-reloadable Luau mods), two build modes from one codebase: All-in-One (`local-daemon`: bundles and manages a local `moltis` service via launchd/systemd; quitting the app leaves the daemon running) and Remote Assistant (`--no-default-features --features remote`: connects only to remote servers). Includes Demo Mode. This is in the `20261211.01` changelog entry.
- **PR #1389** https://github.com/moltis-org/moltis/pull/1389 — native illustrated onboarding, rich replies + interactive Luau cards, shared chat organization (pins/projects), DMG rename to `Moltis.app`, refreshed crab icon. Files: `apps/desktop/app/mods/onboarding/main.luau`, `apps/desktop/app/components/reply-widget.luau`, `apps/desktop/chat/src/rich_reply.rs`, `crates/agents/src/prompt/rich_replies.md`.
- **PR #1392** https://github.com/moltis-org/moltis/pull/1392 — `+` New chat beside Recents.
- **PR #1393** https://github.com/moltis-org/moltis/pull/1393 — Retry / Voice / Fork / thumbs toolbar on completed replies; history indexes preserved for fork/retry; voice playback via system player (`afplay`/`ffplay`).
- **PR #1394** https://github.com/moltis-org/moltis/pull/1394 — Settings redesign: hidden titlebar, `<`/`>` history, pinned deep search (`⌘F`) across 16 pages, `All | Active` filter, live status indicators, OS-adaptive skins (macOS System Settings/Sheprd, Windows 11 Fluent, GNOME Libadwaita), five shared components (`settings-hero/group/item/callout/empty`).
- **PR #1390** https://github.com/moltis-org/moltis/pull/1390 — signed desktop/CLI beta releases after main CI.
- **PR #1375 / #1385** — DigitalOcean cost review + guard (read-only; cannot order a Droplet).
- Docs: `docs/src/desktop-app.md` (35 KB) — two modes, build/package, SSH/TLS TOFU, private gateway, DigitalOcean review, Watch/virtual Mac, channels onboarding, windows, rich replies, full parity list, shortcuts, architecture.
- Paths: `apps/desktop/` (separate Cargo workspace, Rust 1.100.1), `apps/desktop/app/{main.luau,style.luau,mods/*,components/*,providers/*}`, `apps/desktop/src/provider/*`, `apps/desktop/chat/src/rich_reply.rs`, `apps/desktop/cloud/`.

### 2.2 Virtual Mac / session guests
- PRs #1369, #1372, #1376–#1384 (all open) and merged pieces via #1387: host memory/disk/Mac-slot admission, supervisor helper, session-bound leases, Watch panel (install/start/stop/observe/take-control/return-control), one authorized guest turn (`guest.send`), macOS Accessibility/Screen Recording permission checks.
- Paths: `apps/virtual-mac/`, `apps/virtual-mac-agent/`, `apps/guest-capacity/`, `crates/protocol/src/guest.rs`, `crates/gateway/src/methods/services/guest.rs` + `guest/preflight.rs` + `guest/tool.rs`.
- RPC: `guest.status`, `guest.install`, `guest.boot`, `guest.shutdown`, `guest.poweroff`, `guest.observe` (admin + session-bound, `expectedSession`) and `guest.send` (one turn, admin + selected session). Existing `sessions.organize` also added here.
- Limits: at most 2 running macOS guests per Apple-silicon host; Linux guests planned (`v2/linux-guests` branch, roadmap). Requires an IPSW at `<data_dir>/virtual-mac/restore.ipsw`, ~32 GiB guest disk. **Not usable on our Linux VPS** (no Virtualization.framework / signed helper). **[verified from docs/code]**

### 2.3 Sheprd Relay, iOS, Android, SSH/private gateways
- **PR #1391** https://github.com/moltis-org/moltis/pull/1391 — pair one iPhone over Sheprd Relay via QR + matching six digits; local admin approves/revokes; separate signed relay helper; paired phone limited to eligible private chats + uploads (no settings, tools, or approvals).
- **PR #1370** https://github.com/moltis-org/moltis/pull/1370 — native Android client (saved HTTPS servers, streamed chat, attachments, Stop, scoped approvals, opt-in notifications while connected, Keystore).
- **PR #1368** — iOS sessions/approvals across host switches and reconnects; **#1367/#1380** persistent gateway over SSH / private gateway verification; **#1374** relay pairing/reconnect smoke tests.
- Paths: `apps/ios/`, `apps/android/`, `apps/macos/`, `crates/httpd/src/server/sheprd.rs` (+ `sheprd_wire.rs`), `crates/gateway/src/pairing/relay.rs`, `crates/httpd/src/ws/grants.rs`, web `crates/web/ui/src/components/SheprdRelay.tsx`, onboarding `RemoteAccessStep.tsx`.
- Auth: relay device grants bind host fingerprint + peer keys to a node token and operator key; node uses `auth.deviceToken` on `/ws`; operator bearer on `/ws/chat`; revoke via `device.token.revoke`; active sockets close with code `4003`. HTTP: `GET/POST /api/sheprd-relay/status` (actions `pair|approve|cancel|revoke|retry`, local admin only). Docs: `docs/src/remote-access.md#sheprd-relay`, `docs/src/mobile-pwa.md#native-ios-app`, `docs/src/authentication.md#relay-device-grants`.
- Requires the external Sheprd relay helper + hosted relay; unavailable on our stock image unless packaged with `DESKTOP_RELAY_BIN`.

### 2.4 Projects, pins, shared chat organization
- **PR #1389** + commit `17cae2f` — projects can be **chat groups with a name only** (directory optional). `projects.upsert` requires non-empty `label`, generates an id when blank, normalizes empty/absent directory to null; context files load only when a directory exists; deleting a project keeps chats and pins.
- New `sessions.organize` RPC: `{key, pinned?, projectId?}` → `{key, pinned, projectId, version}` (write scope); requires at least one of `pinned`/`projectId`; explicit `projectId: null` clears membership. `sessions.patch` also accepts `pinned`/`projectId`.
- `SessionEntry` gains `pinned` and `projectId` (protocol + SQLite migration `crates/sessions/migrations/20261213000000_session_pins.sql`); ordering is pinned first, then `main`, then recency. `sessions.search` hits add `key`, `preview`, `pinned`, `projectId`. New WS event `projects.changed`.
- Web UI: `SessionList.tsx` renders Pinned/Recent; `ProjectsPage.tsx` adds "Create project" by name, directory nullable ("Chats only"); `app.tsx` reacts to `projects.changed` and updates active project on session events.
- Paths: `crates/gateway/src/methods/services/sessions.rs`, `crates/gateway/src/project.rs`, `crates/sessions/src/metadata.rs`, `crates/protocol/src/client_api.rs`, `crates/protocol/src/types.rs`.

### 2.5 Rich replies / interactive reply cards
- `chat.send` accepts new optional `richReplies: true` (protocol `ChatSendParams.rich_replies`); only when set (and never for channels) the daemon injects `crates/agents/src/prompt/rich_replies.md` formatting instructions. This is a client-capability flag, additive.
- Reply markdown extensions: `::button[Label](https://…)`, `::next …`, `:::progress`, `:::modal` with `choices: A | B`, `:::runbook`, `:::diff`, `:::spotlight`, `:::slam`, `:::gentle`, `:::loud`, `:::ink`, and sandboxed `sheprd-luau` cards (2 MiB memory budget, ≤400 UI elements, no host/network/filesystem access; results offered as drafts).
- Desktop renders them in `apps/desktop/chat/src/rich_reply.rs` and `apps/desktop/app/components/reply-widget.luau` / `chat-markdown.luau`; copy still copies original Markdown.
- Related: reply toolbar (Copy, Retry menu Try again/Add details/More concise, Voice it, Fork, feedback thumbs) — PR #1393.

### 2.6 Auth, security, sandbox (Dec 6–8 fixes, shipped in the `20261211.01` changelog entry)
- **#1343** API-key scopes enforced across auth, REST, GraphQL, terminal; new keys use salted HMAC-SHA256 verifiers; hooks and MCP mutations now require `operator.admin` (write scope no longer enough); read methods need `operator.read`.
- **#1339** remote setup requires an active setup code after auth reset/restart; startup mints a 30-minute setup code and prints it; `auth_disabled=true` now allows only direct loopback, remote gets `SetupRequired`.
- **#1342** SSRF guards, restricted-host sandbox, SVG media, proxy XFF parsing; new `server.trusted_proxies` / `MOLTIS_TRUSTED_PROXIES` (trusted reverse-proxy IPs/CIDRs; when unset only loopback peers are trusted).
- **#1341/#1355** host exec hardening (process/MCP/hooks/local-LLM templates/webhooks/container-less exec); **#1335** exec approval safe-bin + shell-chaining bypass fixes; new `tools.exec.strict_allowlist` (default false), `fs_deny_paths`, `on_opaque`, `fs_allow_paths` (Landlock); generic webhooks `allow_unauthenticated` defaults false.
- **#1334** TLS ALPN restricted to HTTP/1.1 so WebSocket upgrades work; **#1337** MCP modern protocol negotiation/recovery; **#1338/#1346** wasmtime/zip/rustls upgrades; **#1354** packaging fixes; **#1353** CodeQL.
- Browser SSRF: default navigation allows only public http/https hosts (blocks private, loopback, link-local, cloud-metadata, IPv6-transition, `file://`, `chrome://`); `tools.browser.allowed_domains` overrides (explicit entries opt in internal hosts; wildcards supported). New `crates/browser/src/ssrf_proxy.rs`, `request_guard.rs`, browserless v2 support.

### 2.7 Channels
- **#1361** word mention mode: `mention_mode = "word"`, `mention_word`, `mention_match = "start"|"contains"` across all 8 channels (Telegram, WhatsApp, Discord, Slack, Matrix, Teams, Signal, Nostr).
- **#1359** Discord `stream_mode` (send only final reply); **#1330** Discord inbound document attachments.
- **#1340** chat access policy enforced on channel-bound turns; Matrix 1:1 DM classification preserved.
- Web UI `ChannelBoundBanner.tsx` shows when a session is channel-bound.
- **#1388** (open) single-tenant Teams OAuth/JWT fix.

### 2.8 Providers, models, tools, voice, cron
- **#1336** GPT-6.2 prompt caching + native OpenAI GPT-6; **#1351** DeepSeek Flash reasoning / paired-node exec / desktop model picker; **#1349** `spawn_agent` provider failover + ignore empty `active_tools`; **#1347** PDF text in sandbox; **#1350** runtime datetime injection, `web_fetch` User-Agent, quoted skill YAML, lifecycle hook dispatch.
- Config: per-agent-preset `fallback_models` (overrides global `[failover]` for that preset); `AgentToolControls.session_key` for prompt-cache routing. Note: **global `[failover]` (`enabled`, `exact_model`, `fallback_models`) already existed in `20261023.01`** (`crates/config/src/schema/system.rs`), as did `chat.inject` steering.
- Image limits on `chat.send`: max 8 MiB per image URL, 16 MiB / 16 images per prompt (`crates/agents/src/multimodal.rs`).
- Web search: still Brave default + Perplexity/Firecrawl (both already in v1); Context provider PR #1358 open; Perplexity integration header PR #1386 open. No searxng/tavily.
- Voice: ElevenLabs expiring default voice IDs replaced (#1348); Google TTS/STT key moved from query to `x-goog-api-key` header; false Coqui TTS/spurious voice triggers fixed (#1360); web conversation mode suspended during reply audio (#1365). **No new TTS provider merged** — MiniMax TTS PR #1311 is still open; Deepgram remains STT-only. `crates/config/src/schema/voice.rs` TTS enum is still `elevenlabs | openai | google | piper | coqui`.
- Cron/heartbeat: **#1352** enforce heartbeat `active_hours` (overnight windows, DST handling) and wire `tool_controls`; validation in config schema.
- Skills: ClawHub zip install hardening/refactor (`crates/skills/src/clawhub_zip.rs`); bundled skill updates (expiring ElevenLabs voice IDs).

### 2.9 Web UI changes (no redesign)
`crates/web/ui` is still Preact 10 + `@preact/signals` + Tailwind v4 + Vite + i18next + marked + shiki + uplot + xterm (no framework change). Diff v1→main is ~24 files, +1019/−196:
- New `SheprdRelay.tsx` component (relay status/pair/revoke in Remote Access).
- New `ChannelBoundBanner.tsx` in chat.
- `SessionList.tsx`: Pinned/Recent sections.
- `ProjectsPage.tsx`: create project by name; nullable directory ("Chats only").
- `app.tsx`: `projects.changed` listener, active project sync, Docker update command banner (`update_command`).
- `ChatPage.tsx` accessibility labels + banner mount; `sessions.ts` cleanup.
No new pages, no visual redesign of the web client.

---

## 3. v2 design

### 3.1 New client: Moonframe desktop app
- **Stack:** Rust host + Moonframe (GPU-accelerated UI) + **Luau mods** (hot reload). Styling is Luau style tables (`apps/desktop/app/style.luau`), not CSS. Protocol: WebSocket RPC v4 + authenticated REST `/api/*`, via `moltis-client`/`moltis-protocol`. Separate Cargo workspace (`apps/desktop/Cargo.toml`).
- **Two modes:** All-in-One (`Moltis.app` / AppImage, bundles daemon, launchd/systemd user service) and Remote Assistant (no daemon; HTTPS TOFU pin, LAN mDNS `_moltis._tcp`, SSH tunnel). Demo Mode (`MOLTIS_DESKTOP_DEMO=1`) backs all pages in memory.
- **Window model:** hidden-titlebar main window; titlebar has sidebar toggle, Moltis menu (server switch), Command Palette (`⌘K`), theme toggle. Settings is a separate window (`⌘,`) with hidden titlebar + `<`/`>` history + bottom connection/reload footer. Terminal opens in its own window (`⌘6`). Tray/dock status item and Dock badge for approvals.
- **Navigation model:**
  - Left sidebar (collapsible): crab mascot + **Moltis** server switcher; **New chat** (⌘N); **Agents**; **Channels**; **Automations** (Crons & Heartbeat); **More**; then **Pinned**, **Projects** (with `+` and "Browse projects"), **Recents** (with `+`), optional **Activity** (running chats, approvals, pending channel requests); search (`⌘F`) with unread/running filter; bottom user block + server status ("This Mac") + Settings gear.
  - Menu bar (`apps/desktop/app/main.luau`): Session (Command Palette, New Chat, Refresh, Focus Search, Settings), Workspace (Chat ⌘1, Agents ⌘2, Projects ⌘3, Skills ⌘4, MCP ⌘5, Terminal ⌘6, Channels ⌘7, Crons ⌘8, AI Providers ⌘9, Connectors, Webhooks, Hooks, Monitoring & Metrics, Logs, Network Audit, Nodes & Sandboxes), Server (Servers & Connection ⇧⌘S, Reconnect, Sign Out), View (Toggle Dark Mode ⇧⌘L, Toggle Sidebar ⌘B), Window.
  - Command Palette (`apps/desktop/app/mods/palette/main.luau`): 18 pages + actions + recent sessions, grouped (Workspace / Integrations / System).
  - 18 workspaces/mods: chat, agents, projects, skills, mcp, terminal, channels, crons, providers, connectors, webhooks, hooks, monitoring, logs, audit, nodes, settings, servers, plus onboarding/palette/sidebar/status/titlebar/tray.
  - Settings window: left pane with search + `All | Active` counts + status indicators; 16 management pages (General, Servers & Connection, AI Providers, Agents, Projects, Skills, MCP Servers, Channels, Connectors, Crons & Heartbeat, Webhooks, Hooks, Monitoring, Logs, Network Audit, Nodes & Sandboxes). General has nested tabs: Profile, Environment, Memory, Security & Keys, Remote Access, Voice & Imports, System & GraphQL, moltis.toml.
- **Chat screen:** header with chat title dropdown, sparkle (appearance?), share, `…` menu (rename, fork, compact, inspect prompt, clear, delete); user messages right-aligned lavender pill; assistant messages left with blue sparkle avatar, markdown, action toolbar (Copy, Retry menu, Voice it, Fork, thumbs up/down), stats line (`1.8s · 8.4k tokens · 12 tok/s · model (provider)`); composer rounded card with "Message <Agent>" placeholder, chips below for agent, model, permission ("Asks first"), context meter `24.8k / 200.0k`, blue circular send arrow; Watch panel for virtual Mac; Session Inspector slide-in for raw prompt/full context; cross-page approval banner at top (`Approval needed <command>` with "Review in Chat" / "Deny").
- **Onboarding:** separate compact welcome window; numbered/illustrated steps (Security, Import, AI provider, Voice, Skills, Remote access, Channel, Identity, Summary) with warm peach artwork (`apps/desktop/app/mods/onboarding/art/{llm,security,import,voice,skills,remote,channel,identity,summary,mascot-v2}.png`), review rows, and a "Start chatting" finish.
- **Visual language:** dense native desktop, 13px base, 8px radius, light/dark following system by default (`style.luau`): main accent blue `#2563eb` / dark `#60a5fa`; backgrounds `#ffffff` / `#18181b`; sidebar `#f6f6f9` / `#212124`; lavender selection `#e7e5fa` / `#333242` with purple accent `#5542ae` / `#c0baff`; composer white / `#28282c`; onboarding warm off-white `#faf9f7` with orange accent `#a54611` / `#ff9d59`; Settings OS-adaptive skins (macOS warm neutral `#eeece9` sidebar + squircle icon tiles; Windows 11 Fluent blue accent + 3px left bar; GNOME Adwaita symbolic rows). App icon: navy rounded square with orange crab mascot; DMG installer: warm sunrise/waves with orange arrow to Applications.
- **Screenshots (fetched and inspected):**
  - Installer DMG: https://raw.githubusercontent.com/moltis-org/moltis/6ca5f9eefe42cc7113ea6a7ed15a9d6814aeb27a/installer-moltis.png (PR #1389) — "Install Moltis / Drag Moltis to Applications", crab icon, orange arrow, warm wave background.
  - Composer light: https://raw.githubusercontent.com/moltis-org/moltis/8df809b26d04f0d479ae22385950a2f3a6f2b50c/composer-light.png ; dark: `.../composer-dark.png` (PR #1389) — rounded white composer, "Message Code Reviewer", chips (agent, model, "Asks first"), `24.8k / 200.0k`, blue send button.
  - Reply toolbar: https://raw.githubusercontent.com/moltis-org/moltis/116fca1f01bf41702a30bb53883132c339179eaf/reply-toolbar.png (PR #1393) — chat view with lavender user bubble, "Moltis" sparkle avatar, copy/retry/mic/fork/thumbs row, stats line, composer.
  - Sidebar expanded/collapsed: https://raw.githubusercontent.com/moltis-org/moltis/1695a91820df22f3d46b300d822a9f156a0c6eed/expanded.png (PR #1392) — crab logo, New chat, Agents, Channels, Automations, More, Projects, Recents with `+`, user "Alex / This Mac".
  - Settings macOS light: https://gist.githubusercontent.com/penso/8f467ab6f6eed848e3f925a2819c057a/raw/6018f25cb42c1efc71f5709c3feac43095fade32/settings-macos-light-general.png (PR #1394) — sidebar with squircle icons, All/Active, approval banner, General tabs, grouped cards, Theme + Window Style switcher.
  - Virtual Mac Watch: https://raw.githubusercontent.com/moltis-org/moltis/b8bfc7f9835854221a071de5b520a8f41e585434/guest-watch.png and `guest-downloads.png` / `guest-preview.png` (PR #1389) — Safari download prompt under human takeover, Preview opening the PDF.
- **Docs:** `docs/src/desktop-app.md`; roadmap `docs/src/moltis-v2-roadmap.md`.

### 3.2 Web client (native Moltis UI)
No redesign. Still Preact + signals + Tailwind v4, same layout; only the additions listed in §2.9. Our Nuxt UI is not competing with a new official web UI in v2 — the new official client is the Moonframe desktop app.

---

## 4. Breaking API changes and migration risks for our Nuxt UI

Ranked by impact on our code (verified against `ui/app` and the `main` diff).

1. **Projects: directory nullable, label required, chats-only projects.**
   - `projects.upsert` now rejects empty `label`; generates `id` if empty; `directory` is optional and normalized to null. `projects.list` returns `directory: null` for chat-only projects; context loading skips missing directory.
   - Our `ui/app/api/projects.ts` types `directory: string` and `ProjectInput` requires `directory: string`; `ui/pages/projects/index.vue` clash check calls `p.directory.replace(...)` and `p.directory.startsWith(...)` without null guards in places → **runtime TypeError on null** once server returns null. Our page already has a "notes" workspace that sends `directory: ''`; v2 stores it as null and returns null.
   - Action: type `directory: string | null`, guard comparisons (`(p.directory ?? '')`), allow name-only create, and show "Chats only" (the v2 web UI already does this). No RPC rename.
2. **Sessions: `pinned` + ordering + `sessions.organize` + `projects.changed`.**
   - `SessionEntry` gains `pinned` (optional in protocol type) and `projectId`; `sessions.list` now sorts pinned first, then `main`, then recency. `sessions.search` hits add `key`, `preview`, `pinned`, `projectId`.
   - Our `ui/app/api/sessions.ts` re-sorts `main` first (`if (a.kind === 'main') return -1`) and has no pinned rendering, so v2's server order is overridden and pins are invisible.
   - New RPC `sessions.organize {key, pinned?, projectId?}` → `{key, pinned, projectId, version}`; `sessions.patch` still accepts `pinned`/`projectId`, so existing move code keeps working, but use `organize` for pin/move (atomic, does not bump `updatedAt`). New event `projects.changed` should trigger project/session refresh in our stores.
3. **Auth hardening.**
   - API keys: scopes enforced on REST/GraphQL/terminal; hooks and MCP mutations now require `operator.admin` (write scope is rejected); read methods require `operator.read`. New keys use salted HMAC-SHA256. Our UI authenticates with the password cookie session (admin), so normal use is unaffected; any user-issued API key or automation with `operator.write` will lose hooks/MCP mutation access.
   - `auth_disabled=true` now only allows direct loopback; remote connections get `SetupRequired`. Remote setup requires an active setup code (30-minute TTL, printed at startup after auth reset/restart). Our `ui/pages/setup.vue` already handles `setup_code_required` and sends `setup_code`, so the UI is ready; but a remote reset now needs the code from container logs.
   - **Trusted proxy is a new required setting for our compose topology:** our `ui` Caddy container proxies to `moltis` over the Docker network while `MOLTIS_BEHIND_PROXY=true`. In v2, unless `MOLTIS_TRUSTED_PROXIES` / `server.trusted_proxies` includes the Caddy/network CIDR, only loopback peers are trusted: clients share the Caddy IP (one rate-limit bucket), `allowed_cidrs` for webhooks fails, and auth/local classification sees the proxy as remote. This is a compose/config migration item, not a UI code change.
   - WebSocket protocol stays v4; `MAX_PAYLOAD_BYTES` stays 512 KB. Connect handshake adds `auth.deviceToken` for relay nodes; close code `4003` = device revoked (our UI should treat as unauthorized/logout if it ever sees it).
4. **Browser SSRF restrictions.**
   - v2 blocks private, loopback, link-local, cloud-metadata and IPv6-transition hosts and non-http(s) schemes by default; `tools.browser.allowed_domains` opts in. Our bot-wall handoff / Canvas browser (`browser.request`) to public sites is fine; any local/intranet URL will now fail unless `allowed_domains` is configured. `browser.request` action/param shape is unchanged.
   - `persist_profile`/`profile_dir` config and the two separate browser managers are unchanged; container-only `quarantine_profile_lock` does not replace our host-mode wrapper.
5. **Exec approval semantics (config risk, mostly unchanged).**
   - `approval_mode = "off"` with an empty allowlist still allows commands except dangerous patterns (our compose setting). New `strict_allowlist` defaults to false; if enabled, off + empty allowlist denies all host commands. Safe-bin/shell-chaining detection is stricter (#1335) and dangerous-pattern matching now includes newlines. New optional `fs_deny_paths` / `on_opaque` / `fs_allow_paths`.
6. **Chat send additions / limits.**
   - Optional `richReplies: true` on `chat.send`; server injects rich-reply formatting instructions only for that turn. Our UI's own `ui` fenced-block GenUI is unaffected, but if we ever want the official rich format we can send the flag (and render `::button`, `::next`, `:::progress`, `:::modal`, `:::runbook`, `:::diff`, `sheprd-luau`).
   - Image budget: >8 MiB image URL, >16 MiB total, or >16 images per prompt is rejected before storage (`crates/agents/src/multimodal.rs`). Our composer compresses images to fit the 512 KB WS frame, so single-image sends are safe; bulk 17+ image sends would fail.
   - Streaming event set is unchanged (`chat` states same); `session` is now in `KNOWN_EVENTS`; `projects.changed` is new. `chat.inject`/steering unchanged (already in v1).
7. **Guest RPCs / relay endpoints are additive and unavailable without host pieces.**
   - `guest.*` needs an Apple-silicon macOS helper + IPSW; our Linux container gets errors. `/api/sheprd-relay/status` returns 404 without the relay helper (our Caddy already proxies `/api/*`, so no config change; the web UI degrades to "unavailable"). No effect on existing RPCs.
8. **No changes to:** `sessions.share.*` (only path-traversal hardening on `/share/{id}` static files), push API, voice provider IDs/config shape, `sessions.fork`/`reset`/`delete`, models/providers RPCs, memory/skills/channels RPC shapes (channels add optional `mention_mode`/`mention_word` fields), GraphQL schema for our RPC use (scopes tightened). No multi-user model was added (still single operator with scoped API keys).

---

## 5. Overlap matrix vs our custom UI

Legend: **None** = Moltis has no equivalent; **Partial** = overlaps in function, our UX/data model adds material value; **Full** = Moltis offers the same feature natively; **Superseded** = v2 native is better and ours should go.

| Our feature | Moltis v1 native UI | Moltis v2 (native/new) | Overlap | Recommendation | Notes / risk |
|---|---|---|---|---|---|
| Chat streaming (markdown, thinking, tool cards, queue, abort, compact, context meter, slash commands, feedback, retry/continue) | Full (`crates/web/ui`, Preact) | Full + rich replies + reply toolbar (Retry/Voice/Fork/thumbs) in desktop; same web UI | Full | **Adapt to v2 API** | Keep our UX; add `richReplies` option + new `projects.changed` event; image budget 8 MiB/16 images; no protocol change (v4, 512 KB frame). |
| Launchpad / Default chat card / pinned Assistant card | Partial (main session pinned first; onboarding) | Partial (New chat + sidebar Pinned; shared pins; no Launchpad concept) | Partial | **Keep** | Our Launchpad/default-card surface is custom; v2 pins are per-chat and cross-client. |
| Crew: agents/presets/teams/modes/avatars | Full for agents/presets/modes/workspace files; no avatars/teams UI | Full in desktop Agents page (persona CRUD, SOUL/AGENTS/TOOLS editor, presets/modes, external ACP agents) | Partial | **Keep (adapt)** | Our avatars/teams/RoleTemplates are unique; v2 adds per-preset `fallback_models`; keep RPCs (`agents.*`, `modes.*`). |
| Projects: notes/scratch/folder + emoji + worktrees | Full directory projects, auto-detect, context files, worktrees | **Changed:** name-only projects (directory optional), `projects.upsert` label required/id auto-gen, `projects.changed` event, delete keeps chats/pins | Full | **Adapt to v2 API** | Fix `directory: string \| null` and clash checks; our notes workspace aligns with v2 "Chats only"; keep emoji as local label. |
| Routines: cron + heartbeat | Full (cron CRUD, runs, heartbeat) | + active_hours enforcement (overnight/DST), `tool_controls` wired (#1352) | Full | **Keep (adapt)** | No API break; expose active_hours/tool_controls if we don't already. |
| Memory | Full (MEMORY.md, search, config) | Same; desktop has Memory tab in Settings | Full | **Keep** | No v2 change. |
| Skills (bundled, ClawHub, repos, scanner) | Full (ClawHub, toggles, scanner) | Same + ClawHub zip hardening; desktop Skills page | Full | **Keep** | No API break. |
| Channels (connect/edit/senders/status) | Full (8 channels + forms + senders/OTP) | + word mention mode (#1361), Discord stream_mode (#1359), inbound docs (#1330), chat access policy (#1340), ChannelBoundBanner, desktop onboarding | Full | **Adapt to v2 API** | Expose new optional mention fields; our connect/edit sheets can stay; no channel RPC rename. |
| Models + provider routing waterfall (UI localStorage chain + failover) | **Already has server `[failover]` config** (`enabled`, `exact_model`, `fallback_models`) and `[providers.*]`; no routing UI | + per-agent `fallback_models`, `spawn_agent` failover (#1349), session_key prompt-cache routing; desktop model picker parity (#1351) | Partial | **Adapt/drop UI chain** | Our README claim "no provider routing/fallback config" is outdated even for v1. Prefer server `[failover]` via `config.set` + per-agent fallback; keep UI chain only as a friendly editor over it. |
| Settings → Voice: TTS/STT routing, personas, device/local fallback | Full (providers, personas, test TTS, voice config) | ElevenLabs ID migration (#1348), Google header auth, Coqui/voice-trigger fixes (#1360/#1365), desktop Voice it; **no new TTS provider** (MiniMax PR #1311 open, Deepgram still STT-only) | Full | **Keep (adapt)** | Our client-side voice chain + local/device fallback + routing card remain value-add; Deepgram adapter still required. |
| Talking mode (`/voice` hands-free VAD + captions + failover) | Partial (mic input, auto-read, voice mode) | Desktop reply voice playback + Voice it; no hands-free talking screen | Partial | **Keep** | Unique UX; reuse `sessions.voice.generate`, STT upload routes unchanged. |
| Browser settings + Canvas browser handoff / bot-wall | Partial (browser tool + gateway browser portal; no handoff block) | + SSRF guard/allowed_domains, browserless v2, CDP viewing PR #531 still open | Partial | **Keep (adapt)** | Keep handoff + shared profile; add `allowed_domains` if private URLs are needed; `browser.request` unchanged. |
| Push notifications (PWA web push, presence, recovery, approval alerts) | Full web push (VAPID, subscribe, presence, test) | + native iOS/Android local notifications + relay pairing; **no approval push**; IPv6 resolver bug unfixed | Full | **Keep** | Our approval alerts + recovery logic remain needed; keep `extra_hosts` IPv6 pin workaround. |
| Plugins & add-ons hub | None (features split across pages) | None (desktop has separate MCP/Connectors/Skills pages) | None | **Keep** | Pure aggregation page over skills/MCP/connectors/channels; no server coupling. |
| Canvas side panel with tabs (Overview/Crew/Artifacts/Questions/Plans) | None (only chat header + debug/context modals) | None (desktop has Session Inspector + Watch panel, not our tabs) | None | **Keep** | Our biggest differentiator; adapt to `sessions.organize`/pins if tabs show plans/projects. |
| Sidechats + opt-in cross-device sync | Partial (`_ephemeral` on `chat.send`, no sidechat list/sync) | Same — no server sidechat sync added | Partial | **Keep** | Our `SIDECHAT_PREFIX`/`BTW_SYNC_KEY` workaround still required. |
| Elaborate modal (selection → disposable deep-dive) | None | None (desktop has rich-reply cards, not selection deep-dive) | None | **Keep** | Uses `_ephemeral` + recap; no v2 change. |
| Rewind (fork + replace original) | Partial (`sessions.fork` only; no truncate) | Same — no rewind/truncate RPC added | Partial | **Keep** | `sessions.fork` + `sessions.patch` identity copy + delete still needed; `sessions.organize` doesn't replace it. |
| Split chat / unite chats transcripts | None | None | None | **Keep** | Client-side composition; no server dependency. |
| Bulk selection in session list (multi-archive/delete/move) | None (per-session actions only) | None (desktop adds right-click pin/rename/move/archive, still one at a time) | None | **Keep (adapt)** | Use `sessions.organize` for moves; pin support would be a nice addition. |
| Offline-first IndexedDB cache + outbox | Partial (PWA offline page/cache; no send outbox) | Same — no outbox in v2 | Partial | **Keep** | No server change; keep 512 KB frame/upload limits. |
| PWA shell / service worker / install / badge | Full (native PWA, SW, install, badge, shortcuts) | Same (+ native iOS/Android apps) | Full | **Keep** | Our SW/install UX is custom; keep aligned with `/api/push/*`. |
| Generative UI blocks (stat/chart/table/checklist/timeline/cards/progress/kv/callout/gallery/links/html + gen forms) | Partial (rich replies skill/markdown, no built-in GenUI renderer) | **New rich replies**: `::button`, `::next`, `:::progress/modal/runbook/diff/spotlight/slam/gentle/loud/ink`, sandboxed `sheprd-luau` cards; `chat.send.richReplies` | Partial | **Keep + optionally interop** | Our GenUI is broader/HTML-capable and works with our rich-replies skill; optionally send `richReplies:true` and render official directives, or keep fenced `ui` blocks. |
| Media pruning sidecar (`media-prune` for `voice-msg-*`) | None (no server retention) | None — no media retention in v2 | None | **Keep** | Server still writes `voice-msg-*` with no cleanup; sidecar still needed. |
| Share links + share snapshot cleanup | Full share create/list/revoke; no cleanup | Same + path-traversal hardening only; no cleanup job | Full | **Keep** | Our cleanup workaround (if used) still needed; `/share/{id}` proxy rule unchanged. |
| Session search/archive/rename/fork/export | Full | + pinned/project fields in search hits, Pinned/Recent sections | Full | **Adapt to v2 API** | Read new hit fields; sort pinned; don't force main first. |
| Approvals (cards + alerts + resolve) | Full (`exec.approval.*`, approval cards) | + desktop approval banner/Dock badge + iOS/Android scoped approvals; no web push for approvals | Full | **Keep** | Our `useApprovalAlerts` still needed for PWA push/alerting. |
| Bots row / per-bot history filter | None (native has sessions only) | None | None | **Keep** | Custom multi-bot surface; no v2 impact. |
| Advanced pages (logs, usage, hooks, nodes, terminal, sandbox, webhooks, network) | Full (native pages) | Desktop adds Monitoring/Logs/Network Audit/Nodes & Sandboxes/Terminal; web unchanged; MCP/hooks mutations now admin-only | Full | **Keep (adapt)** | If any UI action runs under a write-scoped API key, hooks/MCP mutations now need admin; cookie session is admin. |
| Settings hub (config.toml, vault, SSH, remote, import, data, files, security, instrumentation, appearance, profile, notifications, browser, plugins) | Full (native settings sections) | Desktop Settings redesigned (16 pages, deep search, OS skins); web same; new `trusted_proxies`, webhook `allow_unauthenticated`, exec options | Full | **Keep** | Our friendly hub is still better for non-technical users; add new config fields to browser/security pages. |
| Onboarding / welcome / setup / login | Full (web onboarding wizard) | **New native desktop onboarding** (illustrated steps), Sheprd Relay step in web onboarding; remote setup code required | Full | **Keep (adapt)** | Our `setup.vue` already supports setup code; add trusted-proxy/remote note; no need to chase desktop onboarding. |
| Theme / design system (dark default, UiOrb, Bricolage, glass, motion) | Native light/dark, different visual language | Desktop: native OS-adaptive skins (macOS/Windows/GNOME), system theme; web unchanged | None/Partial | **Keep** | Visual identity is entirely ours; no overlap in components or tokens. |
| Server/connection management (reconnect banner, offline state) | Partial (login + reconnect) | **Desktop Servers manager**: This computer, HTTPS TOFU pin, SSH tunnel, private gateway, LAN mDNS, DigitalOcean cost review, relay | Partial | **Keep** | Our web client connects to the same origin; no need to adopt desktop server manager. |
| Virtual Mac / guests / relay / mobile apps | None | **New** (desktop + iOS/Android + guest RPCs + relay) | None (server additive) | **Ignore for our UI** | Guest/relay need macOS helper/IPSW/Sheprd relay; `guest.*` admin methods not usable on our Linux container. |
| Multi-user | None (single operator) | None — still single operator; scoped API keys only | None | **Keep** | Do not plan around multi-user; v2 did not add accounts. |

---

## 6. Our workarounds: unnecessary in v2?

| Workaround | Unnecessary in v2? | Evidence / what changed | Action |
|---|---|---|---|
| Shared browser pool patch (`moltis-chromium` wrapper + shared `PROFILE_DIR`, `MAX_INSTANCES=2`, `PERSIST_PROFILE=true`) | **No** | Two separate browser managers/pools and host-mode launch unchanged; `quarantine_profile_lock` only handles sandbox containers (`crates/browser/src/container.rs`). New SSRF guard adds `allowed_domains`. | Keep wrapper + shared profile. Add `allowed_domains` only if agents must browse private hosts. |
| Server-side provider fallback (our UI localStorage chain) | **Already available in v1; v2 adds per-agent** | `[failover]` config (`enabled`, `exact_model`, `fallback_models`) exists in `20261023.01` (`crates/config/src/schema/system.rs`); v2 adds per-preset `fallback_models` and `spawn_agent` failover (#1349). | Replace UI chain failover with server `[failover]`/preset config (keep UI as editor); no wait for v2. |
| Multi-user support | **No** | No user accounts/roles added; still one operator + API key scopes (`docs/src/authentication.md`). | Keep single-user model. |
| Session truncate / rewind / merge APIs | **No** | No new truncate/merge RPC; only `sessions.organize` (pin/project). `sessions.fork` unchanged. | Keep fork+replace rewind and client-side split/unite. |
| Share snapshot cleanup | **No** | `crates/web/src/share.rs` only adds UUID/traversal containment; no cleanup/prune job in v2. | Keep cleanup workaround. |
| Approval push | **No** | Push service still triggered for chat replies (`crates/gateway/src/chat.rs` `send_push_notification`); no approval trigger added. | Keep UI approval alerts. |
| Push IPv6 resolver bug (`extra_hosts` IPv4 pins) | **No** | `crates/gateway/src/push_client.rs` is byte-identical to v1: still folds all resolved addresses into one `ResolveMap` (last-wins IPv6). | Keep `extra_hosts` pins. |
| TTS providers like Deepgram | **No** | TTS enum still `elevenlabs/openai/google/piper/coqui`; Deepgram only under STT; MiniMax PR #1311 open. | Keep `tts-deepgram` adapter (and Edge shim). |
| Sidechat sync (server-backed) | **No** | No server sidechat list/sync; only `_ephemeral` on `chat.send` (already in v1). | Keep `SIDECHAT_PREFIX` sync workaround. |
| Media pruning sidecar | **No** | No media retention/cleanup in `crates/gateway/src/session/maintenance.rs` or elsewhere; `voice-msg-*` still written by `crates/gateway/src/session/voice.rs`. | Keep `media-prune` service. |
| Exec approval off (no prompts) | **Still valid, but hardened** | `approval_mode=off` + empty allowlist still allows commands except dangerous patterns; new `strict_allowlist` defaults false; dangerous-pattern/safe-bin checks stricter (#1335). | Keep compose config; don't set `strict_allowlist=true`. |
| Remote setup without code | **Changed (tightened)** | v2 requires a setup code for remote setup after auth reset/restart; `auth_disabled` remote now `SetupRequired`. Our UI already sends `setup_code` when `setup_code_required`. | No UI change; note ops: read setup code from container logs if resetting auth. |
| Caddy proxy without trusted proxies | **New migration needed** | v2 trusts forwarding headers only from loopback unless `server.trusted_proxies` / `MOLTIS_TRUSTED_PROXIES` set; our Caddy is a non-loopback Docker peer. | Add `MOLTIS_TRUSTED_PROXIES=<compose network CIDR>` (or `server.trusted_proxies` in config) when upgrading. |
| Client-side steer (abort+resend) | **Could use `chat.inject` (existed in v1)** | `chat.inject` + steering inbox existed in `20261023.01`; v2 only refactored the steering task (`run_with_tools/steering.rs`). | Optionally adapt `steer()` to `chat.inject`; not a v2-only win. |
| Browser handoff to public sites | **Still works; private hosts now blocked** | SSRF default blocks private/loopback/metadata; `allowed_domains` opts in. | Keep handoff; configure `allowed_domains` if needed. |

---

## 7. Practical upgrade checklist for our repo (when a v2 image exists)

1. Pin the image to the released version instead of `:latest` once a stable v2 build appears (currently `latest` = `20261023.01`).
2. Add `MOLTIS_TRUSTED_PROXIES` for the Caddy/Docker network (required behind non-loopback proxy).
3. `ui/app/api/projects.ts` + `pages/projects/index.vue`: nullable `directory`, label-only project creation, null-safe clash/display checks.
4. `ui/app/api/sessions.ts` + `ChatSessionList.vue`: read `pinned`, stop overriding server order with main-first, add Pinned section, subscribe `projects.changed`, use `sessions.organize` for pin/move.
5. Keep all workarounds in §6 except provider failover (switch to server `[failover]`/preset `fallback_models`).
6. Do not wait for: multi-user, rewind/truncate/merge, share cleanup, approval push, IPv6 push fix, Deepgram TTS, sidechat sync, media retention, shared browser pool, or a redesigned native web UI — none are in v2.
7. Optional: adopt `richReplies: true` / official rich-reply directives alongside our GenUI; adopt `chat.inject` for steering; expose `mention_mode`/`mention_word` on channel edit forms and heartbeat `active_hours`/`tool_controls`.

---

## 8. Confidence & gaps

- **Verified:** version/image/release facts, git tag `20261211.01` without release/image, branch list, PR/commit bodies and file lists, main-vs-v1 diffs for protocol, gateway methods, config schema, voice schema, push client, browser pool/SSRF, share, sessions/projects, web UI, desktop docs/style/screenshots, roadmap doc, our repo's files/types.
- **Inference:** exact runtime behavior of v2 on our Linux Docker deployment (not deployed; read-only research), whether `sessions.patch` with `projectId` remains accepted long-term (it is accepted in main today alongside `sessions.organize`), and whether `20261211.01` was intentionally withheld from release (tag exists; release/GHCR absent; `website/releases.json` still points at `20261023.01`).
- **Not checked:** live server behavior (no requests to `moltis.lotor.in`/Coolify), full test suites, macOS/iOS/Android builds, hosted Sheprd relay, or whether a beta prerelease was published after the GitHub API snapshot on 2026-12-16.
