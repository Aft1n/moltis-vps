# Design audit — Moltis UI (Nuxt 4 PWA)

**Scope:** static review of `ui/app` (read-only; no live site or Coolify requests, no dev server, no component edits). Line references are relative to `ui/`. Counts come from local grep over `app/`.
**Mode:** Review / critique. Visual authority: **refinement** — keep the warm palette, Bricolage/Grotesque + Geist Mono, the orb, and the no-bubble assistant transcript; remove ornament that competes with the conversation.
**Direction in one line:** *one calm surface, one accent, one moving object (the orb), type and whitespace doing the hierarchy that borders, cards, and springs are doing now.*

UIZZE was reachable for broad discovery (`https://uizze.com/api/search`), but the public results were app metadata only (`AI Chat by TailGrids`, `Tailwick Chat`, `Quin`); no `Dot` / `Grok` / `Muse` entries surfaced and the API did not expose inspectable screen captures. No visual claims are made from UIZZE metadata; the recommendations below come from local code evidence plus the brief's Dot/Grok/Muse direction. This limitation is logged in §7.

---

## 1. Current design read

**Surface:** Operate (chat workspace + side panel/Canvas + management/settings). **Job:** think and talk quickly, with occasional inspection of artifacts and configuration. **Current hierarchy:** moderately compact app chrome (11–15px) around a comfortable 16px transcript, with a lot of outlined containers around both.

### 1.1 Tokens — `app/assets/css/main.css`

| Token group | Current definition | Evidence |
|---|---|---|
| Neutrals (dark) | Warm graphite: `--c-bg oklch(.185 .009 62)`, `surface .218`, `surface-2 .252`, `surface-3 .292`; `fg .948`, `muted .765`, `faint .585`; `line` = fg-tinted white at 9.5% alpha, `line-strong` 17% | `app/assets/css/main.css:10-41` |
| Neutrals (light) | Paper: `bg .972`, `surface .989`, `surface-2 .950`, `surface-3 .918`; `fg .245`, `muted .455`, `faint .600`; line alpha 10% / 18% | `app/assets/css/main.css:43-74` |
| Accent + decoration | Amber accent `oklch(.79 .155 58)` (light `.69 .175 46`), accent-fg, accent-soft 15%; `peach` and `periwinkle` used for orb / gradient / aura | `app/assets/css/main.css:24-28`, `:57-61`, `:200-214` |
| Status | `success`, `warning`, `danger`, `info` each with a `-soft` background | `app/assets/css/main.css:30-37` |
| Fonts | `Bricolage Grotesque Variable` (sans), `Geist Mono Variable` (mono), loaded via fontsource | `app/assets/css/main.css:101-102`; `app/plugins/ui.client.ts:1-2` |
| Radii | Only four declared: `xl .875rem`, `2xl 1.25rem`, `3xl 1.75rem`, `pill 9999px`. Tailwind defaults `md/lg/full` and arbitrary values are used heavily in practice | `app/assets/css/main.css:104-107` |
| Shadows | `--shadow-soft` (1px + 6/20), `--shadow-lift` (2px + 24/48), `--shadow-glow` (accent ring + 8/32 glow) | `app/assets/css/main.css:109-111` |
| Motion | `--ease-out cubic-bezier(.22,1,.36,1)`, `--ease-spring linear(...)` with a small overshoot; shimmer 1.6s, fade-up .5s | `app/assets/css/main.css:113-118` |
| Texture helpers | `.dot-grid` (SVG grain overlay), `.glass` (74% surface + blur 18px + saturate 1.4 + 1px border), `.bg-aura` (3 radial gradients), `.text-gradient`, `.bg-gradient`, `.press` (spring scale .95), `.shimmer` | `app/assets/css/main.css:160-218` |

Measured usage (grep counts in `app/`):

- **Borders:** `border-line` appears **332** times.
- **Radii:** `rounded-xl` 144, `rounded-pill` 129, `rounded-2xl` 129, `rounded-full` 47, `rounded-md` 44, `rounded-lg` 15, `rounded-3xl` 12, plus one-offs `rounded-[28px]` (composer), `rounded-[22px]` (user bubble), `rounded-[7px]`, `rounded-[3px]`. Five or more competing radius idioms for the same "card / control / chip" roles.
- **Shadows:** `shadow-lift` 21, `shadow-soft` 7, `shadow-glow` 4, plus ad-hoc focus shadows such as `shadow-[0_0_0_4px_var(--c-accent-soft)]`.
- **Surface decorations:** `glass` 14, `bg-aura` 4, `text-gradient` 5, `bg-gradient` 5, `dot-grid` 6.
- **Cards/sections:** `<UiCard>` 136, `<UiSection>` 88 across pages; `settings/voice.vue` alone has 10 cards across 5 sections (`app/pages/settings/voice.vue:290-520`).

### 1.2 Layout model

- **Shell (`app/layouts/default.vue:15-27`):** fixed `h-dvh` flex row; `ShellSidebar` only at `lg:` (hidden below), `ShellTopBar` only below `lg`, connection/approval banners between, `<main>` content, and a mobile `ShellTabBar` that is hidden on `/c/` (`:11`, `:24`). Left/right notch padding is applied to the root (`pl-safe pr-safe`, `:15`).
- **Desktop sidebar** (`app/components/shell/ShellSidebar.vue:72-149`): 284px expanded / 76px collapsed (`:76`), `border-r`, `bg-surface/60`. Bands: brand row (h-16, `:80-95`), New chat + search (`:98-114`), bot avatar row (`ShellBots`, `:115`), chat list (`:117`), bottom "stuff dock" + user + settings (`:120-148`).
- **Mobile top bar** (`app/components/shell/ShellTopBar.vue:33-46`): `.glass`, `pt-safe`, inner row `h-14`, centre is orb + assistant name on chat routes (`:39-41`), leading menu opens a left `UiSheet` drawer (`:35`, `:47-65`), trailing panel toggle on `/c/` (`:43`).
- **Mobile tab bar** (`app/components/shell/ShellTabBar.vue:20-47`): `.glass`, `pb-safe`, `h-16` row, 5 items with 21px icons and an expanding 14px pill for active (`:28`).
- **Chat page** (`app/pages/c/[key].vue:459-655`): its own `h-12` header with title, agent switcher, badges, context ring, side-panel button (hidden `max-lg`, `:490`) and overflow menu (`:460-500`); transcript column `max-w-3xl` (`app/components/chat/ChatMessageList.vue:166`); composer column `max-w-3xl` (`app/pages/c/[key].vue:619`); side panel is an absolute right column that pushes page content with `md:pr-[var(--canvas-w)]` (`:459`), default 384px, resizable 360–640 (`app/components/side/SideDock.vue:48-71`, `app/pages/c/[key].vue:92`).
- **New chat page** (`app/pages/index.vue:205-246`): full-height `dot-grid bg-aura` column with vertically centred orb/greeting/suggestions, plus bottom `max-w-3xl` composer and tips line.
- **Management/settings pages:** every routed page is one `UiPage` (`app/components/ui/UiPage.vue:12-31`, max-w-3xl or max-w-6xl, page padding 16/24px, title 1.75rem → 2rem). Settings adds a 56-wide sticky left nav (`app/pages/settings.vue:58-87`).

### 1.3 Density and hierarchy

