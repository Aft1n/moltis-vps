# UI Element & GenUI Audit

Static read-only review of `app/components/ui/**`, `app/components/chat/ChatGenUi.vue` + `chat/gen/**` + `GenTable.vue`, `ChatMessage*/ChatMarkdown/ChatToolGroup`, `app/components/side/**`, settings/shell/domain pages, tokens in `app/assets/css/main.css`. Usage = files / occurrences of `<Name` in `app/**/*.vue`. Contrast computed from OKLCH tokens (WCAG 2.1). **[inference]** marks untested code judgments.

## 1. Inventory

| Element | File | Variants / props | Uses | Notes |
|---|---|---|---|---|
| Button | `ui/UiButton.vue` | solid/soft/ghost/danger; sm/md/lg; icon, iconRight, loading, block, to | 85/427 | Pill; `sm`=36px (`:17`). 154 raw `<button>` remain (89 no `type`). |
| IconButton | `ui/UiIconButton.vue` | icon,label,variant,size,to,active,loading | 39/94 | `sm`=36px (`:15`); ChatMessage forces `!size-8` (32px) 10×. |
| Badge | `ui/UiBadge.vue` | 6 tones; dot,icon | 42/172 | Fixed h-6 pill. Hand-rolled chips duplicate it. |
| Card | `ui/UiCard.vue` | interactive,padded | 39/136 | 2xl/line/surface/shadow-soft; GenUI bypasses with `bg-surface-2/50` (29 copies). |
| ListRow | `ui/UiListItem.vue` | title,subtitle,icon/emoji,to,interactive,active; slots | 11/16 | min-h-14; most real lists (sessions, crew, GenUI) bypass it. |
| Page | `ui/UiPage.vue` | title,subtitle,icon,back,wide,flush; actions/tabs slots | 20/20 | Every route via it or `settings.vue`. |
| Section | `ui/UiSection.vue` | title,description; actions | 31/88 | 13px uppercase faint heading. |
| Sheet | `ui/UiSheet.vue` | open,side,title,description,width; header/footer | 35/53 | No `z`; right→bottom mobile with drag; no `aria-describedby`. |
| Dialog | `ui/UiDialog.vue` | open,title,description,width,z,role | 10/12 | No close button; panel not focusable. |
| Overlay | `ui/UiOverlay.vue` | open,z=50,scrimClass | 4/4 | Teleport, scrim, Escape, trap+restore. |
| Menu | `ui/UiMenu.vue` | items(+divider),align,label; trigger slot | 17/26 | `z-[65]`, fixed w-60; keyboard nav; span trigger, 2 roots. |
| Tooltip | `ui/UiTooltip.vue` | text,side,disabled | 10/19 | `z-[90]`, hover+focus, 250ms. |
| Field | `ui/UiField.vue` | label,hint,error,required | 39/287 | Injects id/describedBy/invalid. |
| Input/Textarea | `ui/UiInput.vue`, `UiTextarea.vue` | icon,clearable,password reveal,size; rows,autoresize,mono | 42/200 | h-11/13 radius-xl; clear/reveal 32px. |
| Select | `ui/UiSelect.vue` | options(label,hint,disabled),placeholder | 23/67 | Native select, h-11 only. |
| Checkbox/Switch | `ui/UiCheckbox.vue`, `UiSwitch.vue` | label,description,disabled | 7/13; 17/42 | Switch button 48×28; label row adds hit area. |
| Slider/Segmented/Tabs | `ui/UiSlider.vue`, `UiSegmented.vue`, `UiTabs.vue` | range; options,size,block; tabs(label,icon,count) | 2/3; 14/21; 10/10 | Segmented sm=32px; radiogroup/tablist keyboard. |
| Empty/Skeleton | `ui/UiEmpty.vue`, `UiSkeleton.vue` | icon,title,text,compact; class | 42/102; 40/83 | Empty/error coverage is broad. |
| Spinner/Dots/Progress/Stat | `ui/UiSpinner.vue`, `UiDots.vue`, `UiProgress.vue`, `UiStat.vue` | size,label; count; value,indeterminate,tone; label,value,hint,trend,icon | 18/20; 6/10; 6/36 | GenUI `stat` is a separate implementation. |
| Avatars | `ui/UiAvatar.vue`, `UiAgentAvatar.vue` | emoji/src/name/size/ring; id/name/size/accent/busy | 6/6; 41 files | DiceBear SVG, initials fallback. |
| Orb/Code/Copy/Kbd | `ui/UiOrb.vue`, `UiCode.vue`, `UiCopy.vue`, `UiKbd.vue` | state,size,hue,level; code,lang,wrap; value,label; slot | 12/13; 13/18; 4/6; 2/2 | Canvas RAF; Copy 32px. |
| Toaster/ConfirmHost | `ui/UiToaster.vue`, `UiConfirmHost.vue` | read composables | 1/1 each | Toaster `z-[80]`; Confirm z=70. |
| ChatGenUi | `chat/ChatGenUi.vue`, `chat/gen/*.vue` (8), `GenTable.vue` | 42 block types; variant native/a2ui | chat + `/ui-preview` | 1345-line monolith; eager sub-components (847 lines) + GenTable. |
| Chat set | `chat/ChatMessage*`, `ChatToolGroup`, `ChatMarkdown`, `ChatToolCard` | roles user/tool/error/notice/assistant | core chat | Markdown has its own markdown-it+DOMPurify+shiki copy, duplicating `utils/markdown.ts`. |
| Side panel | `side/SideDock`, `ChatSidePanel`, `SideCrew`, `SideChatInfo`, `SideSourceGroups`, `overview/*` | tabs, detail views, sidechat, browser pane | chat | Tab bar hand-rolled, not UiTabs; heavy 12px/faint. |
| Settings/shell/domain | `pages/settings/*`, `settings/voice/VoiceRoutingCard`, `shell/Shell*`, `pages/{agents,projects,routines,...}/**` | pages, sheets, cards | broad | Adopt UiPage/UiButton/UiCard, but re-implement cards/chips/rows per page. |

