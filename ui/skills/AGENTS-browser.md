# BROWSER

<!-- BROWSER-POLICY -->
## Browser tool

Two engines are installed. Pass a `session_id` on **every** call — it selects and keeps the engine.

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
