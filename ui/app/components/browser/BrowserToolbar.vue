<script setup lang="ts">
// Compact single-row browser chrome: history, address bar, live-tab switcher,
// viewport presets and the fullscreen toggle.
import type { BrowserPage } from '~/composables/useBrowserControl'
import { VIEWPORT_PRESETS } from '~/utils/browser'

const props = defineProps<{
  url: string
  title?: string
  active: boolean
  busy?: boolean
  pages: BrowserPage[]
  targetId?: string
  viewport?: string
  fullscreen?: boolean
}>()
const emit = defineEmits<{
  navigate: [url: string]
  back: []
  forward: []
  reload: []
  'select-tab': [id: string]
  'refresh-pages': []
  viewport: [preset: string]
  'toggle-fullscreen': []
}>()

const draft = ref(props.url)
const editing = ref(false)
watch(() => props.url, (value) => {
  if (!editing.value) draft.value = value
})

function go() {
  editing.value = false
  if (draft.value.trim()) emit('navigate', draft.value)
}

function onTab(e: Event) {
  const id = (e.target as HTMLSelectElement).value
  if (id) emit('select-tab', id)
}

function onViewport(e: Event) {
  emit('viewport', (e.target as HTMLSelectElement).value)
}

const tabOptions = computed(() => {
  const list = props.pages.map((p) => ({ id: p.id, label: p.title || p.url || 'Tab' }))
  if (props.targetId && !list.some((p) => p.id === props.targetId)) {
    list.unshift({ id: props.targetId, label: props.title || props.url || 'Current tab' })
  }
  return list
})
</script>

<template>
  <div class="flex min-w-0 flex-1 items-center gap-1">
    <form class="flex min-w-0 flex-1 items-center gap-1" @submit.prevent="go">
      <button
        type="button"
        class="press grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-40"
        aria-label="Go back"
        :disabled="!active"
        @click="emit('back')"
      >
        <Icon name="lucide:arrow-left" class="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="press hidden size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-40 sm:grid"
        aria-label="Go forward"
        :disabled="!active"
        @click="emit('forward')"
      >
        <Icon name="lucide:arrow-right" class="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="press grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-40"
        aria-label="Reload page"
        :disabled="!active"
        @click="emit('reload')"
      >
        <Icon name="lucide:rotate-cw" class="size-4" aria-hidden="true" />
      </button>
      <input
        v-model="draft"
        type="text"
        inputmode="url"
        autocomplete="off"
        spellcheck="false"
        aria-label="Page address"
        :title="title || url"
        placeholder="https://example.com"
        class="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface-2/70 px-2.5 text-[12.5px] text-fg placeholder:text-faint focus:border-accent focus:bg-surface focus:outline-none"
        @focus="editing = true"
        @blur="editing = false"
      >
      <button
        type="submit"
        class="press h-8 shrink-0 rounded-lg border border-line bg-surface-2 px-2.5 text-[12px] font-medium text-fg hover:bg-surface-3 disabled:opacity-40"
        :disabled="!active"
      >
        Go
      </button>
    </form>

    <select
      :value="targetId || ''"
      aria-label="Browser tab"
      class="h-8 min-w-0 max-w-[8.5rem] shrink cursor-pointer truncate rounded-lg border border-line bg-surface-2 px-1.5 text-[12px] text-muted focus:border-accent focus:outline-none"
      @focus="emit('refresh-pages')"
      @mousedown="emit('refresh-pages')"
      @change="onTab"
    >
      <option v-if="!tabOptions.length" value="" disabled>No tabs</option>
      <option v-for="p in tabOptions" :key="p.id" :value="p.id">{{ p.label }}</option>
    </select>

    <select
      :value="viewport || ''"
      aria-label="Viewport size"
      class="h-8 max-w-[5.75rem] shrink-0 cursor-pointer rounded-lg border border-line bg-surface-2 px-1.5 text-[12px] text-muted focus:border-accent focus:outline-none"
      @change="onViewport"
    >
      <option value="" disabled>Viewport</option>
      <option v-for="p in VIEWPORT_PRESETS" :key="p.value" :value="p.value">{{ p.label }}</option>
    </select>

    <button
      type="button"
      class="press grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg"
      :aria-label="fullscreen ? 'Exit fullscreen' : 'Fullscreen'"
      :title="fullscreen ? 'Exit fullscreen' : 'Fullscreen'"
      @click="emit('toggle-fullscreen')"
    >
      <Icon :name="fullscreen ? 'lucide:minimize-2' : 'lucide:maximize-2'" class="size-4" aria-hidden="true" />
    </button>
  </div>
</template>