## 2. Inconsistencies & defects

**Radii/type/surfaces.** Radii: xl 144, 2xl 129, 3xl 12, md 44, lg 15; cards alternate 2xl/3xl on sibling surfaces. Arbitrary type sizes: 415× `13px`, 182× `12px`, 78× `15px`, 71× `11px`, 41× `12.5px`, 21× `11.5px`, 12× `10px`, 5× `10.5px` — no scale and plenty of 10–11px metadata. Surface tints drift across `bg-surface-2/40|50|60|70`, plain `surface-2`, `bg-surface/50|60`; GenUI alone repeats `rounded-2xl border border-line bg-surface-2/50 p-4` 29×. Left-border stripes are gone; only indentation rails remain (`ChatToolGroup.vue:64`, `ChatToolCard.vue:127`, `ShellBots.vue:126`, `SideDock.vue:149/188`).

**Hit areas.** Many controls break the 44px rule: UiButton sm 36 (`UiButton.vue:17`), UiIconButton sm 36 (`:15`), UiSegmented sm 32 (`UiSegmented.vue:53`), UiCopy 32 (`UiCopy.vue:21`), UiInput clear/reveal 32 (`UiInput.vue:54,57`), toast dismiss/action ~32 (`UiToaster.vue:28-31`), UiSwitch 28 (`UiSwitch.vue:21`), UiMenu trigger 36. ChatMessage forces 32px on 10 actions (`ChatMessage.vue:195-199,270-277`) and its selection popover buttons are ~26px (`:300-319`). GenUI chips/links/Open/Open-again are 26–36px (`ChatGenUi.vue:830,842,1213,1243,1281`), GenTable expand ~26 (`GenTable.vue:35`), OverviewGaps dismiss 24 (`OverviewGaps.vue:35`).

**Buttons/state.** 154 raw buttons duplicate UiButton (browser toolbar, voice chips, GenUI, session Open, `c/[key].vue:624`). UiButton disabled `to` link still navigates because NuxtLink isn't prevented (`UiButton.vue:34`) **[inference]**. UiIconButton has no `aria-busy`; raw buttons use bare `disabled:opacity-40`. Forms mostly toast errors; inline voice routing actions have no pending state.

