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

3. Deploy. Then either open `https://<TS_HOSTNAME>.<tailnet>.ts.net` (Moltis' native UI, needs MagicDNS + HTTPS certificates in the Tailscale admin console) or assign a Coolify domain to the `ui` service (see below) and open that.
4. Phone: open the HTTPS URL, then "Add to Home Screen" (Moltis is a PWA; push needs HTTPS).

## Web UI image

`ui/` is a Nuxt SPA (`ssr: false`, `nuxt generate` → `.output/public`) served by Caddy, which proxies `/api`, `/ws`, `/share`, `/auth`, `/.well-known` and `/health` to `moltis:13131` and falls back to `index.html` for every other path. Non-root, listens on `:8080`.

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

Speech runs entirely on the server — no API key, no external provider.

- **Coqui (default, in-stack):** the `tts` service (`ghcr.io/idiap/coqui-tts-cpu:latest`) serves Tacotron2 on `http://tts:5002`, and Moltis is wired to it via `MOLTIS_VOICE__TTS__PROVIDER=coqui` + `MOLTIS_VOICE__TTS__COQUI__ENDPOINT=http://tts:5002`. CPU only, roughly **2 GB RAM** on top of Moltis; the model downloads once into the `tts-cache` volume. No ports are published.
- **Piper instead:** needs the `piper` binary plus an ONNX voice model baked into the Moltis image (or placed in the data volume); switch the provider to `piper` in Settings → Voice once they are in place.
- **Local STT:** `whisper-cli` or `sherpa-onnx` also needs binaries (and a model) available inside the Moltis container — again, baked into the image or the volume.

Each mode is picked in **Settings → Voice** (TTS tab for speech output, STT tab for transcription).

## Notes

- **docker.sock is NOT mounted** (safe on a shared host): exec uses Moltis' restricted-host sandbox. On a dedicated VPS, uncomment the socket line in the compose for container-isolated exec and browser tools.
- Passkeys are bound to the hostname. Register one on the `*.ts.net` name — or on the Coolify domain — after first login.
- After enabling the vault (Settings → Encryption), save its recovery key to `/data/config/vault-recovery.key` in the volume and set `MOLTIS_VAULT_AUTO_UNSEAL_KEY_FILE=/data/config/vault-recovery.key`, otherwise channel credentials stay sealed after a restart.
- OpenAI Codex / GitHub OAuth from a remote box: `docker exec -it <moltis-container> moltis auth login --provider openai-codex`.
- Back up the `moltis-data` volume (sessions, memory, credentials) with Coolify scheduled backups.
