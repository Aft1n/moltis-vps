# Web search plan (Coolify stack)

Status: **PHASE 1 — research only, nothing applied.** No compose edit, no deploy.
Source of truth: `moltis-org/moltis` @ `31930aa183e14f82326461b4d7d8b384a2c72f4` (2026-07), checked out at `/tmp/moltis-src`.
Citations are `path:line` relative to that checkout unless they name this repo.
Live target: Coolify service `5kdjwqdfqwonxvyu5z7qkame`, container `moltis`.

## Decision

- Disable the captcha-prone `web_fetch` by default. The tool is then never registered.
- Enable `web_search` on Brave with `BRAVE_API_KEY`.
- Read pages with the `browser` tool (Chromium already in the image, enabled in the live config).
- Do **not** set a market or SafeSearch: Moltis has no config key for either (see gaps).

## Evidence

### Tools and registration

| What | Evidence |
|---|---|
| `web_search` tool name | `crates/tools/src/web_search.rs:771` |
| `web_search` params (`query`, `count`) | `crates/tools/src/web_search.rs:780-808` |
| Search registers only when enabled and either a key or DDG fallback exists | `crates/tools/src/web_search.rs:118-140`; `crates/gateway/src/server/prepare_core/post_state.rs:878-884` |
| `web_fetch` tool name | `crates/tools/src/web_fetch.rs:406-407` |
| `web_fetch` registers only when `tools.web.fetch.enabled` is true | `crates/tools/src/web_fetch.rs:56-60`; `post_state.rs:886-891` |
| `browser` tool name; actions `navigate/snapshot/screenshot/evaluate/...` | `crates/tools/src/browser.rs:163`, `:192-194` |

### Config keys → env names

Env overrides are generic: `MOLTIS_` + lowercased path segments joined by `__` (`crates/config/src/loader/config_io.rs:747-893`); JSON arrays are accepted (`:957-983`).

| Env var | Config path | Default | Evidence |
|---|---|---|---|
| `MOLTIS_TOOLS__WEB__FETCH__ENABLED` | `tools.web.fetch.enabled` | `true` | `crates/config/src/schema/tools.rs:271-273,349-368` |
| `MOLTIS_TOOLS__WEB__SEARCH__ENABLED` | `tools.web.search.enabled` | `true` | `tools.rs:290-313` |
| `MOLTIS_TOOLS__WEB__SEARCH__PROVIDER` | `tools.web.search.provider` | `brave` | `tools.rs:280-294` |
| `MOLTIS_TOOLS__WEB__SEARCH__MAX_RESULTS` | `tools.web.search.max_results` (1–10) | `5` | `tools.rs:302,314-326` |
| `MOLTIS_TOOLS__WEB__SEARCH__DUCKDUCKGO_FALLBACK` | `tools.web.search.duckduckgo_fallback` | `false` | `tools.rs:309` |
| `MOLTIS_TOOLS__POLICY__DENY` | `tools.policy.deny` (JSON array) | `[]` | `tools.rs:1087-1090`, `crates/chat/src/prompt.rs:593-625` |
| `BRAVE_API_KEY` (plain env, **not** `MOLTIS_`) | read directly by the tool | — | `web_search.rs:129,319` |

`BRAVE_SEARCH_API_KEY` is **not** a recognized alias; only `BRAVE_API_KEY` is (`web_search.rs:318-320`).

### Provider support

`SearchProvider` enum = `brave`, `perplexity`, `firecrawl` only (`crates/config/src/schema/tools.rs:280-284`; docs `docs/src/configuration-reference.md:519-529`). No searxng, tavily or google provider exists (grep for `searxng|tavily` returns nothing in `crates/` and `docs/src`).

No-key fallback is `duckduckgo_fallback`, which scrapes DDG HTML and is documented as CAPTCHA-prone (`docs/src/configuration.md:215-216`).

### Brave request surface

Endpoint is hard-coded to the **web** API: `https://api.search.brave.com/res/v1/web/search` (`crates/tools/src/web_search/brave.rs:3`). Request params built: `q`, `count`, `country`, `search_lang`, `ui_lang`, `freshness` (`brave.rs:62-70`, schema `brave.rs:74-109`).

