# UI kit: how to use it (one example per piece)

All `Ui*` components live in `app/components/ui/` and are auto-imported. Icons: lucide only, `icon="lucide:name"`.
Tokens (utilities): `bg-bg bg-surface bg-surface-2 bg-surface-3 text-fg text-muted text-faint border-line border-line-strong
bg-accent text-accent text-accent-fg bg-accent-soft text-{success|warning|danger|info} bg-{tone}-soft rounded-{xl|2xl|3xl|pill}
shadow-{soft|lift|glow} font-sans font-mono`, helpers `.dot-grid .glass .press .shimmer .scroll-y .pt-safe .pb-safe .text-gradient
.bg-gradient .bg-aura`, Vue transitions `fade pop rise`. Never hardcode colours/hex; dark is default, light flips via `html.light`.

Rules: every page root is ONE `<UiPage>` (route transitions need a single root). Loading → `UiSkeleton`, empty → `UiEmpty`,
errors → `UiEmpty` + retry button, failures of actions → `toast.error(title, errMsg(e))`, destructive actions → `useConfirm`.
Forms go in a `UiSheet` (edit/create) with `UiField` around each control; raw JSON/config only inside a "Details"/`UiCode`.

## Page skeleton (copy this)

```vue
<script setup lang="ts">
import { errMsg } from '~/api/shared'
import { useThings } from '~/api/things' // your domain composable from docs/API-MAP.md

const toast = useToast()
const { confirm } = useConfirm()
const { items, loading, error, refresh, create, update, remove } = useThings()

const editing = ref<{ id?: string; name: string; enabled: boolean; kind: string } | null>(null)
const open = computed({ get: () => !!editing.value, set: (v) => { if (!v) editing.value = null } })
const saving = ref(false)
const tab = ref('all')

async function save() {
  if (!editing.value) return
  saving.value = true
  try {
    editing.value.id ? await update(editing.value) : await create(editing.value)
    toast.success('Saved')
    editing.value = null
  } catch (e) {
    toast.error("Couldn't save", errMsg(e))
  } finally {
    saving.value = false
  }
}
async function del(id: string) {
  if (!await confirm({ title: 'Delete this?', text: "This can't be undone.", confirmLabel: 'Delete', danger: true })) return
  try { await remove(id) } catch (e) { toast.error("Couldn't delete", errMsg(e)) }
}
</script>

<template>
  <UiPage title="Things" subtitle="One friendly sentence about this page" icon="lucide:sparkles">
    <template #actions>
      <UiButton variant="solid" icon="lucide:plus" @click="editing = { name: '', enabled: true, kind: 'a' }">New</UiButton>
    </template>
    <template #tabs>
      <UiTabs v-model="tab" :tabs="[{ value: 'all', label: 'All', count: items.length }, { value: 'on', label: 'Active' }]" />
    </template>

    <div v-if="loading && !items.length" class="flex flex-col gap-3">
      <UiSkeleton v-for="i in 4" :key="i" class="h-16" />
    </div>
    <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>
    <UiEmpty v-else-if="!items.length" icon="lucide:sparkles" title="Nothing yet" text="Tell the user what this is and why they'd want one.">
      <template #action><UiButton variant="solid" icon="lucide:plus" @click="editing = { name: '', enabled: true, kind: 'a' }">Create one</UiButton></template>
    </UiEmpty>

    <UiSection v-else title="Yours" description="Optional helper line">
      <template #actions><UiIconButton icon="lucide:refresh-cw" label="Refresh" size="sm" @click="refresh()" /></template>
      <UiCard :padded="false" class="divide-y divide-line">
        <UiListItem v-for="t in items" :key="t.id" :title="t.name" :subtitle="t.kind" icon="lucide:box" interactive @click="editing = { ...t }">
          <template #trailing>
            <UiBadge :tone="t.enabled ? 'success' : 'neutral'" dot>{{ t.enabled ? 'On' : 'Off' }}</UiBadge>
            <UiMenu :items="[{ label: 'Edit', icon: 'lucide:pencil', onSelect: () => (editing = { ...t }) }, 'divider', { label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => del(t.id) }]" />
          </template>
        </UiListItem>
      </UiCard>
    </UiSection>

    <UiSheet v-model:open="open" :title="editing?.id ? 'Edit thing' : 'New thing'" description="Short explanation.">
      <form v-if="editing" id="thing-form" class="flex flex-col gap-4" @submit.prevent="save">
        <UiField label="Name" hint="What you'll see in lists" required>
          <UiInput v-model="editing.name" placeholder="e.g. Morning digest" autofocus />
        </UiField>
        <UiField label="Kind">
          <UiSelect v-model="editing.kind" :options="[{ value: 'a', label: 'Type A', hint: 'fast' }, { value: 'b', label: 'Type B' }]" />
        </UiField>
        <UiSwitch v-model="editing.enabled" label="Active" description="Turn off to pause without deleting" />
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="editing = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="thing-form" :loading="saving">Save</UiButton>
      </template>
    </UiSheet>
  </UiPage>
</template>
```

## Layout & containers