- **Chrome text is small and tightly spaced:** 415 occurrences of `text-[13px]`, 182 of `text-[12px]`, 78 of `text-[15px]`, 71 of `text-[11px]`, 51 of `text-[14px]`, 41 of `text-[12.5px]`, 21 of `text-[11.5px]`, 15 of `text-[13.5px]`, 12 of `text-[10px]`, plus `10.5`, `16`, `17`, `26`, `28` — **13 distinct pixel sizes** and no declared type scale.
- **Weight is biased high:** 243 `font-medium`, 123 `font-semibold`. Almost every chat title is semibold (`app/components/chat/ChatSessionList.vue:532`), so read vs unread vs active has little weight hierarchy.
- **Containment is high:** almost everything is both outlined and elevated: `UiCard` uses `border border-line bg-surface shadow-soft` (`app/components/ui/UiCard.vue:8`), inputs use border + surface fill + 4px focus glow (`app/components/ui/UiInput.vue:32-38`, `UiTextarea.vue:42-44`), soft buttons add border (`UiButton.vue:23`), sheets/dialogs add border + `shadow-lift` (`UiSheet.vue:46`, `UiDialog.vue:18`), and `.glass` adds its own 1px border (`main.css:180`).
- **Stacked chrome on mobile chat:** `ShellTopBar` (56px + safe area) **and** the chat page header (48px) are both rendered on `/c/*`, with the side-panel toggle present in both bars (`ShellTopBar.vue:43`; `app/pages/c/[key].vue:460,488-498`). That is 104px of header before content, and two titles (assistant name then chat title).
- **Mobile top-level chrome:** on `/` the screen budget is top bar 56 + tab bar 64 + safe areas + composer block (~140+ when grown) around the greeting.
- **No safe-area bugs found in the main shells:** helpers (`main.css:182-185`) are applied to top bar (`ShellTopBar.vue:33`), tab bar (`ShellTabBar.vue:20`), chat composer (`app/pages/c/[key].vue:619`), side panel inputs (`ChatSidePanel.vue:631,870,922`), and sheets (`UiSheet.vue:73`). The new-chat composer wrapper uses `pb-3 sm:pb-6` without bottom inset (`app/pages/index.vue:223`) and only stays safe because the tab bar below it consumes the inset — brittle if the tab bar is changed or hidden.

### 1.4 Assistant text and message layout

- Assistant replies are **not bubbled**: a 32px avatar gutter (`w-8` + gap 12, total 44px) then full prose, name/role shown only on speaker changes (`app/components/chat/ChatMessage.vue:245-259`). User messages only get a bubble: `rounded-[22px] rounded-br-md bg-surface-3 px-4 py-2.5 text-[16px]` (`:189`). This is the right instinct.
- Markdown prose is 16px/1.65, headings at 1.45/1.25/1.1em, 650 weight (`app/components/chat/ChatMarkdown.vue:192-207`); transcript gap is 16px (`ChatMessageList.vue:166`).
- Speaker names in the transcript and side panel are painted with a per-agent generated hue (`crewColor`, `app/utils/crew.ts:113`; `ChatMessage.vue:254`; `ChatSidePanel.vue:688`; `ShellBots.vue:119`; `ChatAgentSwitcher.vue:134`), on top of the accent, peach/periwinkle, and four status hues.
- Under every assistant reply is an action/metadata row (copy, read aloud, retry, split, rewind, share, thumbs up/down, then `model · tok/s · time`), opacity-only on desktop but **always visible on touch** (`ChatMessage.vue:268-284`, explicitly `opacity-100 ... sm:opacity-0`). User rows expose copy/edit/split/rewind/time similarly (`:190-200`). On mobile this adds ~36px of controls under every message.

### 1.5 Tool / thinking presentation

- Good baseline: tool runs of ≥3 steps fold into one line; comment says "Always folded: a run is a quiet line, not a card" (`app/components/chat/ChatToolGroup.vue:19-20`). Tool rows are 12.5px `text-faint` with a 16px icon slot (`ChatToolCard.vue:91,100-102`; `ChatToolGroup.vue:44`). Thinking is a "Thought for Xs" disclosure (`ChatThinking.vue:5-9`).
- Inconsistencies: thinking is a rounded pill with padding and hover fill (`rounded-pill pr-3 pl-2 ... hover:bg-surface-2`, `ChatThinking.vue:18`), tool rows are `rounded-lg px-1` with no fill (`ChatToolCard.vue:91`); thinking's brain icon is accent-colored, 2.4s spin + label pulse + bouncing dots while live (`ChatThinking.vue:21-23`); a separate live status row renders a 32px avatar + 14px medium text + dots + 13px faint thinking text (`ChatMessageList.vue:235-249`). Three different visual treatments for adjacent states.

### 1.6 Side panel / Canvas

- `SideDock` is a flush `border-l bg-surface` column (`app/components/side/SideDock.vue:149`), full-width fixed pane on phones (`:188`), 0.38s slide transition (`:207-214`).
- `ChatSidePanel` has **five** equal-width vertical tabs — Overview, Crew, Artifacts, Questions, Plans — each icon-over-label at 11.5px with a count and a 2px accent underline (`app/components/side/ChatSidePanel.vue:67-73,565-600`). In a 384px default panel that is ~76px per tab; it reads as a dashboard tab strip inside a chat.
- Naming is inconsistent across user-facing strings and code: "Side panel" (`ShellTopBar.vue:43`), "Open side panel" (`app/pages/c/[key].vue:493`), `aria-label="Chat panel"` (`SideDock.vue:147,186`), and "Canvas" in comments/error copy (`SideDock.vue:2-3`; `ChatSidePanel.vue:2,96`).
- Overview itself is a stack of sections (Focus, Next, Made, Recent, Gaps + "This chat" setup accordion) (`app/components/side/overview/SideOverview.vue:126-190`) with several small headings and rows, while Crew and Plans duplicate chat context already reachable elsewhere.

### 1.7 Settings and management surfaces

- `UiPage` title + subtitle + optional 48px accent-soft icon tile (`app/components/ui/UiPage.vue:14-24`); outer padding pt-5/12, gap-6 (`:13,28`).
- `UiSection` headings are 13px **uppercase**, tracked 0.06em, `text-faint` (`app/components/ui/UiSection.vue:9`), above a `UiCard` that has border + `shadow-soft` (`UiCard.vue:8-10`). 26 uppercase labels exist across the app (section headers, server group labels, provider groups, advanced cards, code bar).
- Settings nav on mobile becomes a horizontally scrolling row of pills with `rounded-pill`; desktop uses `rounded-xl` with `bg-accent-soft text-accent` active (`app/pages/settings.vue:61-78`, active style `:72`). Groups have uppercase 11px labels (`:63`).
- Typical page: `settings/profile.vue:35-54` is one card around one field; `about.vue:30-85` stacks four card sections (identity, updates, server stats, links); `appearance.vue:39-85` has five sections each with at least one card.

### 1.8 Empty states / Launchpad

- New-chat empty state layers: `dot-grid bg-aura` full-bleed (`app/pages/index.vue:205`), 168px orb (`ChatEmptyState.vue:45`), 1.9/2.4rem greeting with a gradient period (`:47-49`), 16px subtitle (`:50-52`), **three** bordered pill utility buttons "New themed chat / Weekly routine / New project" (`index.vue:208-219`), **four** bordered/half-filled pill suggestions with staggered spring entrance (`ChatEmptyState.vue:55-69`), composer, and a rotating tip line that shows 5s then collapses to a lightbulb (`ChatTips.vue:18,45-61`; `index.vue:245`). Five competing focal layers for a page whose single job is "type a message".
- The Launchpad pinned row adds an `Entry` badge and a long marketing subtitle "Start here — themed chats, routines, projects and memory" inside a bordered card (`app/components/chat/DefaultChatCard.vue:13-24`).

### 1.9 Dark/light theming

- Theme flips by class on `<html>`; an inline script prevents a flash (`nuxt.config.ts:54-57`), `useTheme` toggles `.light`/`.dark` and updates `meta[name=theme-color]` (`app/plugins/ui.client.ts:4-20`). CSS uses `color-scheme` and duplicated token blocks (`main.css:11,44`).
- Remaining theme seams: `nuxt.config.ts` head hardcodes dark `theme-color: #1d1a17` (`:38`) and `apple-mobile-web-app-status-bar-style: black-translucent` (`:43`); runtime updates `theme-color` but not the iOS status-bar style. Static manifest colors are dark (`:74-75`) — fine for install splash, but light-mode iOS standalone status text/background should be verified on hardware. External embeds use hardcoded `bg-white` (`ChatGenUi.vue:1188,1291`; `ChannelConnectSheet.vue:289`) — intentional for content/QR but needs framed spacing in dark mode. `UiSegmented`'s active thumb uses `bg-surface` (`UiSegmented.vue:41`) which is *darker* than its `bg-surface-2` track in dark mode, so selection reads recessed rather than raised.

### 1.10 Motion

