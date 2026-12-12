<script setup lang="ts">
// Address bar, history, keyboard injection and the agent handoff controls.
const props = defineProps<{
  url: string
  active: boolean
  busy: boolean
  sending?: boolean
  /** Screenshot shown at actual size instead of fitted to the pane width. */
  fit?: boolean
}>()
const emit = defineEmits<{
  navigate: [url: string]
  back: []
  reload: []
  type: [text: string]
  key: [key: 'Enter' | 'Tab' | 'Escape' | 'Backspace']
  scroll: [y: number]
  'toggle-fit': []
  continue: []
  done: []
}>()

const draft = ref(props.url)
const typing = ref('')
const editing = ref(false)
watch(() => props.url, (value) => {
  if (!editing.value) draft.value = value
})

function go() {
  editing.value = false
  if (draft.value.trim()) emit('navigate', draft.value)
}

function send() {
  const text = typing.value
  if (!text) return
  typing.value = ''
  emit('type', text)
}

const keys = ['Enter', 'Tab', 'Escape', 'Backspace'] as const
const keyLabels: Record<(typeof keys)[number], string> = { Enter: 'Enter', Tab: 'Tab', Escape: 'Esc', Backspace: '⌫' }
const disabled = computed(() => !props.active || props.busy || props.sending)
</script>

<template>
  <div class="flex flex-col gap-2">
    <form class="flex min-w-0 items-center gap-1.5" @submit.prevent="go">
      <button
        type="button"
        class="press grid size-9 shrink-0 place-items-center rounded-pill text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-40"
        aria-label="Go back"
        :disabled="disabled"
        @click="emit('back')"
      >
        <Icon name="lucide:arrow-left" class="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="press grid size-9 shrink-0 place-items-center rounded-pill text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-40"
        aria-label="Reload page"
        :disabled="disabled"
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
        placeholder="https://example.com"
        class="min-w-0 flex-1 rounded-xl border border-line bg-surface-2/70 px-3 py-1.5 text-[13px] text-fg placeholder:text-faint focus:border-accent focus:bg-surface focus:outline-none"
        @focus="editing = true"
        @blur="editing = false"
      >
      <UiButton type="submit" size="sm" :disabled="disabled">Go</UiButton>
    </form>

    <form class="flex min-w-0 items-center gap-1.5" @submit.prevent="send">
      <input
        v-model="typing"
        type="text"
        autocomplete="off"
        aria-label="Text to type into the page"
        placeholder="Type into the page"
        class="min-w-0 flex-1 rounded-xl border border-line bg-surface-2/70 px-3 py-1.5 text-[13px] text-fg placeholder:text-faint focus:border-accent focus:bg-surface focus:outline-none"
      >
      <UiButton type="submit" size="sm" icon="lucide:corner-down-left" :disabled="disabled || !typing">Send</UiButton>
    </form>

    <div class="flex flex-wrap items-center gap-1.5">
      <button
        v-for="key in keys"
        :key="key"
        type="button"
        class="press rounded-pill border border-line bg-surface-2 px-2.5 py-1 text-[13px] text-muted sm:text-[12px] hover:border-line-strong hover:text-fg disabled:opacity-40"
        :aria-label="`Send ${key} key`"
        :disabled="disabled"
        @click="emit('key', key)"
      >
        {{ keyLabels[key] }}
      </button>
      <button
        type="button"
        class="press rounded-pill border border-line bg-surface-2 px-2.5 py-1 text-[13px] text-muted sm:text-[12px] hover:border-line-strong hover:text-fg disabled:opacity-40"
        aria-label="Scroll up one screen"
        :disabled="disabled"
        @click="emit('scroll', -600)"
      >
        Up
      </button>
      <button
        type="button"
        class="press rounded-pill border border-line bg-surface-2 px-2.5 py-1 text-[13px] text-muted sm:text-[12px] hover:border-line-strong hover:text-fg disabled:opacity-40"
        aria-label="Scroll down one screen"
        :disabled="disabled"
        @click="emit('scroll', 600)"
      >
        Down
      </button>
      <button
        type="button"
        class="press rounded-pill border border-line bg-surface-2 px-2.5 py-1 text-[13px] text-muted sm:text-[12px] hover:border-line-strong hover:text-fg disabled:opacity-40"
        :aria-label="fit ? 'Show the page at actual size' : 'Zoom the page to fit'"
        :aria-pressed="!fit"
        :disabled="disabled"
        @click="emit('toggle-fit')"
      >
        {{ fit ? '1:1' : 'Fit' }}
      </button>
      <span class="flex-1" />
      <UiButton size="sm" icon="lucide:play" :disabled="disabled" @click="emit('continue')">
        Ask the agent to continue
      </UiButton>
    </div>

    <UiButton
      size="sm"
      variant="solid"
      icon="lucide:send"
      :loading="props.sending"
      :disabled="disabled"
      @click="emit('done')"
    >
      Done — send page to chat
    </UiButton>
  </div>
</template>
