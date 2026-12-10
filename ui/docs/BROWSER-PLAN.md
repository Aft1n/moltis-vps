# Browser automation plan (Coolify stack)

Status: **PHASE 1 — plan only, nothing applied.** Phase 2 (compose edit) happens after "deploy is green".

Source of truth: `moltis-org/moltis` @ `31930aa183e14f82326461b4d7d8b384a2c72f4` (2026-12-07), checked out at `/tmp/moltis-src`.
Citations below are `path:line` relative to that checkout unless they name this repo.

## Decision

Use the **Chromium already baked into the Moltis runtime image**, in host (non-sandbox) browser mode.

Do **not** add a `browserless/chrome` sidecar. Moltis cannot be pointed at an existing remote CDP endpoint — its browserless URL is synthesized from a container *Moltis itself starts* via the Docker CLI. Without `docker.sock` that container can never exist, whether local or on another compose service.

Two env lines on `services.moltis`:

```yaml
      # Browser: Chromium ships in the Moltis image. Sandbox mode must be off because
      # browser sandbox mode follows session sandbox mode (default "all" -> browserless container).
      MOLTIS_TOOLS__EXEC__SANDBOX__MODE: 'off'
      MOLTIS_TOOLS__BROWSER__CHROME_PATH: '/usr/bin/chromium'
```

Effects: browser actions run `execution_mode=host` with `/usr/bin/chromium`, screenshots are real pixels via CDP; the boot-time `docker pull docker.io/browserless/chrome` disappears.

No new compose service. No `docker.sock`. No image change.

## Why the sidecar / remote-CDP approach is impossible

1. **No remote CDP URL setting.** The whole browser config struct is `enabled, chrome_path, obscura_path, obscura_stealth, lightpanda_path, headless, viewport_*, device_scale_factor, max_instances, memory_limit_percent, idle_timeout_secs, navigation_timeout_ms, user_agent, chrome_args, sandbox_image, allowed_domains, low_memory_threshold_mb, persist_profile, profile_dir, container_host, browserless_api_version`
   — `crates/config/src/schema/tools.rs:429-501`. There is no `cdp_url`, `browser_url`, `remote_url`, or equivalent anywhere in `crates/browser/src` or config.
