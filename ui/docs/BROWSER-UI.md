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

## Components

- `<BrowserControl :session-id="id" :session-key="chatKey" :prompt="needsHuman" @continue="..." />`
  Orchestrates state, polling (1.5 s while mounted/visible), URL field, keyboard.
- `<BrowserView :src :scale :busy @pick>` screenshot scaled to fit, crosshair, click ripple.
- `<BrowserToolbar>` Go/Back/Reload, type-into-page, Enter/Tab/Esc/⌫, continue, Done chip.
- `<BrowserPrompt>` captcha handoff with copy + continue.

`session_id` must come from the agent: the browser tool tracks its session id
internally (`crates/tools/src/browser.rs:29-42`) and the gateway exposes no
session listing. Mount with the id the agent reported; otherwise the component
shows the inactive state.

Mount snippet (do not wire here; `app/pages/c/[key].vue` is owned by arena-ux):

```vue
<BrowserControl
  v-if="browserSessionId"
  :session-id="browserSessionId"
  :session-key="key"
  prompt
  @continue="(e) => sendMessage(e.message)"
/>
```

```ts
import type { BrowserContinueEvent } from '~/utils/browser'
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
