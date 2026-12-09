# syntax=docker/dockerfile:1

# --- build: static SPA (ssr:false, `nuxt generate` -> .output/public) ---
FROM node:22-alpine AS build
WORKDIR /app
# Whole tree in one go: `npm ci` runs the `postinstall` nuxt prepare, which needs the config + app files.
COPY . .
# npm cache lives in BuildKit, not in an image layer, so source edits don't re-download the registry.
RUN --mount=type=cache,target=/root/.npm npm ci && npx nuxt generate

# --- runtime: Caddy serving the static files and proxying Moltis ---
FROM caddy:2-alpine

# Non-root. Caddy's own paths are /data and /config; keep them with the app user and admin off (Caddyfile).
RUN addgroup -S app && adduser -S -H -s /sbin/nologin -G app app \
 && mkdir -p /srv /data /config \
 && chown app:app /srv /data /config
ENV XDG_CONFIG_HOME=/config \
    XDG_DATA_HOME=/data

COPY --from=build --chown=app:app /app/.output/public /srv
COPY Caddyfile /etc/caddy/Caddyfile

USER app
EXPOSE 8080

# Local index only: stays healthy even when Moltis is down (the UI is the static shell).
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