- Spring is the default everywhere: `.press` (0.45s spring, active 80ms; `main.css:191-194`), `.pop`/`.rise`/`.page` (`main.css:224-236`), sidebar width 500ms spring (`ShellSidebar.vue:75`), tab-bar active pill width/background 500ms spring (`ShellTabBar.vue:28`), `UiTabs` underline 500ms spring (`UiTabs.vue:56`), `UiSegmented` thumb 500ms spring (`UiSegmented.vue:41`), `UiSwitch` knob 450ms spring (`UiSwitch.vue:28`), `UiDialog` 0.5s spring (`UiDialog.vue:36`), `UiSheet` 0.55s spring (`UiSheet.vue:83`), toast 0.5s spring (`UiToaster.vue:40`), chat blocks spring stiffness 420/damping 34 (`ChatMessageList.vue:180-186`), empty-state springs with 3 groups and per-item delays (`ChatEmptyState.vue:28-68`), welcome chips stagger 120ms + 70ms each (`app/pages/welcome.vue:71-76`).
- Ambient loops: orb canvas RAF + blurred glow (`UiOrb.vue:52-163`), 15 `animate-pulse`, 45 `animate-fade-up`, shimmer skeletons, bouncing typing dots (`UiDots.vue:12-16`).
- Reduced motion is handled well globally (`main.css:238-245`), by `MotionConfig` (`app/app.vue:6`), by the Appearance preference class (`app/pages/settings.vue:46-53`), and inside the orb (`UiOrb.vue:17,61,80`). Motion itself is too frequent and too bouncy, not unmanaged.

### 1.11 Iconography

- All icons are Lucide (`lucide:` prefix; 765 references, 262 `<Icon>` tags) — consistent family, no mixing. `app/nav.ts:1-27` is the single nav icon map.
- Sizes drift: 3, 3.5, 4, 4.5, 5, 6, `17px`, `18px`, `21px`, `26px`; buttons use 16–18px (`UiButton.vue:27`; `UiIconButton.vue:16`), nav rail 18px, tab bar 21px (`ShellTabBar.vue:29`), empty states 24px (`UiEmpty.vue:10`).
- Color drift: icons are labeled with `faint`, `muted`, `accent`, `info`, `warning`, `success`, or `danger` depending on local choice; e.g., every model capability badge has a different hue (`ChatModelPicker.vue:69-72`), composer mixes neutral controls with accent icons (`ChatComposer.vue:294-340`), and the welcome chips use emoji (`app/pages/welcome.vue:16-18`) despite the crew-avatar rule "never an emoji" (`UiAgentAvatar.vue:2`).

### 1.12 GenUI blocks (`ChatGenUi.vue`, `GenTable.vue`, `DefaultChatCard.vue`)

- `ChatGenUi.vue` is 1345 lines and renders ~25 block types. Nearly every block repeats the same chrome: `rounded-2xl border border-line bg-surface-2/50 p-4` — stat `:683`, chart `:696`, checklist `:731`, timeline `:743`, progress `:792`, kv `:799`, callout `:806`, gauge `:876`, donut `:888`, heatmap `:907`, kanban `:921`, flow `:931`, funnel `:948`, treemap `:963`, radar `:975`, scatter `:986`, waterfall `:1004`, bullet `:1017`, tree `:1030`, stepper `:1041`, comparison `:1058`, summary `:1082`, gantt `:1099`, matrix `:1114`, audio `:1140`, diff `:1146`, map `:1153`, embed `:1180`, sessions `:1219`, browser `:1268`.
- Nested box-in-box happens in `comparison` (two inner `rounded-xl border bg-surface-2/50` cards at `:1061-1069`), `kanban` (columns `:922` containing bordered cards `:925`), `flow` (`:935`), `cards` (`:757`), `links` (`:832`), and `GenTable` (outer card + header border + row borders + gradient fade + "Scroll →" pill; `GenTable.vue:29-68`).
- Type inside blocks is 10–15px with 10.5/11/11.5/12/12.5/13/13.5/14 steps, and titles are 14px `font-medium` in every block.

---

## 2. What already works (keep)

1. **Warm, non-generic palette.** Graphite/paper neutrals with a single amber accent and low-alpha hairlines (`main.css:10-74`) do not look like default shadcn/Tailwind grays; light mode is a true token flip, not a filter.
2. **Bricolage Grotesque + Geist Mono pairing** (`main.css:101-102`; `app/plugins/ui.client.ts:1-2`) — distinctive, readable, and a clean sans/mono boundary for code and metadata.
3. **Unbubbled assistant prose.** Assistant text sits on the page at 16px/1.65; only user messages get a soft block (`ChatMessage.vue:189,245-259`; `ChatMarkdown.vue:192`). Keep this.
4. **Quiet tool runs.** Folding ≥3 tool steps into one line and keeping the comment "a run is a quiet line, not a card" (`ChatToolGroup.vue:19-20`) is exactly the target language; 12.5px faint rows (`ChatToolCard.vue:91`) work.
5. **Thinking disclosure copy.** "Thinking" → "Thought for 4s" (`ChatThinking.vue:5-9`) is human and short.
6. **The orb as a signature object.** Wireframe-dot ball with state morphing, DPR cap, visibility gating, reduced-motion scaling (`UiOrb.vue:17-19,70-75,80,129`) — the one place where playful motion and multicolor are earned.
7. **Screen-reader and focus basics.** Global `:focus-visible` 2px accent outline (`main.css:145-149`), focus trap/restore in `UiOverlay` (`UiOverlay.vue:10-41`) and `SideDock` (`SideDock.vue:97-117`), roving tabindex in bot bars/menus, explicit aria labels on icon buttons.
8. **Safe-area utilities and touch sizes** are already present where it matters (`main.css:182-185`; `c/[key].vue:619`; `ChatSidePanel.vue:870,922`; 44px rows `ChatSessionList.vue:507`, `min-h-11` buttons).
9. **Empty state tone.** Time-of-day greeting and plain suggestions (`ChatEmptyState.vue:7-16`) beat "How can I help you today?".
10. **Reduce-motion parity.** CSS, MotionConfig, settings toggle, and orb each honor it (`main.css:238-245`; `app.vue:6`; `settings.vue:46-53`; `UiOrb.vue:17,61`).
11. **Responsive side panel plumbing.** Desktop push-padding, mobile full-height pane, keyboard inset for iOS, persisted width and open state (`SideDock.vue:37-39,121-135,149,188`; `c/[key].vue:459`).
12. **Search/selection in the chat list** is functional and keyboard-accessible (`ChatSessionList.vue:450-482,500-550`); the right move is to quiet its visuals, not remove it.

---

## 3. Top 12 enhancements (prioritized by impact vs effort)

Priority = impact / effort. "Screens" names the surfaces that change.

### 1. Collapse mobile chrome to one chat header (and finish the PWA inset pass)
- **Impact/effort:** High / M.
- **Evidence:** `app/layouts/default.vue:18` mounts `ShellTopBar` below `lg`; `ShellTopBar.vue:33-46` renders an `h-14` glass bar (menu, orb + **assistant name**, panel toggle). `app/pages/c/[key].vue:459-500` renders a second `h-12` `border-b` header (chat title, agent switcher hidden on mobile, Saved/badge cluster, context ring, panel toggle hidden `max-lg`, menu). Panel toggle exists in both (`ShellTopBar.vue:43`; `c/[key].vue:488-498`). Tab bar `h-16` (`ShellTabBar.vue:21`).
- **Problem:** On `/c/*` phones and small tablets the user pays 56px + 48px (+ safe area) for two headers that both try to be the "where am I" bar; the title changes identity between rows. On `/` the 64px tab bar plus 56px top bar leaves little canvas above the composer. `nuxt.config.ts:72` declares `display_override: ['window-controls-overlay']` but there is no handling of `env(titlebar-area-*)` anywhere (grep), so desktop PWA window controls may overlap the sidebar/top bar (**inference**; verify on Chrome/Edge PWA).
- **Fix:** On `/c/*` render **one** `h-12` header (below `lg`): leading menu button (opens the existing drawer), chat title truncated, agent avatar+switcher, trailing side-panel toggle and a single overflow menu. Move Saved status, Channel/Routine badges and context % into the overflow or show context only when >60% (quiet chip). Let `ShellTopBar` accept/emit a `chatHeader` variant instead of rendering a full bar above chat; keep the assistant-name bar only on non-chat routes. Reduce non-chat `ShellTopBar` to `h-12`; reduce `ShellTabBar` to `h-14` (56px) and keep 44px hit areas. Replace `pb-3` on the new-chat composer wrapper (`index.vue:223`) with `pb-[max(0.75rem,env(safe-area-inset-bottom))]` so it no longer depends on the tab bar. Add a `@media (display-mode: window-controls-overlay)` safe padding if hardware/desktop PWA testing confirms overlap.
- **Screens:** all mobile routes (`/`, `/c/*`, tab-bar pages, drawer), desktop PWA chrome.

