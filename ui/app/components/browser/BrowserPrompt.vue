<script setup lang="ts">
// Captcha / human-check handoff: the user solves the page below, then tells the agent.
const emit = defineEmits<{ continue: [] }>()
const CONTINUE_MESSAGE = 'I solved it in the browser, continue.'
const { copy } = useClipboard({ copiedDuring: 1600, legacy: true })
const toast = useToast()
async function copyMessage() {
  try {
    await copy(CONTINUE_MESSAGE)
    toast.success('Copied', 'Paste the message into the chat.')
  } catch {
    toast.error('Could not copy')
  }
}
</script>

<template>
  <div class="flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning-soft p-3 sm:flex-row sm:items-center">
    <Icon name="lucide:shield-question" class="size-5 shrink-0 text-warning" aria-hidden="true" />
    <p class="m-0 min-w-0 flex-1 text-[13px] leading-relaxed text-fg">
      This page asks for a human check. Solve it below, then tell me to continue.
    </p>
    <div class="flex flex-wrap gap-2">
      <UiButton size="sm" icon="lucide:copy" @click="copyMessage">Copy continue message</UiButton>
      <UiButton size="sm" variant="solid" icon="lucide:play" @click="emit('continue')">Agent, continue</UiButton>
    </div>
  </div>
</template>
