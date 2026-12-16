# UI kit spec (implemented by the shell agent in `app/components/ui/`, consumed by all pages)

All components are auto-imported by Nuxt (`app/components/ui/UiButton.vue` -> `<UiButton>`). Icons are lucide names with
the `lucide:` prefix (`icon="lucide:plus"`). Pass-through attrs/classes must work.

## Design tokens (Tailwind v4 `@theme` in `app/assets/css/main.css`) - use these utility names
Colours (CSS vars flip for light/dark; dark is default): `bg-bg`, `bg-surface`, `bg-surface-2`, `bg-surface-3`, `text-fg`,
`text-muted`, `text-faint`, `border-line` (use `border border-line`), `bg-accent`, `text-accent-fg`, `text-accent`,
`bg-accent-soft`, plus tones `success|warning|danger|info` each as `text-<tone>` / `bg-<tone>-soft`.
Radius: `rounded-xl|2xl|3xl|pill`. Shadows: `shadow-soft`, `shadow-lift`, `shadow-glow`. Fonts: `font-sans` (Bricolage), `font-mono`.
Utilities: `.dot-grid` (subtle dotted background), `.glass` (blurred translucent surface), `.pb-safe`, `.pt-safe`, `.scroll-y`
(overscroll-contained scroll area), `.press` (spring scale-on-tap), `.shimmer`.

## Components (props -> behaviour)
- `UiPage` props `title?, subtitle?, icon?, back? (route to go back to), wide?`; slots `default`, `actions`, `tabs`. Provides the
  scroll container, padded max-width content, animated title and enter transition. Every routed page uses it.
- `UiSection` props `title?, description?`; groups content with a heading. `UiCard` props `interactive?, padded?`; slot default.
- `UiButton` props `variant: 'solid'|'soft'|'ghost'|'danger' (default soft)`, `size: 'sm'|'md'|'lg'`, `icon?`, `iconRight?`,
  `loading?`, `block?`, `to?` (renders NuxtLink). `UiIconButton` props `icon, label (aria), variant?, size?`.
- `UiInput` (`v-model`, `type, placeholder, icon?, clearable?, disabled?`), `UiTextarea` (`v-model, rows, autoresize?`),
  `UiSelect` (`v-model`, `options: {value,label,hint?}[]`, `placeholder?`), `UiSwitch` (`v-model`, `label?`),
  `UiCheckbox`, `UiSlider` (`v-model, min, max, step`), `UiField` (`label, hint?, error?`; wraps any control),
  `UiSegmented` (`v-model`, `options: {value,label,icon?}[]`), `UiTabs` (`v-model`, `tabs: {value,label,icon?,count?}[]`).
- `UiSheet` (`v-model:open`, `side: 'right'|'bottom'|'left' (default right; bottom on mobile = draggable bottom sheet)`, `title?`,
  slots `default`, `footer`), `UiDialog` (`v-model:open`, `title?`, `description?`, slots `default`, `footer`),
  `UiMenu` (`items: {label, icon?, danger?, onSelect}[]`, slot `trigger`), `UiTooltip`.
- `UiBadge` (`tone: 'neutral'|'accent'|'success'|'warning'|'danger'|'info'`), `UiAvatar` (`emoji?|src?|name?`, `size`, `ring?`),
  `UiEmpty` (`icon?, title, text?`; slot `action`), `UiSkeleton` (`class` for size), `UiSpinner`, `UiListItem`
  (`title, subtitle?, icon?|emoji?`, slots `leading, trailing, default`, `to?`, `interactive?`), `UiKbd`, `UiCode` (monospace block with copy),
  `UiCopy` (`value`: icon button that copies), `UiProgress` (`value 0-100 | indeterminate`), `UiStat` (`label, value, hint?, trend?`).
- `UiOrb` props `state: 'idle'|'thinking'|'speaking'|'listening'|'error'|'sleep'`, `size: number px (default 64)`, `hue?`: the signature
  animated avatar made of dots (breathing when idle, swirling when thinking, pulsing waves when speaking/listening). Cheap (CSS/SVG/canvas, 60fps).
- `UiDots` (`count?`) three bouncing dots typing indicator.
- Composables: `useToast()` -> `{ push({title, text?, tone?, duration?}), success(t), error(t) }`; `useConfirm()` ->
  `confirm({title, text?, confirmLabel?, danger?}): Promise<boolean>`; `useTheme()` -> `{ mode: Ref<'dark'|'light'|'system'>, resolved }`.

## GenUI rich blocks (data-only, 2026-12)

`ChatGenUi` renders 12 additional JSON-only blocks for common personal-assistant replies:
`code`, `terminal`, `test-results`, `sources`, `place`, `offers`, `recipe`, `itinerary`,
`receipt`, `files`, `before-after`, `flashcards`. They complement the existing 45 blocks;
`plan`/`task` (covered by `checklist`/`stepper`), suggestions (covered by `actions`/`choices`),
web preview (covered by `embed`) and commit (covered by `diff` + `files`) were deliberately skipped.

- Validation and URL/media sanitising live in `app/utils/genui.ts` (`KNOWN`, `sanitizeGen`,
  `hasVisibleContent`); renderers live in `app/components/chat/gen/Gen*.vue` and use the existing
  design tokens and UI primitives only. No new dependency was added.
- Line length is capped (`code` 12k, `terminal` output 12k, etc.), collections are capped
  (sources/offers/files 12, test cases 40, flashcards 30), and URLs are http(s) or
  `/api/sessions/<key>/media/<file>` only.
- Samples for `/ui-preview` live in `app/utils/genui-samples.ts`; validator/sanitizer tests are in
  `app/utils/genui.test.ts` (`npm run test:genui`).
