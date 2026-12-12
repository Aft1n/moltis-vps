<!-- BROWSER-POLICY -->
# BROWSER

## Browser tool

Two engines are installed. Pass a `session_id` on **every** call — it selects and keeps the engine.

**Order: cheapest first.** Use Brave `web_search` for anything a result list can answer (prices,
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
<!-- /BROWSER-POLICY -->