### 2. Make settings and management surfaces quiet lists instead of card stacks
- **Impact/effort:** High / M.
- **Evidence:** `UiSection.vue:9` uppercase 13px heading; `UiCard.vue:8-10` border + `shadow-soft`; 136 `<UiCard>`, 88 `<UiSection>`; `app/pages/settings/voice.vue:290-520` has 10 cards / 5 sections; `about.vue:30-85` 4 stacked card sections; `profile.vue:35-54` wraps a single field in a card; `appearance.vue:39-85` card per toggle group; nav group labels uppercase (`app/pages/settings.vue:63`) and active item is a filled accent pill (`:72`).
- **Problem:** Every settings group is a separate floating box with its own border and shadow; whitespace and type are not allowed to do grouping, so pages read as generic admin dashboards. 332 `border-line` occurrences across the app originate in this same pattern.
- **Fix:** One settings pattern: page on `bg-bg`; sections separated by `32–40px` whitespace; `UiSection` heading becomes sentence-case 14px `font-semibold text-fg` (description 13px `text-muted`), no uppercase/tracking; content shown as simple rows on the page, with a `divide-y divide-line` group only when rows need separation (optional one `bg-surface` 20px-radius container, **no** border, **no** shadow). Remove `shadow-soft` and default border from `UiCard`; relegate `UiCard` to genuinely standalone objects (provider engines, interactive cards, stats). Nav: active `bg-surface-2 text-fg` plus a 2px accent bar or accent text only; group labels 12px `text-faint`, no uppercase.
- **Screens:** all `/settings/*`, `/models`, `/agents`, `/skills`, `/tools`, `/memory`, `/projects`, `/routines`, `/channels`, `/advanced/*` (all consume `UiPage`/`UiSection`/`UiCard`).

### 3. Calm the composer to one flat surface and three primary controls
- **Impact/effort:** High / M.
- **Evidence:** `ChatComposer.vue:238` uses `.glass rounded-[28px] shadow-lift` with `focus-within:shadow-[0_0_0_4px_accent-soft,shadow-lift]`; input is forced to 16px (`:282`); bottom row (`:291-342`) holds Attach (+), Model chip (cpu icon + label + chevron, max-w 42vw, `:297-307`), Agent switcher (avatar + name, `:308-313`), Talk button (audio-lines + label, `:316-326`), VoiceButton, Send/Stop — up to six controls in a row that also has to shed model/Talk while recording (`:299,311,319`).
- **Problem:** The composer is the most-used object on the screen but visually the heaviest (glass blur, 28px radius, lift shadow, 4px focus glow) and its control row looks like a toolbar. On phones the model label competes with the input and the Talk label disappears anyway.
- **Fix:** Use a flat `bg-surface-2` (or `bg-surface`) with 1px `border-line`, `rounded-2xl` (20px), no shadow, no backdrop blur; focus = 1px accent border + 3px accent-soft ring (or 2px outline). Keep input at 16px on touch, 15px on desktop if desired (`text-[16px] sm:text-[15px]`). Bottom row: attach (ghost icon), mic (ghost), Send (solid circle/pill); move model + agent into one quiet 13px label **above** the textarea (e.g. `Auto · Assistant ▾`) that opens the existing model/agent sheets, or into a single "context" button on the right of that row. Move Talk to that menu (or to the mic long-press menu) and keep `/voice` discoverable from settings. Keep attach/mic/send at `h-9`/`size-11` touch targets.
- **Screens:** new chat (`index.vue:224-244`), chat page (`c/[key].vue:627-650`).

### 4. Quiet the Launchpad / empty state to one focal moment
- **Impact/effort:** High / M.
- **Evidence:** `index.vue:205` `dot-grid bg-aura`; `ChatEmptyState.vue:45` 168px orb; `:47-49` 1.9/2.4rem greeting with `text-gradient` period; `index.vue:208-219` 3 bordered utility pills; `ChatEmptyState.vue:55-69` 4 bordered/translucent suggestion pills with per-item spring `delay: 0.2 + i * 0.045`; `ChatTips.vue:18,45-61` rotates a tip for 5s then shows a lightbulb; `DefaultChatCard.vue:13-24` adds an `Entry` badge and marketing line.
- **Problem:** The screen offers 1 orb + 3 utility CTAs + 4 suggestions + composer + rotating tip = six entry points and two animations competing for the same first second. Gradient text and aura flatter the empty state but dilute the "calm companion" feel.
- **Fix:** One greeting block: 96–112px orb (72px avatar for agent chats), 28–32px greeting, one muted line `What's on your mind?` (no gradient period; use `text-fg` or a single accent period). Replace suggestion pills with 3 plain text rows (14px, `->` or no icon, hover `bg-surface-2`) directly above the composer, or let the composer placeholder carry one example. Move "New themed chat / Weekly routine / New project" into one small "Start something" menu (or leave on Launchpad only). Remove `bg-aura` from chat empty states (keep grain only on welcome/login); make Launchpad a normal pinned row (orb 24, "Launchpad", no badge/subtitle) matching chat rows. Show a single static hint under the composer only before the first message, then remove `ChatTips`' timer.
- **Screens:** `/` new chat, empty `/c/*`, agent empty state, sidebar Launchpad, `/c/main`, welcome/login entry surfaces.

### 5. Give the sidebar and chat list a clear hierarchy with fewer bands and outlines
- **Impact/effort:** High / M.
- **Evidence:** `ShellSidebar.vue:75` 284px `border-r bg-surface/60`; bands at `:80-95` brand, `:98-114` new/search, `:115` bots, `:117` list, `:120-148` dock/user; dock is a bordered `rounded-2xl bg-surface-2/40` card plus inner `border-t` (`:122-146`); collapsed 76px rail (`:76`); `ChatSessionList.vue:501` sticky uppercase group heading with gradient background; every row title `font-semibold` (`:532`); preview + time always rendered (`:535-537`); kebab fades in as a `bg-surface-3/90 shadow-soft` circle (`:543`); `DefaultChatCard` is a bordered card (`:13`); hover logic swaps time/kebab (`main.css:251-265`).
- **Problem:** Nine visual treatments (borders, pills, shadows, uppercase headers, badges, hover swaps, dock card) compress a list whose job is "pick a conversation". No weight difference between read and unread titles; search is hidden behind an icon; the bottom dock expands labels on hover, moving things inside a fixed-width column.
- **Fix:** Remove the sidebar's `border-r` (or show only on resize) and let the sidebar share `bg-bg` while main content is `bg-surface` (or vice versa); use one vertical rhythm. Merge the bottom dock into a single flat row of 4 icons + user + settings (no inner card border). Launchpad row: 24px orb + title, same row style as chats. Chat rows: title 14px `font-medium`, unread/active `font-semibold`; preview 12px `text-faint` shown only when active or hovered (CSS) to cut noise; time 12px `tabular-nums` only on hover (already swapped) and kebab rendered as a ghost icon with no fill/shadow until hover; keep 44px row height. Group labels: 12px `font-medium text-faint`, sentence case, no sticky gradient (solid sidebar bg behind when sticky). Search: inline `UiInput` under New chat? At minimum keep icon + `⌘K` hint, or collapse to a single row `New chat` + search icon; don't add more bands. Bot row: make it a compact single-line chip (`Assistant ▾`) opening the existing picker instead of a full avatar strip + tree, or fold it into the new-chat menu.
- **Screens:** desktop sidebar (`ShellSidebar`, `ShellBots`, `ChatSessionList`, `DefaultChatCard`, `ChatSessionRail`), mobile drawer (`ShellTopBar:47-65` reuses `ChatSessionList`).

