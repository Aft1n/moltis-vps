# Moltis v2 readiness

Research: `ui/docs/MOLTIS-V2-OVERLAP.md`. Current upstream stable we run: **`20261023.01`**
(`ghcr.io/moltis-org/moltis:latest`, verified 2026-12-16). v2 is merged upstream on `main` but
has no release tag or GHCR image yet. Every UI change below is backward-compatible with v1:
new RPCs are feature-detected, unknown/missing fields default safely, and new features stay off
until detected or explicitly enabled.

## Prep items and v1 degradation

| # | Prep item | Where | v2 behaviour | v1 degradation |
|---|---|---|---|---|
| 1 | Nullable project directory / name-only projects | `ui/app/api/projects.ts`, `ui/app/utils/project.ts`, `ui/app/pages/projects/index.vue`, project pickers in `ChatSessionList.vue`, `SideChatInfo.vue`, `c/[key].vue` | `directory: null` shows "Chats only"; folder clash and workspace checks are null-safe; `ProjectInput.directory` optional; create still sends `/data/projects/<slug>` for scratch and `''` for chats-only | v1 returns a string (or `''` for notes); helpers treat null/missing as chats-only; no crash |
| 2 | Session pins + organize | `ui/app/utils/sessionOrganize.ts`, `ui/app/api/sessions.ts`, `ChatSessionList.vue`, `ChatSessionRail.vue`, side info / chat page moves | Reads `pinned`/`projectId`; sort = pinned first → `main` → recency; Pinned group; row menu pin/unpin; bulk pin/unpin and move; `sessions.organize` for pin/move; cached sessions keep `pinned` | First `sessions.organize` "unknown method" caches and falls back to `sessions.patch`; pins are stored in `localStorage` key `moltis:pins` and merged over entries, so pinning works offline/v1; move uses existing `sessions.patch` |
| 3 | `projects.changed` event | `ui/app/core/rpc.ts` `SUBSCRIBED_EVENTS`; `api/projects.ts`; `api/sessions.ts` | Refreshes projects list and sessions on the event | v1 never emits it; subscription is ignored and unknown events stay harmless |
| 4 | Trusted proxies in compose | `docker-compose.yml` (`moltis` env `MOLTIS_TRUSTED_PROXIES`) | Trusts Caddy's forwarding headers on the compose network | v1 ignores the variable |
| 5 | Server failover sync | `ui/app/utils/provider-chain.ts`, `ui/app/components/models/ProviderChain.vue` | Shows `[failover]` from `config.get` (REST TOML fallback) and writes `failover.fallback_models` via `config.set` (`key`, retry with `path`) | Client-side chain remains the default failover; sync button errors with a clear toast if `config.set` is rejected; read falls back to `/api/config` TOML which exists in v1 (v1 also has `[failover]`) |
| 6 | Optional official rich replies | `ui/app/pages/settings/appearance.vue`, `ui/app/stores/chat.ts` | Sends `richReplies: true` in `chat.send` only when switched on | Off by default, so `chat.send` params are unchanged; v1 ignores the flag if enabled |
| 7 | Channel word mentions | `ui/app/api/channels.ts`, `ui/app/components/channels/ChannelEditSheet.vue` | Shows `word` mention mode + `mention_word`/`mention_match` only when the channel config already includes those fields; advanced JSON patch can pass them too | Fields hidden on v1 configs; existing mention modes unchanged |
| 8 | Heartbeat `active_hours` / `tool_controls` | `ui/app/pages/routines/index.vue`, `ui/app/api/routines.ts` | `active_hours` already shown and saved; unknown heartbeat fields (`tool_controls`, `wake_cooldown`, `agent_id`) are preserved on save | v1 ignores/keeps its existing fields; no tool_controls editor yet (follow-up) |
| 9 | Docs | `README.md`, this file | — | — |
| 10 | Tests | `ui/app/utils/sessionOrganize.test.ts`, `ui/app/utils/project.test.ts` (`npm run test:sessions`, `npm run test:projects`) | Deterministic checks | Deterministic checks |

## Known follow-ups

- Render official rich-reply markdown directives (`::button[Label](https://…)`, `:::modal`, `::next`,
  `:::progress`, `:::runbook`, `:::diff`, `sheprd-luau`) in `ChatMarkdown.vue`. The flag exists and is
  off by default; directives currently render as plain markdown text if enabled.
- Heartbeat `tool_controls` UI editor (preserved on save today, but not editable in the form).
- Per-agent preset `fallback_models` editor (v2 feature; server config can still be edited via
  Settings → Config raw TOML).
- Remaining workarounds from `MOLTIS-V2-OVERLAP.md` §6 (browser wrapper/profile, media prune,
  approval push, push IPv6 `extra_hosts`, Deepgram TTS adapter, sidechat sync, exec approval off)
  are still required on v2; none are removed here.

## Upgrade-day checklist (when a v2 stable image exists)

1. **Pin the image:** edit compose `moltis.image` to
   `ghcr.io/moltis-org/moltis:<released-tag>`; remove or keep `pull_policy` intentionally.
2. **Trusted proxies:** confirm `MOLTIS_TRUSTED_PROXIES` includes the compose network CIDR
   (defaults cover Docker private ranges); override in Coolify env if the network differs. Check
   logs for forwarding/client-IP errors after deploy.
3. **Config:** keep `MOLTIS_TOOLS__EXEC__APPROVAL_MODE=off` and empty allowlist (do not set
   `strict_allowlist=true`); review `tools.browser.allowed_domains` if agents must read private hosts.
4. **Auth:** if resetting auth remotely, read the new 30-minute setup code from container logs;
   `setup.vue` already handles `setup_code_required`.
5. **Smoke test (no fake calls; use the real UI):**
   - [ ] Login/session works; no websocket retry loop; events arrive (`session`, `projects.changed`).
   - [ ] Projects: create a "Chats only" project (v2 returns `directory: null`), edit it, move a chat
         into/out of it, verify badge says "Chats only" and folder clash check doesn't throw.
   - [ ] Sessions: pin a chat → appears under Pinned; unpin → leaves Pinned; `main` stays near top
         unless another chat is pinned; bulk pin/unpin and move work; ordering is pinned → main → recent.
   - [ ] Search hits show pinned chats; archived list still works; offline cache still shows pins.
   - [ ] Open another client / refresh: pins persist on the server (`sessions.organize`), not only locally.
   - [ ] Models → Routing: server `[failover]` value displays; "Sync to server failover" writes
         fallback models; client-side failover still works when a provider fails.
   - [ ] Settings → Appearance: Official rich replies off sends no extra param; on sends
         `richReplies: true` and the turn still completes.
   - [ ] Channels: existing channel edit still saves; word-mention fields appear only if config has
         `mention_word`/`mention_match`; test a `word` mention if available.
   - [ ] Routines: heartbeat with active hours saves and respects the window (v2 enforcement);
         untouched `tool_controls` persists across a UI save.
   - [ ] Browser tool to public site still works; private/loopback blocked by v2 SSRF unless allowlisted.
   - [ ] Push notifications still arrive (IPv6 `extra_hosts` pins still needed); approval cards resolve.
   - [ ] Offline outbox queues and flushes; Rewind/Split, selection menu, bulk actions, Launchpad main
         chat first behaviour intact.
6. **Rollback:** set `image` back to `ghcr.io/moltis-org/moltis:20261023.01` (or `:latest` if still v1)
   and redeploy; local pins remain in `moltis:pins` and are ignored once server pins exist.