- `count`: available both as config `max_results` and a per-call tool argument (clamped 1–10, `web_search.rs:817-821`).
- `country` (market): **per-call tool argument only**; no config/env default. Values are Brave country codes incl. `ALL` (`brave.rs:7-11`).
- SafeSearch: **not implemented** — Brave supports a `safesearch` parameter, but Moltis never sends it (`brave.rs:62-70`).
- If Brave rejects optional filters with 422, the tool retries without them (`web_search.rs:416-428`).

### Image results

**Not supported.** The tool only calls `/res/v1/web/search` and parses `web.results` into `{title, url, description}` (`web_search.rs:605-640`). Brave's Image Search (`/res/v1/images/search`) is a separate API that Moltis never calls. Image answers therefore have to come from the `browser` tool (navigate + `screenshot`, or `evaluate` for DOM text); the UI gallery accepts image URLs.

### Tool policy mechanism

`[tools.policy]` has `allow`, `deny`, `profile` (`crates/config/src/schema/tools.rs:1087-1090`). Deny always wins (`docs/src/tool-policy.md:13-17`; `crates/tools/src/policy.rs:55-63`). Patterns are exact, `*`, or a trailing-`*` prefix (`policy.rs:41-52`). Applied to every run through `apply_runtime_tool_filters` (`crates/chat/src/prompt.rs:593-625`), so a denied tool is removed from the schema list and cannot be called.

**Caveat — WASM sibling:** the image ships `moltis_wasm_web_fetch.wasm` (`Dockerfile:117-119`; present at `/usr/share/moltis/wasm/` in the live container) and the gateway registers it as `web_fetch_wasm` (`crates/tools/src/wasm_tool_runner.rs:520-583`) when the `wasm` feature is on. Names ending in `_wasm` are hidden from schema/tool-search listings (`crates/agents/src/tool_registry.rs:370-372,212-221`), so the model does not see it — but a model that already knows the name could call it. A deny glob `web_fetch*` covers both. Release builds load the component from the share dir (`crates/tools/src/embedded_wasm.rs:112-131`), and the file is present, so registration is expected (**INFERENCE**: no runtime init failure in logs, but the tool list was not read directly).

### Re-enabling later

There is **no per-chat** tool-policy layer for web-UI sessions:

- Layers are global, per-provider, per-agent-preset (sub-agents), per-channel chat type, per-sender, sandbox (`docs/src/tool-policy.md:20-31`).
- Web UI sessions see layers 1–3 only (`tool-policy.md:30`); `PolicyContext` has no session id (`crates/tools/src/policy.rs:13-25`, built at `crates/chat/src/prompt.rs:628-651`).

Closest levers: per-provider policy (`[providers.<name>.policy]`, `crates/config/src/schema/providers.rs:264-268`) if a different provider is used for a chat; per-channel sender layers only for channel turns. Re-enabling for the web UI is a global config/env change plus restart either way.

## Exact change (not applied)

In `docker-compose.yml`, inside `services.moltis.environment`, after the browser block (current line 191):

```diff
--- a/docker-compose.yml
+++ b/docker-compose.yml
@@ -188,6 +188,13 @@
       # a browser policy to /data/AGENTS.md so agents pass "browser": "auto".
       MOLTIS_TOOLS__EXEC__SANDBOX__MODE: 'off'
       MOLTIS_TOOLS__BROWSER__CHROME_PATH: '/usr/bin/chromium'
 
+      # Web tools: web_fetch hits CAPTCHAs and is never registered; pages are read
+      # through the browser tool. Search is Brave-only and needs a key.
+      MOLTIS_TOOLS__WEB__FETCH__ENABLED: 'false'
+      MOLTIS_TOOLS__POLICY__DENY: '["web_fetch*"]'
+      MOLTIS_TOOLS__WEB__SEARCH__PROVIDER: 'brave'
+      MOLTIS_TOOLS__WEB__SEARCH__MAX_RESULTS: '8'
+      BRAVE_API_KEY: '${BRAVE_API_KEY:?Set BRAVE_API_KEY in Coolify}'
+
       # Local speech output: the `tts` service (Kokoro) speaks the OpenAI
```