**Focus.** Global `:focus-visible` 2px accent (`main.css:112`); inputs/selects replace with ring+shadow consistently. Menus use `focus:bg-surface-3` + `focus:outline-none` (`UiMenu.vue:78`); 19 `focus:outline-none` overrides, some without ring (OverviewFocus, SideOverview, SideCrew). Decorative `<Icon>` lacks `aria-hidden` in ~40 places.

**z-index.** Layers: nav 20–30; SideDock 40/50; Sheet 50; Dialog 60; Menu 65; Confirm 70; Lightbox 75; GenUI expanded table/ChatMessageMenu/Toaster/EphemeralThread 80; selection popover 85; Composer drag overlay/ChatSidePanel browserFull/Tooltip 90. Collisions: toasts (80) hide under browserFull and drag overlay (90) (`UiToaster.vue:14`, `ChatSidePanel.vue:650`, `ChatComposer.vue:352`); **UiSheet has no z prop** (`UiSheet.vue:39`), so sheets over Dialog/Confirm sit below; **Dialogs from browserFull (60<90) are hidden**; tooltip ties with 90 panes; Menu 65 plus two-root attrs lost.

**Contrast (computed).**

| Pair | Dark | Light |
|---|---|---|
| fg / bg | 16.0 | 15.0 |
| muted / bg | 8.8 | 6.7 |
| faint / bg | 4.44 | **3.65** |
| faint / surface-2 | **3.79** | **3.42** |
| accent / bg | 9.1 | **2.73** |
| accent-fg on accent (solid button) | 8.5 | **2.83** |
| warning / bg | 11.8 | **4.03** |
| success / bg | 10.5 | 4.40 |

Light mode fails AA for accent links/active nav, solid accent buttons, warning and faint; dark fails faint-on-surface-2. Soft badge backgrounds inherit the same failures.

**320–390px overflow.** GenUI `kv` dd lacks `min-w-0 break-words` (`ChatGenUi.vue:800`) so long URLs/tokens overflow; same on callout/quote/comparison/summary text. Tree indent `depth*16px` unbounded (`:1089-1093`). Gantt fixed `w-24` label + `w-20` range leaves ~90px bar at 320 (`:1099-1112`). Kanban's `overflow-x-auto` is inert on phones (single-column grid stacks, `:921-929`); stepper/flow/scatter scroll correctly; heatmap fixed 192px fits. ChatMarkdown has `overflow-wrap:anywhere`; GenUI does not inherit it.

**A11y.** UiDialog lacks close button; when footer empty only Escape works (`UiDialog.vue:14-33`). UiSheet omits `aria-describedby` and keyboard alternative to drag handle. UiMenu span trigger has no keyboard entry for non-button custom triggers. GenUI SVGs expose only title as aria-label; heatmap is color-only with `title` tooltips and aria-hidden legend; sessions row only has tiny Open button; 10–11px text is common. Raw `<select>` (`ChatSidePanel.vue:704`) and `<textarea>` (`settings/config.vue:164`) bypass UiField. GenForm is the positive example (labels, errors, keyboard radios). Reduced motion: global CSS neutralises animations; UiOrb slows rather than stops (`UiOrb.vue:76-78`).

## 3. GenUI block review

`safeBlock` (`ChatGenUi.vue:261-276`) coerces collections to arrays, caps all at 40 (series 12). Shared shell `rounded-2xl border border-line bg-surface-2/50 p-4`; tokens only, no hex.