| Component | Example |
|---|---|
| `UiPage` (`title subtitle icon back wide flush`; slots default/actions/tabs) | `<UiPage title="Crew" back="/settings" wide>…</UiPage>` (`wide` = max-w-6xl for grids) |
| `UiSection` (`title description`; slots default/actions) | `<UiSection title="Voice" description="How I sound">…</UiSection>` |
| `UiCard` (`interactive padded=true`) | `<UiCard interactive @click="open(x)">…</UiCard>`; lists: `<UiCard :padded="false" class="divide-y divide-line">` |
| `UiListItem` (`title subtitle icon emoji to interactive active`; slots leading/trailing/default) | `<UiListItem title="Telegram" subtitle="Connected" emoji="✈️" to="/channels/telegram" />` (trailing slot clicks don't trigger the row) |
| `UiSheet` (`v-model:open side=right|left|bottom title description width`; slots default/header/footer) | right on desktop, draggable bottom sheet on phones (`side="left"` stays a drawer) |
| `UiDialog` (`v-model:open title description width`; slots default/footer) | small confirmations/forms: `<UiDialog v-model:open="o" title="Rename">…</UiDialog>` |
| `SideDock` (`ref` → `show(question?)`, `v-model:open`; props `messages sessionKey status`) | the chat's Canvas: a 28px right-edge handle opens a 384px drawer (`moltis:canvas-open`); under 768px the header opens a full-height bottom sheet. One chronological stream (Artifact / Source / Sidechat rows) plus device-local sidechats you can step into; a `browser` handoff swaps in the live browser pane, and a Chat info panel (`SideChatInfo.vue`) holds sources by domain, media, project and recurring tasks/reminders. Raw tool steps sit behind a Details disclosure; `/btw` calls `show(q)`. |

## Controls (all `v-model`; put inside `UiField` for label/hint/error + a11y wiring)

```vue
<UiField label="API key" hint="Starts with sk-" :error="err">
  <UiInput v-model="key" type="password" icon="lucide:key-round" clearable />
</UiField>
<UiField label="Prompt"><UiTextarea v-model="prompt" :rows="4" autoresize mono /></UiField>
<UiField label="Provider"><UiSelect v-model="p" placeholder="Choose…" :options="[{ value: 'openai', label: 'OpenAI', hint: 'cloud' }]" /></UiField>
<UiSwitch v-model="on" label="Notifications" description="Ping me when replies land" />
<UiCheckbox v-model="agree" label="Also delete files" />
<UiField label="Temperature"><UiSlider v-model="t" :min="0" :max="2" :step="0.1" show-value /></UiField>
<UiSegmented v-model="mode" :options="[{ value: 'day', label: 'Daily', icon: 'lucide:sun' }, { value: 'week', label: 'Weekly' }]" block />
<UiTabs v-model="tab" :tabs="[{ value: 'a', label: 'Overview', icon: 'lucide:eye' }, { value: 'b', label: 'Logs', count: 3 }]" />
```

## Buttons & menus

```vue
<UiButton variant="solid" icon="lucide:plus" :loading="saving" @click="add">Add</UiButton>   <!-- solid|soft(default)|ghost|danger, size sm|md|lg, block, to="/route", icon-right -->
<UiIconButton icon="lucide:trash-2" label="Delete" variant="danger" size="sm" @click="del" />  <!-- label is required (aria) -->
<UiMenu :items="[{ label: 'Edit', icon: 'lucide:pencil', onSelect: edit }, 'divider', { label: 'Delete', danger: true, onSelect: del }]" />
<UiMenu :items="items"><template #trigger><UiButton icon-right="lucide:chevron-down">More</UiButton></template></UiMenu>
<UiTooltip text="Copies to clipboard"><UiIconButton icon="lucide:copy" label="Copy" /></UiTooltip>
```

## Display & feedback

```vue
<UiBadge tone="success" dot>Running</UiBadge>   <!-- neutral|accent|success|warning|danger|info, icon="lucide:x" -->
<UiAvatar emoji="🦊" :size="44" ring />  <UiAvatar name="Ada Lovelace" />  <UiAvatar src="/x.png" name="X" />
<UiEmpty icon="lucide:brain" title="No memories yet" text="I'll remember things as we talk."><template #action>…</template></UiEmpty>
<UiSkeleton class="h-16 w-full" />   <UiSpinner :size="16" />   <UiDots />
<UiKbd>⌘K</UiKbd>   <UiCode :code="json" lang="json" wrap max-height="20rem" />   <UiCopy :value="token" />
<UiProgress :value="42" />  <UiProgress indeterminate />  <UiProgress :value="90" tone="danger" />
<UiStat label="Tokens today" value="12.4k" hint="vs yesterday" :trend="8" icon="lucide:activity" />
<UiOrb state="thinking" :size="96" :hue="30" />   <!-- idle|thinking|speaking|listening|error|sleep; level 0..1 for voice -->
```

## Composables

```ts
const toast = useToast()
toast.success('Saved'); toast.error("Couldn't save", errMsg(e)); toast.info('Heads up')
toast.push({ title: 'Undo?', text: 'Chat archived', tone: 'neutral', duration: 6000, action: { label: 'Undo', onSelect: undo } })

const { confirm } = useConfirm()
if (await confirm({ title: 'Delete skill?', text: 'Gone for good.', confirmLabel: 'Delete', danger: true })) …

const { mode, resolved, cycle } = useTheme()        // mode: 'dark'|'light'|'system' (persisted)
const push = usePush()                               // { supported, subscribed, permission, busy, enable(), disable(), refresh() }
const install = useInstall()                         // { canInstall, installed, isIOS, install(), dismiss() }
```