- `MAX_RESULTS` is only the default; the model can still pass `count` 1–10 per call.
- `:?` fails interpolation until the key exists. Use `${BRAVE_API_KEY:-}` if a missing key must not block deploys — search will then simply be absent (the tool does not register without a key and without DDG fallback).
- `MOLTIS_TOOLS__POLICY__DENY` is belt-and-braces for the invisible `web_fetch_wasm`; `web_fetch*` also matches the native name.

## Brave key status: NOT FOUND

| Location checked | Result |
|---|---|
| Coolify service env (`5kdjwqdfqwonxvyu5z7qkame`) | 13 keys, no `BRAVE_API_KEY` / `BRAVE_SEARCH_API_KEY` |
| Other Coolify applications (13 scanned) | none |
| Repo (`moltis-vps/`, `.env*`, compose) | no key; compose never mentions Brave |
| Host process env + macOS keychain | none |
| `/data/config/moltis.toml` | only a **commented** `# BRAVE_API_KEY` template line (line 1031) |
| `/data/config/provider_keys.json` | keys are `voice-openai`, `custom-opendesign` |
| `/data/moltis.db` → `env_variables` | 1 row only: `__MOLTIS_SANDBOX_API_KEY` (value length 46) |
| `/proc/1/environ` in the container | no Brave/Search variable |

(The two `BRAVE_API_KEY` byte matches in `moltis.db` are chat/tool text, not settings; the settings table has one row and it is not Brave.)

## Egress check (inside container, 2026-12-10)

| Test | Result |
|---|---|
| DNS from container (`socket.getaddrinfo('api.search.brave.com',443)`) | **IPv4 only**: `3.33.153.106`, `15.197.138.111`; no AAAA |
| `curl -4` with no auth header | `HTTP/2 422` — `missing x-subscription-token` → TLS/HTTP reachable |
| `curl -4 -H 'X-Subscription-Token: invalid'` | `422 SUBSCRIPTION_TOKEN_INVALID` → auth header path works |
| `curl -6` | `000` (no AAAA record; the container's only v6 addresses are link-local/ULA on `tailscale0`) |

**No `extra_hosts` change is needed.** Brave publishes no AAAA, so a resolver returns IPv4 only; the existing push-host IPv4 pins are unrelated (`docker-compose.yml:218-225`). Moltis uses `reqwest` (happy-eyeballs), unlike the isahc push client that motivated the pins.

## What the user must do

1. Create an account/API key at <https://api-dashboard.search.brave.com/register> and subscribe to the **Search** plan. Pricing per Brave docs: $5 per 1,000 requests, **$5 free credits every month** (≈1,000 free searches/month), credit card required.
2. Coolify → service `moltis` → Environment → add `BRAVE_API_KEY` (secret, runtime). Do not paste it into `moltis.toml`.
3. Apply the compose diff above (owned by another worker) and redeploy the stack.

## Verification after deploy

- `chat.context` (GraphQL) should list `web_search` and no `web_fetch`.
- A search turn logs `web_search: <query> (count=…)` (`web_search.rs:840`) and returns `provider: "brave"`.
- Without a valid key the API answers `422 SUBSCRIPTION_TOKEN_INVALID` (already observed with a bogus token), so a 200 proves the key.

## Gaps and alternatives

- **Market / SafeSearch:** no config keys; only per-call `country`, and SafeSearch cannot be set at all. Changing either means an upstream code change (or a proxy).
- **Image search:** not implemented in Moltis; use the browser tool.
- **SearXNG fallback:** no native provider. Options: (a) `duckduckgo_fallback = true` — the CAPTCHA path we are trying to avoid; (b) self-host SearXNG and reach it through `browser` (or re-enable `web_fetch` with an `ssrf_allowlist` entry for its address); (c) add a SearXNG MCP server, which gives tools without touching Moltis code. None is a config switch today.
- **UNVERIFIED:** a valid-key 200 end-to-end (no key exists); runtime registration of `web_fetch_wasm`; whether the model ever guesses that name (policy deny makes it moot).
