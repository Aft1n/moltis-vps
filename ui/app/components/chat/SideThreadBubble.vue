<script setup lang="ts">
// One sidechat bubble. Assistant text goes through the same ChatMarkdown renderer as the
// main transcript, so partial ```ui fences stay hidden behind "Preparing visuals…" and a
// finished card is parsed — never raw JSON or backticks.
const props = defineProps<{ role: 'user' | 'assistant'; text: string; streaming?: boolean }>()
const emit = defineEmits<{ image: [url: string, all?: { url: string; name?: string }[]] }>()
</script>

<template>
  <div
    :class="[
      'max-w-[92%] rounded-2xl px-3 py-2 text-[13.5px] leading-relaxed',
      role === 'user'
        ? 'self-end rounded-br-md border border-accent/20 bg-accent-soft/60 text-fg whitespace-pre-wrap'
        : 'self-start rounded-bl-md border border-line bg-surface-2/60 text-muted',
    ]"
  >
    <ChatMarkdown v-if="role === 'assistant'" :text="text" :streaming="streaming" class="side-md" @image="(u, all) => emit('image', u, all)" />
    <span v-else>{{ text }}</span>
  </div>
</template>

<style scoped>
.side-md :deep(.md) { font-size: 13.5px; line-height: 1.55; }
.side-md :deep(.md p) { margin: 0.35em 0; }
.side-md :deep(.md ul), .side-md :deep(.md ol) { margin: 0.35em 0; padding-left: 1.15em; }
</style>
