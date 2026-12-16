# moltis-vps

[Moltis](https://github.com/moltis-org/moltis) on Coolify with Open Design Cloud as an OpenAI-compatible provider, plus a custom Nuxt web UI (`ui/`) served by Caddy from a GitHub release asset. Reachable over Tailscale, and on a public Coolify domain when one is assigned to the `ui` service.

## Deploy

1. Coolify: **New Resource → Docker Compose**, pick this repo.
2. Environment variables:

| Var | Required | Notes |
|---|---|---|
| `TS_AUTHKEY` | yes | Pre-authorized, non-ephemeral key. One-time is fine; identity persists in `moltis-tailscale`. |
| `OPENDESIGN_API_KEY` | yes | Open Design Cloud console → API keys. |
| `TS_HOSTNAME` | no | Default `moltis`. |
| `OPENDESIGN_MODELS` | no | JSON array of model ids shown in the picker (discovery is off; see compose comment). |
| `OPENDESIGN_BASE_URL` | no | Default `https://amr-link.open-design.ai/v1`. |
| `SERVICE_PASSWORD_MOLTIS` | auto | Coolify generates it; this is the web UI login. |
| `SERVICE_FQDN_UI_8080` | auto | Coolify writes the `ui` service's domain here (port 8080). |
| `MOLTIS_TRUSTED_PROXIES` | no | Defaults to the private Docker ranges (`172.16.0.0/12,10.0.0.0/8,192.168.0.0/16`) so Caddy's forwarding headers are trusted. v1 ignores it; v2 requires the Caddy/compose subnet here or via `server.trusted_proxies` behind the `ui` proxy. |
| `BRAVE_API_KEY` | no | Brave Search API key — the only search provider Moltis has. Brave gives $5 free credits (~1,000 queries at $5/1k). **Without it `web_search` is unavailable** (the tool does not register); `web_fetch` is disabled either way. Paste it in Coolify and redeploy. |
| `MEDIA_RETENTION_HOURS` | no | Default `24`. `media-prune` deletes generated TTS audio older than this (see *Media retention*). |
| `MEDIA_PRUNE_INTERVAL_SECONDS` | no | Default `3600` (hourly). How often `media-prune` scans. |
| `TTS_BASE_URL` / `TTS_VOICE` / `TTS_MODEL` | no | Defaults `http://tts:8880/v1` / `af_heart` / `kokoro` (Kokoro). Set all three to `http://tts-edge:5050/v1` / `en-US-AriaNeural` / `tts-1` to switch to keyless Edge voices (see *Edge TTS*). |

3. Deploy. Then either open `https://<TS_HOSTNAME>.<tailnet>.ts.net` (Moltis' native UI, needs MagicDNS + HTTPS certificates in the Tailscale admin console) or assign a Coolify domain to the `ui` service (see below) and open that.
4. Phone: open the HTTPS URL, then "Add to Home Screen" (Moltis is a PWA; push needs HTTPS).

## Web UI

`ui/` is a Nuxt SPA (`ssr: false`, `nuxt generate` → `.output/public`) served by stock Caddy, which proxies `/api`, `/ws`, `/share`, `/auth`, `/.well-known` and `/health` to `moltis:13131` and falls back to `index.html` for every other path. Non-root, listens on `:8080`.

- **Assets, not inline files:** `.github/workflows/ui-assets.yml` publishes `site.tgz` (the SPA, pulled by `ui-fetch`) and `skills.tgz` (the rich-replies skill, the Chromium launcher wrapper and the assembled workspace policy `AGENTS.md`, pulled by `skills-init`) to the `ui-assets` release on every push to `main` that touches `ui/**`, or manually via *Run workflow*. Keep skill/policy text out of the compose: Coolify writes a file mount's `content` once and never refreshes it on a compose update, which is how `/data/skills/rich-replies/SKILL.md` drifted stale. `AGENTS.md` is assembled from `ui/skills/AGENTS-browser.md` + `ui/skills/AGENTS-visual.md`.
- **Both assets, one upload:** the release is public, needs no registry credentials, and only the newest push publishes — an older in-flight run is superseded, so it cannot clobber the release with stale files.
- **No registry image:** the UI is not published as a container image; `docker build ui/` still builds a local image for debugging, but deployment fetches the release assets instead.

### Domain

1. Coolify → the `ui` service → **Domains**: add e.g. `https://moltis.example.com`, port `8080`. Coolify stores it in `SERVICE_FQDN_UI_8080` and routes the ingress there.
2. If you moved an existing domain from another app: remove it there first, add it to `ui`, redeploy. Passkeys are bound to the hostname, so a domain change means registering a new passkey after login; sessions and cookies live on the new origin too.
3. Tailscale Serve keeps pointing at Moltis on `13131` (the sidecar shares Moltis' netns), so the `*.ts.net` URL still works independently of the Coolify domain.
4. No Coolify domain? Nothing to do — Moltis' own UI stays the entry point.

### Dev

```sh
cd ui
npm ci
npm run dev        # http://localhost:3000, proxies /api, /ws, /graphql to MOLTIS_URL (default http://localhost:13131)
npm run typecheck
npm run build      # npx nuxt generate -> .output/public
```

`MOLTIS_URL=http://box:13131 npm run dev` points the dev proxy at another server. The container build is `docker build ui/` (needs no build args).

## Local voice (TTS/STT)

Speech output runs on the server — no API key, no external provider.

- **TTS (in-stack):** the `tts` service (`ghcr.io/remsky/kokoro-fastapi-cpu`) serves Kokoro behind the OpenAI speech API on `http://tts:8880/v1`. Moltis is wired to it with `MOLTIS_VOICE__TTS__PROVIDER=openai` plus `...__OPENAI__BASE_URL=http://tts:8880/v1`, `...__API_KEY=not-needed`, `...__VOICE=af_heart`, `...__MODEL=kokoro`. CPU only, no ports published, voice pack baked into the image. Cold start takes ~1–2 min, which is why its healthcheck uses `start_period: 240s`.
- **STT (in-stack):** the `stt` service (`ghcr.io/fedirz/faster-whisper-server:0.6.0-rc.4-cpu`) answers `/v1/audio/transcriptions` with `Systran/faster-whisper-base`. Moltis' `whisper-local` provider is pointed at it with `MOLTIS_VOICE__STT__PROVIDER=whisper-local`, `...__WHISPER_LOCAL__ENDPOINT=http://stt:8000` and `...__WHISPER_LOCAL__MODEL=Systran/faster-whisper-base` — the endpoint is a base URL, the provider appends `/v1/audio/transcriptions`. CPU only, ~0.7 GB RAM, no published ports. The model (~150 MB) downloads once into the `stt-cache` volume on first start, hence `start_period: 300s`. The image ships no `curl`/`wget`, so its healthcheck uses the venv python (which has `httpx`).
- **Why not Piper / whisper-cli / sherpa-onnx:** those need binaries plus an ONNX or ggml model inside the Moltis container, which the Moltis image does not carry (`/usr/local/bin` holds only `moltis`, there is no `ffmpeg`, and no faster-whisper Python module). Changing that would need a custom image.

Both are picked in **Settings → Voice** (TTS and STT tabs).

### Edge TTS (keyless cloud voices, optional)

Microsoft Edge's neural voices are free and need no key. The `tts-edge` service exposes them behind the same OpenAI `/v1/audio/speech` contract on `http://tts-edge:5050/v1`:

- **Why a shim instead of the upstream image:** `travisvn/openai-edge-tts:latest` (built 2026-02) pins an old `edge-tts`; Microsoft now rejects its `Sec-MS-GEC` token, and synthesis fails with `500 … 403 Invalid response status url='wss://speech.platform.bing.com/…edge/v1'`. The compose service is therefore a ~60-line stdlib shim that `pip install edge-tts==7.4.2` (which fixes that token) and serves the same endpoint. It needs outbound HTTPS to Microsoft; no key (`REQUIRE_API_KEY` does not exist here).
- **Switch:** `TTS_BASE_URL=http://tts-edge:5050/v1`, `TTS_VOICE=en-US-AriaNeural`, `TTS_MODEL=tts-1` (the shim ignores `model`, and an OpenAI alias like `alloy` falls back to `EDGE_TTS_VOICE`). Leave these three unset and Kokoro (`http://tts:8880/v1`, `af_heart`, `kokoro`) is still the backend — the Kokoro service stays in the stack as the manual fallback. Only the OpenAI provider id is ever active, so the voice chain and its fallback logic are unchanged.
- **Measured (30-word phrase, `/audio/speech` end to end)** — Kokoro on the server: **6,591 / 6,125 / 5,978 ms** (193,196 B). Edge shim locally with `edge-tts 7.4.2`: **1,701 ms** (74,448 B); a short phrase: 1,220 ms / 16,992 B. Server-side Edge latency was **not** measured — live probing was stopped on request mid-verification, so treat the VPS number as unverified.
- **Test:** `EDGE_TTS_PYTHON=<venv python with edge-tts> python3 deploy/test_edge_tts_server.py` (extracts the inline shim, compiles it, then exercises `/health` and real synthesis). 5/5 pass locally.
- **Revert:** set `TTS_BASE_URL=http://tts:8880/v1`, `TTS_VOICE=af_heart`, `TTS_MODEL=kokoro` (or delete those three env vars) and redeploy; the `tts-edge` service can stay idle or be deleted.

The Settings → Voice card still says **OpenAI TTS**: the provider catalog comes from the server (`voice.providers.all`), so a distinct "Edge (local adapter)" label needs a Rust provider or a UI-side label map, not a fake provider entry.

## Deepgram Aura TTS (optional, adapter)

Moltis has no Deepgram **TTS** provider: its TTS enum is only `elevenlabs`, `openai`, `google`, `piper`, `coqui` (`crates/config/src/schema/voice.rs:282-297`), while Deepgram appears under STT (`voice.rs:356-374`). Rather than patch Rust, the `tts-deepgram` compose service (profile `tts-deepgram`, `python:3.12-alpine`, stdlib only, no ports) translates the OpenAI speech API into Deepgram's: `POST {input, model, voice, response_format}` → `POST https://api.deepgram.com/v1/speak?model=…&encoding=…` with `Authorization: Token <key>` and body `{"text": …}` (Deepgram docs: default encoding `mp3`, Aura-1/Aura-2 cap **2,000 characters per request**).

Enable it in Coolify env, then redeploy:

| Var | Value |
|---|---|
| `DEEPGRAM_API_KEY` | your Deepgram key (`DEEPGRAM_API_KEY`) |
| `COMPOSE_PROFILES` | `tts-deepgram` |
| `TTS_BASE_URL` | `http://tts-deepgram:8090/v1` |
| `TTS_MODEL` | `aura-2-thalia-en` (any `aura-*` voice) |

`TTS_VOICE` may stay `af_heart` — the adapter prefers any `aura-*` `model`/`voice` and falls back to `DEEPGRAM_TTS_MODEL`. Leave `TTS_BASE_URL`/`TTS_MODEL` unset and Kokoro stays the backend (their defaults are `http://tts:8880/v1` and `kokoro`).

Cost: Aura bills **per 1,000 input characters**; a new Deepgram account starts with a **$200 non-expiring credit** (no card). Check `deepgram.com/pricing` for current rates; the free credit covers thousands of short spoken replies.

Behaviour: `/health` is 200 with a key and 503 without; a missing key makes convert return 503 instead of crashing; Deepgram errors (401/402/429) pass through unchanged so Moltis shows the real message; text above 2,000 chars is rejected with 400 before any API call.

Test (no key, fake Deepgram server): `python3 deploy/test_tts_deepgram_proxy.py`.

Settings UI: the TTS provider cards come from the **server** RPC `voice.providers.all`, so a "Deepgram Aura (via local adapter)" card cannot be added client-side. The clean upgrade is a Rust patch: add `Deepgram` to `VoiceTtsProvider` + a `VoiceDeepgramTtsConfig` (`voice.rs:282-297`), mirror it in `moltis-voice` (`TtsProviderId`, `DeepgramTts`), and add the arms in `tts_service.rs:96-156` (`create_provider`, `list_providers`, auto-select) — then Moltis lists it natively and this adapter can be dropped.

## Media retention

Spoken replies are disposable files, so `media-prune` (alpine, shares `moltis-data:/data`, no ports) removes them hourly once they are older than `MEDIA_RETENTION_HOURS` (default 24).

- **What it deletes:** `voice-msg-*` with an audio extension (`mp3|mp4|m4a|wav|ogg|webm`) under `/data/sessions/media/v1/<key>/files/` — the `sessions.voice.generate` output (`crates/gateway/src/session/voice.rs`, layout `crates/sessions/src/storage_layout.rs:55-60`).
- **What it never touches:** microphone notes (`voice-<ms>.webm`), uploaded audio (`<uuid>.ogg`), screenshots and anything non-audio. Moltis keeps *all* of these in the **same** `files/` directory, so the generated `voice-msg-` prefix is the only safe discriminator; the pruner matches `-type f` only (symlinks are never followed), never removes directories, and logs `removed N generated audio file(s), freed B bytes` on every pass.
- **Playback after pruning:** harmless. `sessions.voice.generate` re-synthesizes an assistant message when its audio file is missing (the `read_media` probe at `voice.rs` falls through to a fresh TTS call), so an old message played again just costs one more synthesis.
- **Run one pass by hand:** `docker compose run --rm -e MEDIA_PRUNE_ONCE=1 media-prune`.
- **Test:** `python3 deploy/test_media_prune.py` (extracts the inline script, builds old/new/non-audio/symlink fixtures in a temp tree, asserts only old generated audio dies).

## Browser engines and the shared login profile

The `browser` tool runs **two engines**, one per `session_id` (agents pass it on every call; policy in `/data/AGENTS.md` from `ui/skills/AGENTS-browser.md`):

| `session_id` | engine | use for |
|---|---|---|
| `lite` | Lightpanda (DOM-only) | reading, searching, extracting, simple forms |
| `full` | Chromium | screenshots, logins, captcha/bot walls, human handoff |

`skills-init` installs both: the wrapper `/data/bin/moltis-chromium` and Lightpanda
`/data/bin/lightpanda` (nightly release asset for the container's arch, cached 7 days and only
re-downloaded when older). The Lightpanda download is best-effort: a failure keeps the cached
binary, or leaves lightpanda unavailable, and never blocks boot. **Screenshots need Chromium** —
Lightpanda has no renderer.

Both browser managers inside Moltis — the agent's tool and the UI portal's gateway browser — are
separate pools but read the same config, so `PERSIST_PROFILE=true` with
`PROFILE_DIR=/data/browser/profile` gives them **one** profile: a captcha or login a human solves
in the portal is in the agent's next Chromium launch, and survives restarts. Chromium launches
through `moltis-chromium` because a shared profile is otherwise unsafe — a killed browser leaves
`SingletonLock`, and once its PID is reused the next launch dies with "The profile appears to be in
use". The wrapper stops a live stale Chromium (TERM, then KILL after 5 s), clears the lock files,
then execs the real browser (`sh deploy/test_chromium_wrapper.sh` tests all four cases).

**Persistence consequence:** the profile is plain browser state on the server. Cookies, sessions
and saved logins in `/data/browser/profile` are reused by every chat and both browser managers
until the directory is deleted. To clear it, with no browser session open:

```sh
docker compose exec moltis rm -rf /data/browser/profile
```

The next Chromium launch recreates an empty profile. Instances are still capped at 30 minutes
(`MAX_BROWSER_INSTANCE_LIFETIME`), but the profile outlives the process, so recycling a browser no
longer logs the agent out.

## Moltis v2 readiness

Current stack is pinned in effect to upstream stable **`20261023.01`** (`ghcr.io/moltis-org/moltis:latest`, `pull_policy: always`; verified 2026-12-16). Upstream v2 work is on `main` but unreleased — no v2 tag or GHCR image exists yet.

- **Pinning on v2 release day:** replace `image: ghcr.io/moltis-org/moltis:latest` with `image: ghcr.io/moltis-org/moltis:<version-tag>` and drop `pull_policy: always` (or keep a dated tag + explicit pull). Revert the same way to roll back.
- **Trusted proxies:** `MOLTIS_TRUSTED_PROXIES` is already in the compose (defaults to the Docker private ranges). v1 ignores it; v2 uses it to trust Caddy's `X-Forwarded-*` headers. Override it with the actual compose subnet if it is not in those ranges.
- **Feature-detected in the UI:** nullable project directories ("Chats only"), session pins/Pinned group + `sessions.organize` with `sessions.patch` fallback (local `moltis:pins` on v1), `projects.changed` refresh, `config.set` failover sync under `[failover]` (read via `config.get`/REST TOML), opt-in `richReplies: true`, and v2 channel word-mention fields (shown only when present in the channel config). v1 ignores or hides everything new.
- **Still ours (not replaced by v2):** shared browser profile wrapper + Lightpanda, media retention sidecar, approval push alerts, IPv6 `extra_hosts` pins, Deepgram TTS adapter, sidechat sync, exec-approval off, client-side chain failover default, and the workarounds in §6 of `ui/docs/MOLTIS-V2-OVERLAP.md`.
- **Provider failover:** Moltis v1+ has native `[failover]` (`enabled`, `exact_model`, `fallback_models`); Settings → Models → Routing keeps the client-side chain as the default and can sync its ordered fallback model ids to the server config.
- **Upgrade day:** follow `ui/docs/V2-READINESS.md` (test checklist and remaining follow-ups such as rich-reply directive rendering and heartbeat `tool_controls` UI).

## Notes

- **docker.sock is NOT mounted** (safe on a shared host): exec uses Moltis' restricted-host sandbox. On a dedicated VPS, uncomment the socket line in the compose for container-isolated exec and browser tools.
- Passkeys are bound to the hostname. Register one on the `*.ts.net` name — or on the Coolify domain — after first login.
- After enabling the vault (Settings → Encryption), save its recovery key to `/data/config/vault-recovery.key` in the volume and set `MOLTIS_VAULT_AUTO_UNSEAL_KEY_FILE=/data/config/vault-recovery.key`, otherwise channel credentials stay sealed after a restart.
- OpenAI Codex / GitHub OAuth from a remote box: `docker exec -it <moltis-container> moltis auth login --provider openai-codex`.
- Back up the `moltis-data` volume (sessions, memory, credentials) with Coolify scheduled backups.