| Block | Quality / mobile / empty-error / interaction |
|---|---|
| stat | Good trend pill/unit/hint; no empty guard. |
| chart | Inline SVG. **`spark` renders the full 120px gridded chart, not a sparkline** (`:696-726`); only first/last labels; no values/tap readout; empty series = blank grid; legend repeats unit per series; aria-label title only; scale recomputed per series. |
| table | Strong (`GenTable.vue`): sticky first col when overflowing, sticky header, wrap, internal x-scroll, fullscreen expand + Escape/focus. Silent 40-row cap (`:9`), ~26px expand button, objects become `[object Object]`. |
| checklist/timeline | Clean, tones/hints; static; no empty state. |
| cards | Payload-only detail sheet + Ask for more (images lightbox). Without `to`, only inner text is clickable; with `to`, 28px info button opens details. Type omits points/links/images though detail supports them. |
| progress | UiProgress; label % unclamped; 0% empty. |
| kv | Simple dl; no break-words; long values overflow. |
| callout | Tone border/icon; readable; unbroken text overflows. |
| gallery | 2-up phone/3-up sm, broken-image link fallback, lightbox. |
| links | Truncated labels; ~34px rows; no card container (visually lighter than peers). |
| actions | Chips send once, picked marker, `@new ` reusable magic; ~36px targets; permanent lock, no per-card reset. |
| choices | Card buttons, one-shot, good aria-pressed; permanent lock. |
| gauge | Correct arc/clamp/aria; fine. |
| donut | Legend + center total; `donutArcs`/`segTotal` recomputed per row (O(n²)); zero total shows 0. |
| heatmap | **Broken >5 weeks**: cells capped at 40 (`:264-269`), ignores `day`/`week` alignment; color-only with `title` tooltips (no mobile/AT); legend aria-hidden. |
| kanban | Phone: vertical stack, scroll inert; object `cards` alias yields empty columns/stringified items (`:271,667,921`); display-only (fine). |
| flow | Layered scroll columns; edges only as truncated text, not arrows; cycles dumped in trailing layer; no empty notice. |
| funnel | Clear bars + conversion %; zero-prev guarded; fixed 20-char labels; empty card. |
| treemap | Squarified algorithm sound; char-width label heuristic overflows; 5-color palette repeats without mapping; no legend/values; empty blank SVG. |
| radar | **`radarPlot` recomputed 4×**; 9.5px labels, no values/tooltips; empty axes draws empty grid. |
| scatter | Axes/ticks/legend; **4× recompute**; no point labels/tap detail; 8.5px ticks; min-w-64 scrolls at 320. |
| waterfall | Clear +/-; **3× recompute**; 8.5px labels; no legend for start/delta/total colors. |
| bullet | Simple, legible; target marker; no aria. |
| tree | Box-drawing indent; depth overflow; 40-row cap; no collapse. |
| stepper | Horizontal scroll, done/current; hints 10.5px; no current-step ARIA; empty card. |
| comparison/summary | Good stacked layout/verdict and quiet bullets; unbroken text wraps poorly. |
| gantt | Numbers or ISO dates; `toISOString` label can be off by a day **[inference]**; fixed widths squeeze bar; invalid tasks dropped silently; empty card. |
| matrix | Fixed quadrants (warning/danger/success) with no quadrant labels; point labels clip right; 9px text. |
| quote | Accent glyph, no stripe; long text overflow. |
| audio | Native controls; **renders nothing when `src` missing**; no load error. |
| diff | Monospace, +/-/@@ colors, max-h-72 scroll; no wrap/copy; no hunk detail. |
| map | OSM iframe + 8s timeout fallback + link; **renders nothing without lat/lon**; sandbox allows scripts+same-origin. |
| embed | https+host allowlist, link-card fallback, timeout. Sandbox lacks `allow-same-origin`/`allow-encrypted-media`, may break some allowed players **[inference]**; URL-less embed renders nothing (`:1216`). |
| sessions | Smart phrase/token match + recent divider, avatars. **Only tiny Open is clickable**; unknown keys look "Untitled" and open possibly missing route; New chat ~20px. |
| browser/handoff | Strong: URL validation, warning/success, Solve/Copy/Menu, resolved persistence, digest hint, focus; buttons 36px. |
| confirm (gen) | Excellent preview, pairs dl, danger/warning, resolved state. |
| draft (gen) | Excellent editable subject/body, copy, send-as-message, char count, honest reload state. |
| form (gen) | Excellent 9 field kinds, empty-select degradation, validation+focus, keyboard radios, star rating, submitted summary. |
| poll (gen) | Excellent single/multi, no send on tap, Vote, keyboard, resolved recap. |
| event (gen) | Excellent timezone-safe dates, range format, ICS download (fold shortcut commented), attendees, map link. |
| product (gen) | Strong safe image+fallback, price, aria rating, link/send. |
| weather (gen) | Strong icon regex mapping, units, 7-day scroll, per-day aria. |
| contact (gen) | Strong validated email/phone/https, mailto/tel, copy (32px). |
| html (opt-in) | Sandboxed `srcdoc`, `bg-white`; off by default; no error shell. |

