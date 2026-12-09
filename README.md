# moltis-vps

[Moltis](https://github.com/moltis-org/moltis) on Coolify, reachable only over Tailscale, with Open Design Cloud as an OpenAI-compatible provider.

## Deploy

1. Coolify: **New Resource → Docker Compose**, pick this repo. No domain needed.
2. Environment variables:

| Var | Required | Notes |
|---|---|---|
| `TS_AUTHKEY` | yes | Pre-authorized, non-ephemeral key. One-time is fine; identity persists in `moltis-tailscale`. |
| `OPENDESIGN_API_KEY` | yes | Open Design Cloud console → API keys. |
| `TS_HOSTNAME` | no | Default `moltis`. |
| `OPENDESIGN_MODELS` | no | JSON array pinned first in the picker. Everything from `/v1/models` is discovered anyway. |
| `OPENDESIGN_BASE_URL` | no | Default `https://amr-link.open-design.ai/v1`. |
| `SERVICE_PASSWORD_MOLTIS` | auto | Coolify generates it; this is the web UI login. |

3. Deploy, then open `https://<TS_HOSTNAME>.<tailnet>.ts.net` from laptop or phone (needs MagicDNS + HTTPS certificates enabled in the Tailscale admin console). Fallback without HTTPS certs: `http://<tailnet-ip>:13131`.
4. Phone: open the HTTPS URL, then "Add to Home Screen" (Moltis is a PWA; push needs HTTPS).

## Notes

- **docker.sock is NOT mounted** (safe on a shared host): exec uses Moltis' restricted-host sandbox. On a dedicated VPS, uncomment the socket line in the compose for container-isolated exec and browser tools.
- Passkeys are bound to the hostname. Register one on the `*.ts.net` name after first login.
- After enabling the vault (Settings → Encryption), save its recovery key to `/data/config/vault-recovery.key` in the volume and set `MOLTIS_VAULT_AUTO_UNSEAL_KEY_FILE=/data/config/vault-recovery.key`, otherwise channel credentials stay sealed after a restart.
- OpenAI Codex / GitHub OAuth from a remote box: `docker exec -it <moltis-container> moltis auth login --provider openai-codex`.
- Back up the `moltis-data` volume (sessions, memory, credentials) with Coolify scheduled backups.