### 6. Replace the global spring habit with three calm durations and one fade
- **Impact/effort:** Medium-High / S-M.
- **Evidence:** spring durations listed in §1.10: `.press` (`main.css:191-194`), `ShellSidebar.vue:75`, `ShellTabBar.vue:28`, `UiTabs.vue:56`, `UiSegmented.vue:41`, `UiSwitch.vue:28`, `UiDialog.vue:36`, `UiSheet.vue:83`, `UiToaster.vue:40`, `ChatMessageList.vue:180-186`, `ChatEmptyState.vue:28-68`, `welcome.vue:71-76,113`. `animate-fade-up` 45 uses at 0.5s.
- **Problem:** Near every interaction bounces or takes half a second (sidebar width, tab underline, segmented thumb, switch, sheets, page swap, message entrance, empty state stagger). Playful stops reading as playful when it is constant; it also makes the app feel slower than it is.
- **Fix:** Define three durations in `main.css` `@theme`: `--dur-tap: 120ms`, `--dur-quick: 180ms`, `--dur-calm: 280ms`. Use `--ease-out` for entrances/exits, a standard `cubic-bezier(.2,0,0,1)` for hover/color, and spring **only** for press release and sheet/dock translation. Concretely: `.press` 0.45s→0.2s spring / active 80ms; `.pop` 0.42s→0.18s; `.rise` 0.5s→0.24s (max 6px travel); `.page` fade 160ms, no y/spring; sidebar width 500→280ms ease-out; tab pill/underline/segmented thumb 500→180ms ease-out; switch knob 450→220ms; dialog 500→280ms; sheet 550→280ms; toast 500→220ms; message entrance: 160ms opacity (+4px y), no spring; empty-state: one fade-up 280ms with 0/40/80ms stagger max; remove `animate-pulse` on labels and avatars (keep one pulse for live/unread dot); keep orb, shimmer, and reduced-motion rules untouched.
- **Screens:** all screens.

### 7. Unify thinking and tool activity into one quiet line
- **Impact/effort:** Medium / S-M.
- **Evidence:** `ChatThinking.vue:18` pill + hover fill, accent spinning brain `:21`, pulsing label `:22`, dots `:23`, panel `bg-surface-2/40` `:28`; `ChatToolCard.vue:91` `rounded-lg px-1 py-1 text-[12.5px] text-faint` no fill; `ChatToolGroup.vue:44` same; expanded `border-l border-line/60` in both (`ChatToolCard.vue:127`; `ChatToolGroup.vue:64`); live status row `ChatMessageList.vue:235-249` has its own avatar + 14px medium + dots + 13px faint text.
- **Problem:** Thinking, live status, single tool, and tool group each use a different shape, size, and motion; the accent brain + pulse + dots draw more attention than the answer being generated.
- **Fix:** One shared `ChatActivityLine` pattern (or shared classes): 12.5/13px `font-medium text-muted` (not faint for live, faint for completed), 16px icon slot (spinner when running, Lucide icon otherwise), optional one-line summary, chevron; hover = `bg-surface-2/60`; no pill, no pulse on text. Make thinking use the same row: `brain` icon in `text-muted` (accent only on the active spinner/dot), "Thinking" / "Thought for 4s". Expanded detail panel: no rounded inner box for reasoning; use a left hairline + 13px muted prose. When a tool group is live, render one line "Working · 3 steps ▾" instead of separate thinking + tool status. Keep failure indicator (danger icon / "didn't work") — it must remain visible.
- **Screens:** chat transcript assistant turns and live status.

### 8. Rework transcript typography, speaker gutter, and per-message actions
- **Impact/effort:** High / M-L.
- **Evidence:** assistant layout `ChatMessage.vue:245-259` (32px avatar column + 12px gap = 44px left offset); name uses `crewColor` `:254`; markdown 16/1.65 `ChatMarkdown.vue:192`; user bubble 22px radius `ChatMessage.vue:189`; action row 8 icons + metadata always visible on touch `:268-284`, user controls `:190-200`; 13 pixel sizes app-wide.
- **Problem:** Assistant prose starts 44px in from the column edge while the composer does not, so the reading axis wobbles; colored speaker names plus colored avatars plus colored buttons/links add palette noise; every assistant message on mobile ends with a 36px control strip of up to eight icons and tiny model/speed/time text, which makes long conversations feel like an admin console.
- **Fix:** Remove the 44px avatar gutter for the default assistant; either drop avatars from transcript entirely (identity already in header + name on speaker change) or put a 20–24px avatar inline in the speaker row (`showAvatar` only on run start/agent switch). Align prose with composer (`max-w-3xl`, no left offset). Speaker name: 13px `font-medium text-fg` (role 12px `text-faint`); keep crew color on the avatar ring/dot only. Action row: on touch show **Copy + More** (ellipsis opens existing `ChatMessageMenu`/actions sheet); on desktop show on hover/focus. Move `model · tok/s · time` into the More menu or tooltip; keep at most time on user hover. User message: `rounded-2xl` (20px) `rounded-br-md` `bg-surface-2` (or keep surface-3) 16px; remove extra gap. Adopt the 5-step type scale (§4) in `ChatMarkdown` and message components; keep p margins ~0.65em and list marker neutral or accent only on hover.
- **Screens:** chat transcript (assistant/user/notice/error), sidechat bubbles (`SideThreadBubble.vue:10-16`), markdown prose.

### 9. Add a color budget: accent only for action/selection/links; crew color only in avatar dots
- **Impact/effort:** Medium / S-M.
- **Evidence:** accent is used for active nav pills (`ShellSidebar.vue:131`; `settings.vue:72`; `ShellTabBar.vue:28`), unread dots (`ChatSessionList.vue:530`; `ChatSidePanel.vue:590`), every focus ring (`main.css:145-149`), links (`ChatMarkdown.vue:205`), list markers (`:204`), icons (composer `:303,323`; thinking `:21`; tab active `ChatSidePanel.vue:589`), primary button + glow (`UiButton.vue:22`), orb, progress (`UiProgress.vue:20`), selection (`main.css:144`). Per-agent colors are injected inline in transcript, side panel, sidebar, menus (`utils/crew.ts:113`; `ChatMessage.vue:254`; `ChatSidePanel.vue:688`; `ShellBots.vue:119-120`; `ChatAgentSwitcher.vue:134`); model capability badges use success/info/warning/neutral (`ChatModelPicker.vue:69-72`); `text-gradient` period on empty/login (`ChatEmptyState.vue:48`; `login.vue:127`); `bg-aura` on `index.vue:205` and `c/[key].vue:589`.
- **Problem:** Amber appears in so many roles that "active/primary" no longer reads as special; per-agent hues in text fight the amber accent and the warm neutral palette. Semantic tones are used decoratively (badges) as well as for state.
- **Fix:** Write the budget down and enforce it: accent only for (1) primary action/send, (2) active selection indicator, (3) links, (4) focus ring. Replace `bg-accent-soft text-accent` active chrome with `bg-surface-2 text-fg` + 2px accent bar (or accent text only); unread dots can stay accent (one pixel of color). Crew names in text → `text-fg`; keep crew hue on a 6px dot or avatar ring (`UiAgentAvatar` already supports accent ring). Status tones only for real status; capability badges neutral (`bg-surface-2 text-muted`) with icons. Remove `text-gradient` from greeting/login periods (use `text-accent` or fg); drop `bg-aura` from chat empties (keep it on welcome/setup only if desired); `peach`/`periwinkle` live only inside the orb. Remove `shadow-glow` from resting buttons (`UiButton.vue:22`; `UiIconButton.vue:18`), keep brightness/opacity feedback.
- **Screens:** all screens; most visible in chat header, transcript, sidebar, empty states, settings nav, model picker.