**8 weakest:** 1) heatmap (40-cell cap, day/week ignored, color-only); 2) chart (`spark` not compact, no values, blank empty, weak aria); 3) kanban (inert phone scroll, object cards lost); 4) matrix (clipped labels, hardcoded quadrant semantics, 9px); 5) radar (4× recompute, tiny labels, no values); 6) flow (text-only edges, truncation, no empty/cycle notice); 7) sessions (tiny Open, non-clickable rows, ghost keys); 8) treemap (overflowing heuristic labels, no legend/AT). Honourable: kv/diff overflow, audio/map missing-data holes, gantt spacing.

**8 strongest:** 1) form (GenForm), 2) confirm, 3) draft, 4) poll, 5) browser handoff, 6) table/GenTable, 7) event, 8) contact. Near-strong: weather, product, timeline, callout.

## 4. Prioritized enhancements (≤15)

Unify to six primitives: **Button** (UiButton + UiIconButton + chip button), **Chip/Badge** (UiBadge + interactive variant), **Card/Surface** (UiCard quiet/inset/elevated), **Sheet/Dialog** (shared overlay + z ladder), **ListRow** (UiListItem), **Field** (UiField + controls).

1. **Token contrast** — `main.css:8-71`: darken light accent (L≈0.56–0.60) so accent text and solid labels pass; darken light warning; raise dark faint (~0.62), lower light faint (~0.50). **S**. AA links/nav/buttons/metadata.
2. **44px touch targets** — `UiButton.vue:17`, `UiIconButton.vue:15`, `UiSegmented.vue:53`, `UiCopy.vue:21`, `UiInput.vue:54-57`, `UiToaster.vue:28-31`, `ChatMessage.vue:195-199,270-277`, `ChatGenUi.vue:1240,1281`, `GenTable.vue:35`, `OverviewGaps.vue:35`: make `sm` 44px tall (or hit padding), drop `!size-8`/mini chips. **S**. Fewer missed taps.
3. **One z ladder + Sheet z** — CSS vars used in `UiOverlay.vue:47-49`, `UiMenu.vue:67`, `UiTooltip.vue:80`, `UiToaster.vue:14`, `ChatLightbox.vue:177`, `ChatSidePanel.vue:650`, `ChatComposer.vue:352`, `ChatGenUi.vue:1333`; add `z` to UiSheet; toasts above fullscreen panes. **S**. No hidden dialogs/toasts.
4. **Unify Button + add Chip primitive** — share Button/IconButton size+variant tables; add `UiChip` (badge geometry, 44px coarse hit, aria-pressed); replace GenUI chips/links/Open, `BrowserToolbar.vue:100-127`, `VoiceRoutingCard.vue:170`, session chips, raw buttons (add `type="button"`). **M**. Consistent press/focus/disabled.
5. **Card/Surface variants** — `UiCard.vue:9-14`: add quiet/inset/compact padding; migrate 29 GenUI card shells and side-overview cards. **M**. One surface scale, less CSS.
6. **Dialog/Sheet polish** — `UiDialog.vue:14-33` close button + focusable panel; `UiSheet.vue:41-57` `aria-describedby`, `z` prop, keyboard close. **S**. Dismissible by keyboard/AT.
7. **UiMenu trigger/attrs** — `UiMenu.vue:61-63`: focusable wrapper for custom triggers, `v-bind="$attrs"`/single root, keep menu usable inside scrolled sheets. **S**. Keyboard + class pass-through.
8. **GenUI missing-data fallback** — `ChatGenUi.vue:1140,1153,1216`: one quiet "no data" branch for audio/map/unknown embed/unknown types. **S**. No silent holes.
9. **Lift/announce collection caps** — `ChatGenUi.vue:264-270`, `GenTable.vue:9`: per-type caps (heatmap ≥7×26 weeks, table 200) + "Showing 40 of N". **S**. No lost heatmap/table data.
10. **Kanban & sessions mobile** — `ChatGenUi.vue:921-929` horizontal snap columns + object `cards` support (`:271,667`); `:1219-1252` make whole row a link, guard missing keys. **S-M**. Works at 320px, no dropped cards.
11. **Chart readability** — `ChatGenUi.vue:696-726`: compact `spark`, first/middle/last labels, tap/focus value readout, empty state, descriptive aria-label; extract chart component. **M**. Readable and accessible charts.
12. **Heatmap clarity** — `ChatGenUi.vue:907-919`: align by `cell.day/week`, per-cell aria-label + hidden table fallback, legend max. **S**. Correct layout, AT usable.
13. **Wrap/tiny-text hardening** — `ChatGenUi.vue:800,1010-1138`: `min-w-0 break-words` on kv/quote/callout/summary/comparison; clamp matrix labels in viewBox; cap tree indent; ≥11px SVG text. **S**. No 320px overflow.
14. **GenUI computed + async split** — hoist `radarPlot/scatterPlot/waterfallPlot/ganttPlot/donutArcs/treemapRects` to `computed`; `defineAsyncComponent` for gen/* and rich blocks; split chart. **M**. Fewer renders, smaller chat bundle.
15. **Rows & form controls** — migrate crew/session/voice rows to ListRow; replace raw select (`ChatSidePanel.vue:704`) and textarea (`settings/config.vue:164`) with UiSelect/UiTextarea inside UiField; use UiTabs in side panel. **M**. Consistent rows, wired a11y.

## 5. Performance notes

- **Eager heavy deps**: `ChatMarkdown.vue:2-3` statically imports markdown-it + DOMPurify; `utils/genui.ts:16` statically imports jsonrepair (could be `await import` only on parse failure at `:226`); `utils/avatar.ts:3-4` statically imports `@dicebear/core` + 5 collections, pulled by UiAgentAvatar (41 files, shell roster). Built output: 792 KB chunk contains DiceBear, 236 KB shiki chunk is lazy (good); other ~770 KB entry chunks unverified **[inference]**. Defer DiceBear styles per picker.
- **ChatGenUi monolith**: 1345 lines eagerly importing 8 `gen/*` components + GenTable, statically imported by ChatMarkdown. Use `defineAsyncComponent` for rare rich cards (event/product/weather/contact/form/poll/draft) and split charts.
- **Render-time recompute**: `radarPlot`/`scatterPlot` called 4×, `waterfallPlot` 3×, `ganttPlot` 4×, `donutArcs`+`segTotal` O(n²) over rows (`ChatGenUi.vue:890-905,977-980,995-998,1040-1043,1101-1110`). `safeBlock` re-copies/slices every collection on each `blocks` change (`:261-276`). Hoist all to `computed`.
- **Markdown streaming**: `ChatMarkdown.vue:114-118` re-runs markdown-it+DOMPurify once per rAF while streaming; shiki only after streaming (`:124-137`). Fine, but the second markdown pipeline duplicates `utils/markdown.ts` and registers global DOMPurify hooks at module load.
- **Animation**: UiOrb draws ≤340 canvas dots per rAF (`UiOrb.vue:46-52,101`), used 12×; pauses offscreen/hidden but slows rather than stops under reduced motion. 44 `animate-fade-up` stagger on list mount. `glass` backdrops (`blur(18px) saturate(1.4)`) in 18 places including fixed bars — mobile GPU cost. UiSegmented/UiTabs/UiSwitch animate width/translate 300–500ms; width animation is layout cost (minor). Global reduced-motion CSS neutralises durations.

### Limits
Static review only; no dev server/browser reflow measured, so 320px claims are CSS-geometry **[inference]** except fixed widths quoted. Contrast is approximate sRGB conversion of OKLCH tokens. Usage counts are `<Component` template occurrences only.
