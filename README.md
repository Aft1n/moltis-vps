# moltis-vps

[Moltis](https://github.com/moltis-org/moltis) on Coolify with Open Design Cloud as an OpenAI-compatible provider, plus a custom Nuxt web UI (`ui/`) served by its own image. Reachable over Tailscale, and on a public Coolify domain when one is assigned to the `ui` service.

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
| `BRAVE_API_KEY` | no | Brave Search API key — the only search provider Moltis has. Brave gives $5 free credits (~1,000 queries at $5/1k). **Without it `web_search` is unavailable** (the tool does not register); `web_fetch` is disabled either way. Paste it in Coolify and redeploy. |

3. Deploy. Then either open `https://<TS_HOSTNAME>.<tailnet>.ts.net` (Moltis' native UI, needs MagicDNS + HTTPS certificates in the Tailscale admin console) or assign a Coolify domain to the `ui` service (see below) and open that.
4. Phone: open the HTTPS URL, then "Add to Home Screen" (Moltis is a PWA; push needs HTTPS).

## Web UI image

`ui/` is a Nuxt SPA (`ssr: false`, `nuxt generate` → `.output/public`) served by Caddy, which proxies `/api`, `/ws`, `/share`, `/auth`, `/.well-known` and `/health` to `moltis:13131` and falls back to `index.html` for every other path. Non-root, listens on `:8080`.

- **Assets, not inline files:** the workflow also publishes `site.tgz` (the SPA, pulled by `ui-fetch`) and `skills.tgz` (the rich-replies skill + the workspace policy `AGENTS.md`, pulled by `skills-init`). Keep skill/policy text out of the compose: Coolify writes a file mount's `content` once and never refreshes it on a compose update, which is how `/data/skills/rich-replies/SKILL.md` drifted stale. `AGENTS.md` is assembled from `ui/skills/AGENTS-browser.md` + `ui/skills/AGENTS-visual.md`.
- **Publish:** `.github/workflows/ui-image.yml` builds on every push to `main` that touches `ui/**` (or manually via *Run workflow*) and pushes `ghcr.io/aft1n/moltis-ui:latest` plus `:sha-<short>` for amd64 with GHA layer cache. (arm64 is off because rolldown segfaults under QEMU; re-enable with a native arm64 runner if needed.)
- **Make it pullable:** the first push creates the GHCR package as *private*. In the package settings either switch visibility to public, or add a `ghcr.io` registry credential in Coolify (packages:read token) so the server can pull.
- **Pinning:** change the compose image tag from `:latest` to a `:sha-<short>` to roll a deploy back or freeze a version; `pull_policy: always` re-pulls on every redeploy.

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

## Notes

- **docker.sock is NOT mounted** (safe on a shared host): exec uses Moltis' restricted-host sandbox. On a dedicated VPS, uncomment the socket line in the compose for container-isolated exec and browser tools.
- Passkeys are bound to the hostname. Register one on the `*.ts.net` name — or on the Coolify domain — after first login.
- After enabling the vault (Settings → Encryption), save its recovery key to `/data/config/vault-recovery.key` in the volume and set `MOLTIS_VAULT_AUTO_UNSEAL_KEY_FILE=/data/config/vault-recovery.key`, otherwise channel credentials stay sealed after a restart.
- OpenAI Codex / GitHub OAuth from a remote box: `docker exec -it <moltis-container> moltis auth login --provider openai-codex`.
- Back up the `moltis-data` volume (sessions, memory, credentials) with Coolify scheduled backups.