### 10. Reduce Canvas/side panel to three tabs and one name
- **Impact/effort:** Medium-High / M-L.
- **Evidence:** five vertical tabs with icon-over-label + counts + accent underline at 11.5px/min-h-12 (`ChatSidePanel.vue:67-73,565-600`); header title is the chat title (`:96,567`); naming across strings "Side panel" (`ShellTopBar.vue:43`; `c/[key].vue:493`), "Chat panel" aria (`SideDock.vue:147,186`), "Canvas" comments/copy (`SideDock.vue:2-3`; `ChatSidePanel.vue:2,96`); legacy tab map (`ChatSidePanel.vue:76`); Overview is a multi-section dashboard (`SideOverview.vue:126-190`); sidechat composer has duplicate status labels (`ChatSidePanel.vue:938-939` "Not saved · ephemeral" + badge "not in history").
- **Problem:** Five equal tabs in a 360–384px column is a navigation strip for a mini-dashboard, not a calm companion. Users must read icons + labels + counts to find "the chat's stuff", while Crew and Plans largely duplicate controls already in Overview's "This chat" section and the page header (agent switcher, project, routines).
- **Fix:** Three tabs max: **Overview** (focus/next/recent + collapsible "This chat" containing agent/mode/project/routines), **Artifacts** (screenshots, GenUI cards, live browser), **Questions** (sidechats). Remove icons from tabs; labels 13px `font-medium`, active `text-fg` with 2px accent underline, inactive `text-muted`, counts 11/12px `text-faint` inline; `min-h-11`. Move Crew/Plans deep-links to small text links inside Overview (nav line already exists at `:740-760`). Keep the existing `LEGACY_TAB` mapping so stored values still resolve. Standardize the name to **"Side panel"** in strings/aria (keep the `id="canvas-dock"` and CSS var names to avoid breaking aria-controls, or update all references together). Simplify sidechat footer to one line (`Saved on this device` or `Synced`), not a label plus a badge. On phones keep full-width pane, 44px close/back targets.
- **Screens:** chat side panel (desktop + mobile), browser pane header, sidechat thread, top-bar/chat-header button labels.

### 11. Replace bespoke block chrome in GenUI with one block system (and cut box-in-box)
- **Impact/effort:** High / M-L.
- **Evidence:** repeated `rounded-2xl border border-line bg-surface-2/50 p-4` on ~25 block types (`ChatGenUi.vue` lines in §1.12); nested cards in comparison `:1061-1069`, kanban `:922-925`, flow `:935`, cards `:757`, links `:832`; `GenTable.vue:29-68` adds outer card + header border + row borders + sticky first column + gradient fade + "Scroll →" pill; block titles are 14px medium inside 12–13px content; `bg-white` embeds `ChatGenUi.vue:1188,1291`; `UiEmpty` uses dot-grid + rounded icon tile + shadow/ring (`UiEmpty.vue:6-11`).
- **Problem:** Every generated block looks like the same card; when two blocks or inner cards nest, the transcript becomes a stack of outlined boxes — the densest "template UI" surface in the product. The blocks compete with the assistant's prose rather than supporting it.
- **Fix:** Adopt one GenUI surface rule: **the block itself is not a card**. Render blocks flat on the transcript (`rounded-2xl bg-surface-2/40 p-3.5` max, no border, no shadow) with one title style (13px `font-medium text-muted`) and content on the 5-step scale (12/14). Use borders only where they carry interaction or data structure: interactive `actions`/`choices`/`cards` links, `GenTable` outer container (keep horizontal scroll and sticky column), code/diff, inputs. Remove nested boxes in comparison/kanban/flow (use `bg-surface/60` rows or hairline dividers). Replace `GenTable` gradient fade + pill with just the pinned first column and a thin scrollbar; keep the scroll hint in an `aria-label` or small `text-faint` caption. Replace `UiEmpty`'s dot-grid tile with a 24px muted icon + 15px semibold title + 13px muted text (no decoration). Frame `bg-white` embeds with `rounded-xl border border-line` and `bg-surface-2` toolbar so the white is intentional in dark mode. Keep all block semantics/actions; restyle through shared classes or one `GenBlockShell` wrapper rather than editing 25 copies ad hoc.
- **Screens:** assistant transcript GenUI blocks, `/ui-preview`, side panel artifact detail, every `UiEmpty` state.

### 12. Standardize icons and radius/shadow idioms (with the type scale applied via tokens)
- **Impact/effort:** Medium / S-M (tokens) + M (migration).
- **Evidence:** icon sizes 3/3.5/4/4.5/5/6/17/18/21/26px across `UiButton.vue:27`, `UiIconButton.vue:16`, `ShellTabBar.vue:29`, `UiEmpty.vue:10`, `ChatComposer.vue:303-340`; tab bar icon 21px vs nav 18px; form controls: `UiInput` `rounded-xl` (`:32`), buttons `rounded-pill` (`UiButton.vue:40`), menus `rounded-2xl` (`UiMenu.vue:67`), sheet `rounded-3xl` (`UiSheet.vue:31-34`), composer 28px (`ChatComposer.vue:238`), user bubble 22px (`ChatMessage.vue:189`); UIZE consistency: all Lucide, but welcome uses emoji (`welcome.vue:16-18`); radii counts in §1.1; shadows `soft`/`lift`/`glow` + ad-hoc ring shadows (`UiInput.vue:33`; `UiTextarea.vue:43`; `UiSelect.vue:26`).
- **Problem:** With 7+ radii and 4+ shadow treatments, visually equivalent controls don't align; icons at 17/18/21px next to 13/14px text feel uneven, and emoji in onboarding contradict the icon system.
- **Fix:** Define and use the 3 radii + 2 shadows in §4; replace `rounded-[28px]`/`rounded-[22px]`/`rounded-3xl` on surfaces with 20px; menus/menu items → 12px; buttons stay `rounded-pill` only for send/chips/icon buttons (or all buttons if preferred — pick one and keep it). Set icon optical sizes: 16 (inline/meta), 18 (buttons/nav), 20 (leading/list/empty), 24 (large empty/feature); use `size-4/size-5` utilities rather than arbitrary px. Icons neutral by default; accent only for active/selected/primary. Replace welcome emoji chips with Lucide icons or plain text. Add type tokens (`--text-display/title/body/ui/meta`) to `@theme` and migrate the 13 arbitrary px sizes in passes (start with chat + settings).
- **Screens:** all screens (component-level tokens first).

*Coverage check:* header/top bar (1), chat list/sidebar (5), composer (3), message bubbles/assistant text (8), tool/thinking (7), Canvas/side panel tabs (10), settings (2), empty states/Launchpad (4), mobile PWA safe areas (1, §1.3), dark/light + color (9, §1.9), iconography (12), motion (6), border/shadow/stripe slop (2, 11, 12), typography (8, 12, §4). GenUI is covered in 11 and §1.12.

---

## 4. Proposed minimal design system sheet

**Named direction:** *Quiet Companion*. **Signature decisions:** (1) the orb is the only multicolor/moving object; (2) assistant prose sits directly on the page, with no bubble/card; (3) warm neutral surfaces + one amber accent used on <5% of pixels; (4) hairline or whitespace separates groups, not nested boxes. **Rejected alternatives:** glass card everywhere, pill toolbar for every action, glow/shadows on resting buttons, gradient/aura washes on chat screens, dashboard-style card grids for settings.

### 4.1 Colors — 8 core roles (+ functional on-accent/status)

| Role | Existing token | Dark value | Light value | Where |
|---|---|---|---|---|
| Canvas | `--c-bg` (`bg-bg`) | `oklch(.185 .009 62)` | `oklch(.972 .010 86)` | app background, sidebar; no gradient |
| Raised surface | `--c-surface` (`bg-surface`) | `oklch(.218 .010 62)` | `oklch(.989 .006 86)` | menus, sheets, dialogs, popovers, main pane if sidebar shares bg |
| Subtle fill | `--c-surface-2` (`bg-surface-2`) | `oklch(.252 .011 62)` | `oklch(.950 .012 84)` | input fills, hover rows, user bubble, quiet blocks |
| Primary text | `--c-fg` (`text-fg`) | `oklch(.948 .022 86)` | `oklch(.245 .014 60)` | headings, prose, titles |
| Secondary text | `--c-muted` (`text-muted`) | `oklch(.765 .020 80)` | `oklch(.455 .016 62)` | subtitles, icons, inactive nav, descriptions |
| Tertiary text | `--c-faint` (`text-faint`) | `oklch(.585 .016 72)` | `oklch(.600 .014 66)` | metadata, timestamps, placeholders, section labels |
| Hairline | `--c-line` (`border-line`) | `oklch(.96 .03 85 / .095)` | `oklch(.30 .03 60 / .10)` | separators and input borders only; use `--c-line-strong` only for hover/invalid-adjacent emphasis |
| Accent | `--c-accent` (`bg-accent`, `text-accent`) | `oklch(.79 .155 58)` | `oklch(.69 .175 46)` | primary action, active indicator, link, focus ring |
| On-accent (functional) | `--c-accent-fg` | `oklch(.22 .035 48)` | `oklch(.985 .012 80)` | text/icons on accent only |
| Status (functional) | `--c-success/warning/danger/info` + `-soft` | existing | existing | real state only (approval, offline, errors, success); not decorative badges |