2. **`container_host` is a hostname only.** The WebSocket URL is built as `ws://{container_host}:{host_port}` where `host_port` is a port *Moltis itself reserved* and mapped when it runs `docker run` (`crates/browser/src/browserless.rs:113-119`, `crates/browser/src/container.rs:555-560`, `crates/browser/src/container.rs:776-782`). It is not a way to reach `ws://browser:3000`.
3. **Docs confirm the sibling-container model requires the Docker socket.** "When Moltis itself runs inside a Docker container, the browser container is launched as a sibling via the host's Docker socket" (`docs/src/browser-automation.md:446-452`); only `container_host` is configurable (:457-467).
4. **Sandbox mode follows the session, not the browser config.** `BrowserTool` injects `sandbox` from `SandboxRouter::is_sandboxed` (`crates/tools/src/browser.rs:253-256`); `BrowserManager` defaults `request.sandbox.unwrap_or(false)` (`crates/browser/src/manager.rs:97-98`); `BrowserPool` then picks `launch_sandboxed_browser` vs `launch_host_browser` (`crates/browser/src/pool.rs:434-438`). The agent cannot override it (the tool overwrites the request's `sandbox` field).
5. **Docker CLI present, daemon absent still resolves to a "real" sandbox.** With no socket, auto-detection falls back to `restricted-host` for exec (`crates/tools/src/sandbox/router.rs:601-655`), but `restricted-host` reports `is_real() = true` (`crates/tools/src/sandbox/platform.rs:255-265`). So browser still asks for sandbox mode and dies at `docker`.
   The browser crate's own availability check is CLI-only (`is_docker_available()` = `docker --version`, `crates/browser/src/container.rs:1173-1175`), which is why the pull is attempted even though the daemon is unreachable.
6. **The sidecar alternatives are not pixel-capable.** Obscura and Lightpanda are DOM-only, "not pixel screenshots" (`docs/src/browser-automation.md:174-188`), and are launched as *local child processes* (`command.arg("serve")`, connecting to `ws://127.0.0.1:<port>`) — `crates/browser/src/pool.rs:881-1000`, `crates/browser/src/pool.rs:1089-1094`. Not a remote endpoint either.
7. **Chromium is already in the image.** Runtime stage: `apt-get install ... chromium` (`Dockerfile:70-78`); the published `ghcr.io/moltis-org/moltis` image is built from that Dockerfile (`.github/workflows/release.yml:1540-1610`). Host mode launches the detected binary and adds `--no-sandbox` etc. (`crates/browser/src/pool.rs:685-780`, `:758-766`, `crates/browser/src/detect.rs:279-345`).

## Why `mode = off` is the right switch

- Startup pre-pull is gated on `!profile.is_headless() && browser.enabled && sandbox mode != off && backend_name() != "none"` (`crates/gateway/src/server/prepare_core.rs:1163-1171`). `mode = "off"` is the only value that skips it without also disabling the browser tool.
- `SandboxRouter::is_sandboxed` returns `false` for `SandboxMode::Off` (`crates/tools/src/sandbox/router.rs:867-882`; mode parsing `"all" | "non-main" | _ => Off` in `crates/tools/src/sandbox/types.rs:338-340`; default is `"all"` in `crates/config/src/schema/tools.rs:728-729` / `:1037-1041`).
- With `sandbox=false`, `BrowserPool` uses `launch_host_browser`, which detects `chromium` on `PATH` (or `chrome_path`) and launches it headless with `--no-sandbox` (`crates/browser/src/pool.rs:629-686`, `:758-766`).
- Host mode runs in the Moltis container itself, not on the VPS host. The container is `user: '0:0'` with no host socket and only the `moltis-data` volume.

## Verified config keys / env mapping

Env overrides are generic: `MOLTIS_` + lowercased path segments joined by `__` (`crates/config/src/loader/config_io.rs:747-782`, mapping loop `:880-893`; scalar parsing `:957-983`). So:

| Env var | Config path | Evidence |
|---|---|---|
| `MOLTIS_TOOLS__EXEC__SANDBOX__MODE` | `tools.exec.sandbox.mode` | `crates/config/src/schema/tools.rs:600,728-729`; `crates/config/src/schema/tools.rs:12` (`pub exec: ExecConfig`) |
| `MOLTIS_TOOLS__BROWSER__CHROME_PATH` | `tools.browser.chrome_path` | `crates/config/src/schema/tools.rs:432-433` |
| `MOLTIS_TOOLS__BROWSER__ENABLED` | `tools.browser.enabled` | `crates/config/src/schema/tools.rs:430-431` |
| `MOLTIS_TOOLS__BROWSER__SANDBOX_IMAGE` | `tools.browser.sandbox_image` (default `docker.io/browserless/chrome`) | `crates/config/src/schema/tools.rs:467-471,511-513` |
| `MOLTIS_TOOLS__BROWSER__CONTAINER_HOST` | `tools.browser.container_host` | `crates/config/src/schema/tools.rs:490-495` |
| `MOLTIS_TOOLS__BROWSER__BROWSERLESS_API_VERSION` | `tools.browser.browserless_api_version` (`v1`/`v2`) | `crates/config/src/schema/tools.rs:496-509` |

`MOLTIS_SANDBOX__MODE` / `MOLTIS_SANDBOX__BACKEND` do **not** exist: the config root has no `sandbox` field (`crates/config/src/schema.rs:298-306`), so such variables are merged as a root key and silently dropped by serde. The correct prefix is `MOLTIS_TOOLS__EXEC__SANDBOX__…`.

## Exact Phase 2 change (not yet applied)

In `docker-compose.yml`, inside `services.moltis.environment` (currently lines 137-156), after the provider block:

```yaml
      # Browser automation: use the Chromium already installed in the Moltis image.
      # Browser sandbox mode follows the session sandbox mode, so it must be off:
      # the default "all" makes Moltis demand a browserless container, which it
      # cannot start (no docker.sock by design) and which fails at boot with
      # `docker pull docker.io/browserless/chrome`.
      MOLTIS_TOOLS__EXEC__SANDBOX__MODE: 'off'
      MOLTIS_TOOLS__BROWSER__CHROME_PATH: '/usr/bin/chromium'
```

No service, volume, port or `extra_hosts` addition. The existing commented `docker.sock` block (lines 159-164) stays commented.

## How to tell it worked (after deploy, no builds)

- Boot logs: no `pulling browser container image` / `failed to pull browser image`; instead `browser manager initialized (sandbox mode controlled per-session)` (`crates/browser/src/manager.rs:71-73`).
- Config validation logs a `security` warning `sandbox mode is disabled — commands run without isolation` (`crates/config/src/validate/semantic.rs:205-211`) — expected.
- A browser call logs `executing browser action ... execution_mode=host` (`crates/browser/src/manager.rs:100-112`) and `launched host browser executable ... path=/usr/bin/chromium` (`crates/browser/src/pool.rs:789-796`).
- `browser` with `{"action":"screenshot","url":"https://example.com"}` returns a PNG; the UI side panel has something to render.

## Security trade-off (must be acknowledged)

With `mode = off`, the `exec`/process tools run directly inside the Moltis container instead of the `restricted-host` backend (env clearing + rlimits). The Moltis container is itself the boundary: no Docker socket, non-host filesystem except the `/data` volume. If that is not acceptable, the alternative is to **keep `mode` at `all` and disable the browser tool** (below) — losing screenshots.

If you later accept a Docker socket, the intended upstream path is: remove the `MODE` override, mount `/var/run/docker.sock`, add `extra_hosts: ['host.docker.internal:host-gateway']`, set `MOLTIS_TOOLS__BROWSER__CONTAINER_HOST=host.docker.internal`, and optionally `MOLTIS_TOOLS__BROWSER__SANDBOX_IMAGE=ghcr.io/browserless/chromium:v2.56.0` + `MOLTIS_TOOLS__BROWSER__BROWSERLESS_API_VERSION=v2` (`docs/src/browser-automation.md:326-335,446-467`).

## Fallback: disable the browser tool cleanly

```yaml
      MOLTIS_TOOLS__BROWSER__ENABLED: 'false'
```

`BrowserTool::from_tools_config` returns `None`, so the tool is never registered (`crates/tools/src/browser.rs:79-84`; registration `crates/gateway/src/server/prepare_core/post_state.rs:899-906`). The startup pre-pull is also skipped because the gate requires `config.tools.browser.enabled` (`crates/gateway/src/server/prepare_core.rs:1164-1170`).

What the agent still has: `web_search` and `web_fetch` (`crates/gateway/src/server/prepare_core/post_state.rs:877-895`; tool names `crates/tools/src/web_fetch.rs:406-408`). These fetch/summarize HTML and JS-light pages (WASM `web_fetch`), with `firecrawl_scrape` as an optional fallback — but they produce **no screenshots** and cannot click/type/scroll.
