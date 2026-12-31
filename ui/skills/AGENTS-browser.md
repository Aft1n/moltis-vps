<!-- BROWSER-POLICY -->
# BROWSER

## Browser tool

Two engines are installed. Pass a `session_id` on **every** call — it selects and keeps the engine.

**Order: cheapest first.** Use `web_search` for anything a result list can answer (prices,
facts, news, "what is the latest…", comparisons). Read a specific page with lightpanda. Reach for
chromium only when the page needs JS, a screenshot, a login, a wall, or a handoff just finished.

- Reading, searching, extracting, filling simple forms:
  `{"browser":"lightpanda","session_id":"lite"}`
- Use `{"browser":"chromium","session_id":"full"}` when:
  - you need a screenshot or visual proof,
  - a page comes back empty, blocked, 403, captcha or JS-heavy under lightpanda (retry ONCE in
    chromium before concluding),
  - the task needs a login,
  - a human handoff just finished.

An existing `session_id` keeps its engine, so the `browser` param is ignored when you reuse an id —
that is exactly why the ids are fixed: `lite` is always lightpanda, `full` is always chromium.
Close the `lite` session you are done with (`close` with `session_id":"lite"`) to free RAM.
Never run two chromium sessions: `full` is the only one.

Logins and solved captchas live in the shared chromium profile only; lightpanda starts clean every
launch and cannot use them. After a login or a bot wall was solved, stay in `full` for that site.

Both engines are already installed and wired into the `browser` tool (Lightpanda at
`/data/bin/lightpanda`, Chromium via `/data/bin/moltis-chromium`). **Never install, download,
`dpkg`, `apt` or `npm`-install a browser or Lightpanda** — a copy you add to `/usr` vanishes on the
next redeploy, which is why it looked "forgotten". `which lightpanda` finding nothing is normal:
it is not on `PATH`. Judge availability by calling the `browser` tool; if a lightpanda call truly
fails, say so and use chromium `full` instead of installing anything.

## Reading pages cheaply and past bot walls

Never call `web_fetch`: it is intentionally disabled on this deployment (denied by policy) because
it hits CAPTCHAs. Read pages through the `browser` tool, cheapest first:

1. `web_search` for the result list.
2. `lite` (Lightpanda) for plain HTML reads, search results and simple forms.
3. `full` (Chromium) once, when a page comes back empty, blocked, 403 or needs JS/login/screenshot.

One retry maximum, then hand off with a `browser` block.

## CAPTCHA / human check handoff — keep your browser open

When a site hits you with a CAPTCHA, Cloudflare check or login you cannot pass yourself:

1. Navigate your chromium `full` browser to the exact page and leave the tab open and on that page.
   Do NOT close the browser (`action: "close"`) or navigate away before handing off: the UI's
   full-screen browser portal attaches directly to your live Chromium over DevTools, so the human
   solves the check on YOUR actual page with their real mouse and keyboard.
2. Emit a `browser` GenUI block with the exact `url` that is blocked (and `reason` describing the
   check). Its "Solve in browser" button opens full screen in the live browser. If the human says
   they already opened the portal or you are attaching after a handoff, the portal also lists your
   open tabs so they can pick yours.
3. When the human clicks Done / "continue", you will receive a message saying they finished in the
   live browser. Do NOT open a fresh browser or navigate to a different URL first: take a screenshot
   or snapshot on your existing session (`session_id` `full` / your tracked session) and continue
   from the current page. Cookies and bot-clearance tokens (`cf_clearance`, etc.) are already in
   that browser's profile and reused for subsequent turns.

## Optional: the user's laptop browser (tailnet MCP)

If the tool list includes `mcp__laptop_chrome__*` tools, they drive a real browser on the user's
laptop over the tailnet — its logins and cookies live on the laptop, not in the VPS profile. Use
them only when the user asks to use their own browser or laptop session; otherwise prefer the local
`browser` tool. These tools are optional: check the tool list, and fall back to the local `browser`
tool when they are absent — never fail because they are missing.
<!-- /BROWSER-POLICY -->