**Retire from UI surfaces:** `--c-surface-3` as a general card fill (keep only for selected row/thumb, or map to `surface-2` + accent border); `peach`/`periwinkle` outside the orb; `text-gradient`, `bg-gradient`, `bg-aura` on chat/settings (opacity-reduced or welcome-only); `shadow-glow` on resting buttons. **Light-mode note:** `bg` (.972) and `surface` (.989) are very close; after removing borders from cards, either use `bg` for page + `surface` for grouped rows, or widen the gap slightly to maintain grouping without outlines.

### 4.2 Radii — 3

| Role | Token | Value | Maps to | Applies to |
|---|---|---|---|---|
| Control | `--radius-control` | `0.75rem` (12px) | `rounded-xl` | inputs, selects, menu items, small buttons, code blocks, thumbnails, chat code/table |
| Surface | `--radius-surface` | `1.25rem` (20px) | `rounded-2xl` | sheets, dialogs, cards, composer, user bubbles, GenUI blocks, panels |
| Pill | `--radius-pill` | `9999px` | `rounded-pill` | icon buttons, primary buttons, chips, badges, avatars, segmented controls |

Retire as surface choices: `rounded-3xl` (use surface), `rounded-[28px]`, `rounded-[22px]`, `rounded-md/lg` for cards; unify `rounded-full` → `rounded-pill`.

### 4.3 Shadows — 2 (one is an overlay-only lift)

| Role | Token | Definition | Use |
|---|---|---|---|
| Soft | `--shadow-soft` | existing `0 1px 2px` + `0 6px 20px -8px` at lower opacity | segmented/switch thumbs, subtle hover on interactive cards; **not** default on `UiCard` |
| Overlay lift | `--shadow-lift` | existing `0 2px 6px` + `0 24px 48px -16px` at lower opacity | menus, tooltips, sheets, dialogs, toasts, install banner; no border on the same element (pick shadow OR hairline) |

**Focus ring** is not a shadow token: `outline: 2px solid var(--c-accent); outline-offset: 2px` already exists for `:focus-visible` (`main.css:145-149`); inputs use `border-color: var(--c-accent)` + `box-shadow: 0 0 0 3px var(--c-accent-soft)` (replace the 4px ad-hoc ring in `UiInput`/`UiTextarea`/`UiSelect`/composer). Remove `--shadow-glow`.

### 4.4 Type scale — 5 steps

Add `@theme` tokens (Tailwind v4 generates `text-*` utilities) and set base:

| Token | Size / line-height | Weight / tracking | Use |
|---|---|---|---|
| `--text-display` | 32px / 1.1 (`2rem`, mobile 28px) | 600, -0.025em | welcome/login hero, UiPage title desktop |
| `--text-title` | 20px / 1.25 | 600, -0.015em | sheet/dialog titles, page title mobile, empty-state heading (or 28 display), section hero |
| `--text-body` | 16px / 1.6 | 400 | assistant prose, composer input, primary reading text |
| `--text-ui` | 14px / 1.45 | 400/500; active/unread 600 | nav, buttons, list titles, menu rows, labels, form values |
| `--text-meta` | 12px / 1.4 | 400/500 | timestamps, previews, hints, group labels, badges, counts |

- Font families unchanged: `--font-sans` Bricolage Grotesque Variable; `--font-mono` Geist Mono Variable (`main.css:101-102`).
- Headings/titles: `text-fg`, weight 600. Body: `text-fg`; secondary `text-muted`; meta `text-faint`. Do not go below 12px in UI copy (code bars/kbd may use 11px mono).
- **Remove uppercase + letter-spacing from section/nav/group labels** (`UiSection.vue:9`; `settings.vue:63`; `ChatSessionList.vue:501`; `ChatModelPicker.vue:56`); sentence case at 12–14px.
- **Keep 16px minimum on iOS inputs** (`text-[16px]`, or `text-[16px] sm:text-[15px]`) to prevent Safari zoom: currently `ChatComposer.vue:282` is 16px but `UiInput.vue:52` and `UiTextarea.vue:42` are 15px — fix these on touch.
- Migration: replace `text-[10px/10.5/11/11.5/12.5/13/13.5/15/17px]` in components with the five tokens in passes (start with `Ui*`, settings, chat; leave markdown relative `em` sizes alone except body 16/1.6).

### 4.5 Spacing scale

Keep Tailwind's 4px base; standardize roles:

| Role | Value | Existing utility | Use |
|---|---|---|---|
| Inline micro | 4 / 8 px | `gap-1`, `gap-2` | icon + label, chip internals |
| Row padding | 12 px vertical / 12–16 px horizontal | `px-3 py-2`, `px-4 py-3` | list rows, menu items |
| Control/surface padding | 16 px | `p-4` | inputs, blocks, card-less rows |
| Block gap | 16 / 20 px | `gap-4`, `gap-5` | transcript blocks, form fields |
| Section gap | 32–40 px | `gap-8`–`gap-10` | settings sections (replace card separation) |
| Page frame | 16px mobile / 24px desktop; content `max-w-3xl` (48rem) | `px-4 sm:px-6`, `mx-auto max-w-3xl` | chat/settings; `wide` only for grid-heavy gallery/admin |

Keep chat transcript `gap-4` (or 20), sidebar 12–16px inset, panel 16px; avoid new arbitrary `p-3.5`/`px-2.5` unless a component already uses them.

### 4.6 Motion

| Token | Value | Use |
|---|---|---|
| `--dur-tap` | 120ms | press feedback release, hover tint |
| `--dur-quick` | 180ms | popovers, menus, tooltips, tooltip fades, segmented/switch, tabs, messages fade-in |
| `--dur-calm` | 280ms | sheets, dialogs, side panel, sidebar collapse, page route fade |
| `--ease-out` | `cubic-bezier(.22,1,.36,1)` (existing) | entrances/exits, overlays |
| `--ease-standard` | `cubic-bezier(.2,0,0,1)` | hover/color/opacity transitions |
| `--ease-spring` | existing `linear(...)` | **only** press release and sheet/dock slide; shorten to ≤280ms |

Rules: one entrance animation per view; no spring for width/underline/pill/thumb; no pulsing text; keep `prefers-reduced-motion` global rule (`main.css:238-245`) and `MotionConfig`; keep orb as the only continuous loop, and keep its visibility/reduced-motion guards.

---

## 5. Quick wins (≤ 1 day) vs bigger redesigns

