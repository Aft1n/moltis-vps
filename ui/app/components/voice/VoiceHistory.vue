<script setup lang="ts">
import type { ChatMessage } from '~/api/chat'

// Read-only transcript: nothing here can send, retry or fork, so a tap never surprises you.
const props = defineProps<{
  messages: ChatMessage[]
  sessionKey: string
}>()
const open = defineModel<boolean>('open', { default: false })

// Conversation only: no reasoning, no tool steps, no live stream.
const visible = computed(() => props.messages.filter((m) => m.role !== 'tool'))

const chatPath = computed(() => `/c/${encodeURIComponent(props.sessionKey)}`)
const roleLabel = (msg: ChatMessage) => ({ user: 'You', assistant: 'Agent', error: 'Error', notice: 'Note' }[msg.role as 'user' | 'assistant' | 'error' | 'notice'] || 'Agent')
</script>

<template>
  <UiSheet v-model:open="open" side="right" :width="'30rem'" title="History" description="The whole conversation — no thinking or tool steps.">
    <div v-if="!visible.length" class="py-10">
      <UiEmpty icon="lucide:message-circle" title="Nothing said yet" text="Talk to me and the transcript shows up here." />
    </div>

    <article v-else class="flex flex-col gap-4 pb-2">
      <div v-for="m in visible" :key="m.id" class="flex flex-col gap-1.5" :class="m.role === 'user' ? 'items-end' : 'items-start'">
        <span class="px-1 text-[11px] font-medium tracking-wide text-faint uppercase">{{ roleLabel(m) }}</span>
        <div
          :class="[
            'max-w-[92%] rounded-2xl border px-3.5 py-2.5 text-[14px] leading-relaxed',
            m.role === 'user' ? 'border-accent/20 bg-accent-soft' : m.role === 'error' ? 'border-danger/30 bg-danger-soft text-danger' : 'border-line bg-surface-2/60',
          ]"
        >
          <ChatMarkdown v-if="m.role === 'assistant'" :text="m.text" />
          <p v-else class="whitespace-pre-wrap">{{ m.text }}</p>
          <p v-if="m.audio" class="mt-1.5 flex items-center gap-1.5 text-[12px] text-faint">
            <Icon name="lucide:audio-lines" class="size-3.5" aria-hidden="true" />Spoken
          </p>
        </div>
      </div>
    </article>

    <template #footer>
      <UiButton variant="ghost" @click="open = false">Close</UiButton>
      <UiButton variant="solid" icon="lucide:message-circle" :to="chatPath">Open in chat</UiButton>
    </template>
  </UiSheet>
</template>

<style scoped>
details[open] .chev { transform: rotate(180deg); }
</style>
