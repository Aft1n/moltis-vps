<script setup lang="ts">
// Address bar, history, keyboard injection and the agent handoff controls.
const props = defineProps<{
  url: string
  active: boolean
  busy: boolean
}>()
const emit = defineEmits<{
  navigate: [url: string]
  back: []
  reload: []
  type: [text: string]
  key: [key: 'Enter' | 'Tab' | 'Escape' | 'Backspace']
  continue: []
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

const { copy } = useClipboard({ copiedDuring: 1600, legacy: true })
const toast = useToast()
const CONTINUE_MESSAGE = 'I solved it in the browser, continue.'
async function copyContinue() {
  try {
    await copy(CONTINUE_MESSAGE)
    toast.success('Copied', 'Paste the message into the chat.')
  } catch {
    toast.error('Could not copy')
  }
}

const keys = ['Enter', 'Tab', 'Escape', 'Backspace'] as const
const keyLabels: Record<(typeof keys)[number], string> = { Enter: 'Enter', Tab: 'Tab', Escape: 'Esc', Backspace: '⌫' }
const disabled = computed(() => !props.active || props.busy)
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
        class="press rounded-pill border border-line bg-surface-2 px-2.5 py-1 text-[12px] text-muted hover:border-line-strong hover:text-fg disabled:opacity-40"
        :aria-label="`Send ${key} key`"
        :disabled="disabled"
        @click="emit('key', key)"
      >
        {{ keyLabels[key] }}
      </button>
      <span class="flex-1" />
      <UiButton size="sm" icon="lucide:play" :disabled="disabled" @click="emit('continue')">
        Ask the agent to continue
      </UiButton>
    </div>

    <button
      type="button"
      class="press inline-flex w-fit items-center gap-1.5 rounded-pill bg-success-soft px-3 py-1 text-[12px] font-medium text-success hover:brightness-110"
      title="Copy 'I solved it in the browser, continue.'"
      @click="copyContinue"
    >
      <Icon name="lucide:check" class="size-3.5" aria-hidden="true" />
      Done — agent, continue
    </button>
  </div>
</template>