### Quick wins (mostly one-file changes, no behavior change)
1. **Single mobile chat header** — hide `ShellTopBar` content on `/c/` or fold `c/[key]` header into it; remove duplicate panel toggle (`default.vue:18`; `ShellTopBar.vue:33-46`; `c/[key].vue:460-500`). *(M, but highest return.)*
2. **Flatten `UiCard` and `UiSection` defaults** — remove `shadow-soft`/border from `UiCard` (`UiCard.vue:8`), sentence-case 14px section headings (`UiSection.vue:9`), remove uppercase settings groups (`settings.vue:63`). This touches 136 cards/88 sections in two files.
3. **Composer surface** — drop `.glass`, `rounded-[28px]`, `shadow-lift` for `bg-surface-2 border border-line rounded-2xl` (`ChatComposer.vue:238`); shrink focus ring to 3px.
4. **Kill gradient accents on chat entry** — `text-gradient` period → `text-accent` (`ChatEmptyState.vue:48`; `login.vue:127`); remove `bg-aura` from chat empties (`index.vue:205`; `c/[key].vue:589`).
5. **Sidebar hierarchy CSS** — chat titles `font-semibold` → `font-medium`, unread semibold (`ChatSessionList.vue:532`); sticky group header no gradient/uppercase (`:501`); kebab no fill/shadow (`:543`); Launchpad no badge/subtitle (`DefaultChatCard.vue:19-22`).
6. **Global motion pass** — durations in `main.css:113-118,191-194,224-236`, sidebar `:75`, tab bar `:28`, `UiTabs.vue:56`, `UiSegmented.vue:41`, `UiSwitch.vue:28`, `UiDialog.vue:36`, `UiSheet.vue:83`, `UiToaster.vue:40`. Remove `animate-pulse` from labels/avatars.
7. **Remove resting `shadow-glow`** from `UiButton.vue:22` / `UiIconButton.vue:18`; keep focus ring and brightness.
8. **Fix segmented thumb contrast** — `UiSegmented.vue:41` `bg-surface` → `bg-surface-3` (dark) or `bg-surface shadow-soft`.
9. **iOS input zoom guard** — `UiInput.vue:52`, `UiTextarea.vue:42`, `UiSelect.vue:25` use `text-[16px] sm:text-[15px]`.
10. **Empty/chip clutter pass** — remove suggestion pill borders (`ChatEmptyState.vue:61`), remove `UiEmpty` dot-grid tile (`UiEmpty.vue:7-11`), hide ChatTips after first message/remove timer (`ChatTips.vue:18,26-41`).
11. **Header metadata tidy** — collapse Saved/badges in chat header (`c/[key].vue:464-473`), hide context ring under 60% (`:475-487`); drop `Entry` badge (`DefaultChatCard.vue:20`).
12. **Icon cleanup** — remove decorative icons from model chip and suggestion rows; replace welcome emoji chips with Lucide or plain text (`welcome.vue:16-18`).

### Bigger redesigns (multi-day)
1. **Token system migration** — add type/radius/shadow/motion tokens to `main.css`; codemod `text-[...]`, radii, and shadows across components; fix light-mode contrast after removing card borders.
2. **Composer IA** — model + agent into one context row/sheet; mobile control reorganization; move Talk; touch vs desktop input sizing; ensure discoverability.
3. **Transcript redesign** — no avatar gutter for default agent, inline speaker line, two-action touch rows, metadata in overflow, unified 16px reading column, sidechat bubbles aligned to same system.
4. **Side panel IA** — 5 tabs → 3 (Overview / Artifacts / Questions), fold Crew/Plans into Overview or deep links, consistent "Side panel" naming (update `aria-controls="canvas-dock"` refs together), simplify Overview's stacked sections.
5. **GenUI block system** — shared non-card shell, flat nested blocks, one table treatment, embed framing, title/body type tokens; retest `/ui-preview` and native/a2ui variants.
6. **Sidebar IA** — merge bots row/dock/Launchpad into fewer bands; decide between full bot strip and compact picker; redesign collapsed rail.
7. **Settings list-first layout** — remove per-section cards in favor of grouped rows + whitespace, consolidate 23 nav items, shorter subtitles.
8. **Motion migration** — replace component-local springs/durations with shared tokens; remove per-message spring; simplified empty-state entrance.

---

## 6. Risks / things NOT to change

- **Do not tone down safety/status chrome.** Connection offline/unauthorized banners (`ShellConnectionBanner.vue:11-35`), approval banner (`ShellApprovalBanner.vue:17-36`), approval sheet (`ChatApprovalSheet.vue:20-30`), error role=alert states (`ChatMessage.vue:215-225`), and danger tone buttons must stay high-contrast and immediately visible. Quieting borders must not hide errors.
- **Keep accessibility mechanics:** `:focus-visible` outline (`main.css:145-149`), 44px touch targets (`min-h-11`, `size-11`), `aria-label`/`aria-expanded`/`aria-controls`, menu roving focus, `UiOverlay`/`SideDock` focus traps and restore, `aria-live` regions, reduced-motion rules, and the early theme script (`nuxt.config.ts:54-57`).
- **Keep 16px composer input and fix (not reduce) other inputs on touch.** Do not lower body prose below 16px or the chat column below `max-w-3xl` (768px); don't squeeze line-height under 1.55. Do not make 44px rows smaller to gain density.
- **Keep unbubbled assistant prose, the orb, and the warm palette.** Removing bubbles or shrinking the orb entirely would erase the product's identity; the goal is to let them be quiet, not absent.
- **Don't remove functional tabs/features while merging Canvas tabs.** Crew, Plans, sidechats, artifacts, browser handoff, and the legacy tab map (`ChatSidePanel.vue:76`) must stay reachable; preserve `id="canvas-dock"`, `data-msg-id` / `data-msg-ids` (`ChatMessageList.vue:181-182`), and `data-testid="browser-handoff"` (`app/pages/ui-preview.vue:61`) or update every reference.
- **Don't break GenUI/A2UI contracts or sanitization.** Restyle blocks without removing block types, actions/choices state locking (`ChatGenUi.vue` answer state), `ChatMarkdown` DOMPurify/sanitization, Shiki highlight, image fallback, table horizontal scroll + expanded table dialog, or the `native`/`a2ui`/`html` renderer switch. Embeds/HTML iframes are intentionally white; frame them rather than remove.
- **Don't remove PWA/offline/safe-area mechanics:** service worker config (`nuxt.config.ts:61-95`), safe-area helpers and insets, `visualViewport` keyboard lift (`SideDock.vue:121-135`), drag/drop and paste attachments, slash/mention keyboard handling, offline outbox.
- **Don't strip labels/hints from icon-only controls** or hide model/agent controls completely on mobile without an obvious replacement; users must still be able to see who answers and switch model. Keep tooltips and `UiIconButton` `label` props.
- **Dark/light:** don't invert default theme; don't diverge light tokens from dark semantics. Verify iOS standalone status bar and WCO (`nuxt.config.ts:38,43,72`) on real hardware before changing manifest/theme-color; `theme-color` runtime switching already exists (`app/plugins/ui.client.ts:4-20`).
- **Performance:** replacing `.glass` with solid surfaces and reducing blur will *improve* paint cost; don't add more `backdrop-filter`, continuous CSS animations, or large `animate-pulse` sets. Keep the orb's visibility/DPR guards (`UiOrb.vue:70-75,129`).
- **Tool failures and approval states must remain visible;** when flattening `ChatToolCard`, preserve failed/error styling (`ChatToolCard.vue:92,98,107-111,129-133`) and `aria-expanded`.
- **Copy:** keep short human strings ("Thought for 4s", "What's on your mind?", "Saved", "Couldn't …"); avoid introducing marketing copy while removing it from Launchpad.

---

## 7. Reference pass and limitations

- **UIZZE API:** reachable (`https://uizze.com/api/search`). Broad queries for minimal AI chat assistants returned web chat workspaces:
  - `AI Chat by TailGrids` — https://uizze.com/apps/9a36c9f3-4198-4839-948e-f76d9006490e (subtitle: "AI chat workspace with tool selectors")
  - `Tailwick Chat` — https://uizze.com/apps/af2cd4c3-9416-43ab-825d-ac7be680ddea (subtitle: "Chat workspace with recent conversations")
  - `Quin` — https://uizze.com/apps/1ae2a9ea-d0dc-44db-b95f-5d7c81c920f1 ("AI assistance for business workflows")
- **Limitation:** the public search returned only app-level metadata + icon URLs; no `Dot`, `Grok`, or `Muse` entries matched, and the API did not provide screen captures I could inspect with the available tools. Therefore no specific layout/visual fact is claimed from UIZZE; the transferable principles above (quiet chrome, one accent, fewer surfaces, sparse motion) are applied from local evidence and the brief, not copied from a reference. If deeper reference evidence is wanted, a later pass should open the UIZZE screen captures in a browser-capable tool and compare one chat-empty-state + one settings screen.
- **Not run:** no local dev server, no browser rendering, no live site/Coolify calls, no code edits beyond creating this report. All claims are from static source inspection; hardware-dependent items (iOS status bar, desktop PWA window-controls-overlay, WebKit blur performance) are explicitly marked or listed as risks to verify.
