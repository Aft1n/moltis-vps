# BROWSER-UI

In-app browser control for a live agent browser session (`browser.request` RPC).

## Schema (source: moltis `31930aa`, `/tmp/moltis-src`)

| Fact | Evidence |
|---|---|
| Method `browser.request` is a write method | `crates/gateway/src/methods/dispatch.rs:210` (WRITE_METHODS), registered `crates/gateway/src/methods/services/system.rs:673` |
| Params are `BrowserRequest` | `crates/gateway/src/services/browser.rs:82-88` |
| `session_id` optional; actions without it create a session | `crates/browser/src/types.rs:206-236`, `crates/browser/src/manager.rs:234-257` (pool `get_or_create`) |
| Actions | `crates/browser/src/types.rs:10-82`: `navigate{url}`, `screenshot{full_page,highlight_ref}`, `snapshot`, `click{ref_}`, `type{ref_,text}`, `scroll{ref_,x,y}`, `evaluate{code}`, `wait`, `get_url`, `get_title`, `back`, `forward`, `refresh`, `close` |
| Click/type take element `ref_`, not x/y | same enum; refs are assigned by `snapshot` (`crates/browser/src/snapshot.rs:60-170`), CSS-pixel `getBoundingClientRect` bounds |
| Screenshot is a PNG data URI + `screenshot_scale` | `crates/browser/src/manager.rs:430-460`; response fields `crates/browser/src/types.rs:300-330` |
| Screenshot pixels = CSS px × `screenshot_scale` | `device_scale_factor` applied via CDP `Emulation.setDeviceMetricsOverride` (`crates/browser/src/pool.rs:300,556`); value returned as `screenshot_scale` |
| No browser event stream | no `browser.*` event in gateway broadcast; the UI polls |

There is no coordinate click and no key action. The UI maps a click to the
snapshot element under the point and issues `click{ref_}`; keys go through
`evaluate` (see `app/utils/browser.ts`).

## GenUI block: `browser` (alias `handoff`)

```ui
{ "blocks": [ { "type": "browser", "url": "https://example.com/checkout", "title": "Example checkout", "reason": "Cloudflare asks for a human check", "site": "example.com" } ] }
```

Fields: `url` (required, absolute http/https), `title?`, `reason?`, `site?`. Only
http(s) URLs are actionable (others render disabled; nothing is put in an `href`
or `v-html`). **Solve in browser** dispatches `canvas:browser-open`; the Canvas
dock/pane opens `BrowserControl` on a UI-owned `browser.request` session at that
URL. **Done — send page to chat** calls `snapshot` once and emits a user message
(`Bot check solved by user in UI browser` + title, final URL, ≤1500 chars of body
text), which the chat sends as a normal user turn. Polling continues at 1.5 s.

## Status and failure states

- Before a session id exists the pane says **Starting browser…** with a spinner
  (Chromium cold start measured 1.7 s, gateway cap 60 s), never "Inactive".
- `openUrl` failure shows the gateway message and **Retry**; `pool exhausted: no
  browser instances available` gets the "close the other browser (Kill) or wait
  ~60s" advice. A page whose socket never connected maps to "Not connected to
  Moltis"; `openUrl` calls `moltis.connect()` first and waits 5 s.
- **Kill browser** appears with the session id (before the first frame), sends one
  `{action:'close'}`, clears the shared id, and toasts; the pane then offers
  **Start browser** for the same handoff URL.
- A failed open followed by a second Solve re-runs `openUrl` (dock `nonce` watch),
  even though the URL string is unchanged.

Observed live (`moltis.lotor.in`, headless Chrome): navigate →
`{ok:true,payload:{success:true,session_id:"browser-d82f…",url:"…"}}` in 1.68 s;
second navigate while one instance lived → `{ok:true,payload:{success:false,
session_id:"",error:"pool exhausted: no browser instances available"}}`.
`MOLTIS_TOOLS__BROWSER__MAX_INSTANCES=1` is shared by the UI's own gateway
BrowserService (the agent tool has a separate manager/pool).

## Components

- `<BrowserControl :session-id="id" :session-key="chatKey" :prompt="needsHuman" @continue="..." />`
  Orchestrates state, polling (1.5 s while mounted/visible), URL field, keyboard.
- `<BrowserView :src :scale :busy @pick>` screenshot scaled to fit, crosshair, click ripple.
- `<BrowserToolbar>` Go/Back/Reload, type-into-page, Enter/Tab/Esc/⌫, continue, Done chip.
- `<BrowserPrompt>` captcha handoff with copy + continue.
- `useBrowserHandoff` (`app/composables/useBrowserHandoff.ts`) shares the request,
  the UI browser `session_id`, and per-host digests between the block and Canvas.

Session ids: the agent's browser tool keeps its own id internally
(`crates/tools/src/browser.rs:29-42`) and the gateway exposes no listing, so the
agent path requires the id it reported. The handoff path instead creates a
UI-owned session (`navigate` without `session_id`) and `useBrowserHandoff`
remembers it while the tab lives; mount without a session to use that path.

Mount snippet for the Canvas browser pane (owned by arena-ux):

```vue
<BrowserControl
  :session-id="handoff.state.sessionId"
  :session-key="sessionKey"
  :url="handoff.state.request?.url"
  @session="(id) => (handoff.state.sessionId = id)"
  @done="(digest) => emit('action', digest)"
/>
```

## Limits

- `shortcut:` point clicks use `.click()` in `evaluate` only when no snapshot
  element matches; synthetic clicks are untrusted, so handlers requiring trusted
  input may not fire. Upgrade when the gateway gains coordinate input actions.
- Enter/Tab/Backspace are emulated in `evaluate` (no trusted keyboard input);
  this is enough for text fields and form submit, not for games or canvas UI.
- Cross-origin iframe content (reCAPTCHA/hCaptcha internals) cannot be inspected;
  clicks on the iframe itself are the best available handoff.
- Screenshot-only refresh: polling pauses while the tab is hidden.
