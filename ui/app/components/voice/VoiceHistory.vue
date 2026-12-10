<script setup lang="ts">
import type { ChatMessage } from '~/api/chat'

// Read-only transcript: nothing here can send, retry or fork, so a tap never surprises you.
const props = defineProps<{
  messages: ChatMessage[]
  sessionKey: string
}>()
const open = defineModel<boolean>('open', { default: false })

interface ToolRun { kind: 'tools'; id: string; msgs: ChatMessage[] }

// Fold every run of tool steps into one disclosure; the prose stays visible.
const blocks = computed<Array<{ kind: 'msg'; msg: ChatMessage } | ToolRun>>(() => {
  const out: Array<{ kind: 'msg'; msg: ChatMessage } | ToolRun> = []
  for (const msg of props.messages) {
    const last = out.at(-1)
    if (msg.role === 'tool' && last?.kind === 'tools') last.msgs.push(msg)
    else if (msg.role === 'tool') out.push({ kind: 'tools', id: msg.id, msgs: [msg] })
    else out.push({ kind: 'msg', msg })
  }
  return out
})

const chatPath = computed(() => `/c/${encodeURIComponent(props.sessionKey)}`)
const roleLabel = (msg: ChatMessage) => ({ user: 'You', assistant: 'Agent', error: 'Error', notice: 'Note' }[msg.role as 'user' | 'assistant' | 'error' | 'notice'] || 'Agent')
</script>

<template>
  <UiSheet v-model:open="open" side="right" :width="'30rem'" title="History" description="The whole conversation — thinking and tool steps folded away.">
    <div v-if="!messages.length" class="py-10">
      <UiEmpty icon="lucide:message-circle" title="Nothing said yet" text="Talk to me and the transcript shows up here." />
    </div>

    <article v-else class="flex flex-col gap-4 pb-2">
      <template v-for="b in blocks" :key="b.kind === 'tools' ? b.id : b.msg.id">
        <details v-if="b.kind === 'tools'" class="group rounded-2xl border border-line bg-surface-2/50 px-3 py-2">
          <summary class="flex cursor-pointer list-none items-center gap-2 text-[13px] font-medium text-muted">
            <Icon name="lucide:wand-sparkles" class="size-4 text-accent" aria-hidden="true" />
            {{ b.msgs.length }} tool step{{ b.msgs.length === 1 ? '' : 's' }}
            <Icon name="lucide:chevron-down" class="chev ml-auto size-3.5 transition-transform" aria-hidden="true" />
          </summary>
          <div class="mt-2 flex flex-col gap-1.5 border-t border-line pt-2">
            <div v-for="t in b.msgs" :key="t.id" class="flex items-start gap-2 text-[12.5px] text-faint">
              <Icon
                :name="t.tool?.status === 'ok' ? 'lucide:check' : t.tool?.status === 'running' ? 'lucide:loader-circle' : 'lucide:x'"
                :class="['mt-0.5 size-3.5 shrink-0', t.tool?.status === 'ok' ? 'text-success' : t.tool?.status === 'running' ? 'animate-spin text-warning' : 'text-danger']"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="font-mono">{{ t.tool?.name || 'tool' }}</span>
                <span v-if="t.tool?.summary" class="block truncate">{{ t.tool.summary }}</span>
                <span v-if="t.tool?.error" class="block text-danger">{{ t.tool.error }}</span>
              </span>
            </div>
          </div>
        </details>

        <div v-else class="flex flex-col gap-1.5" :class="b.msg.role === 'user' ? 'items-end' : 'items-start'">
          <span class="px-1 text-[11px] font-medium tracking-wide text-faint uppercase">{{ roleLabel(b.msg) }}</span>
          <div
            :class="[
              'max-w-[92%] rounded-2xl border px-3.5 py-2.5 text-[14px] leading-relaxed',
              b.msg.role === 'user' ? 'border-accent/20 bg-accent-soft' : b.msg.role === 'error' ? 'border-danger/30 bg-danger-soft text-danger' : 'border-line bg-surface-2/60',
            ]"
          >
            <ChatMarkdown v-if="b.msg.role === 'assistant'" :text="b.msg.text" />
            <p v-else class="whitespace-pre-wrap">{{ b.msg.text }}</p>
            <p v-if="b.msg.audio" class="mt-1.5 flex items-center gap-1.5 text-[12px] text-faint">
              <Icon name="lucide:audio-lines" class="size-3.5" aria-hidden="true" />Spoken
            </p>
          </div>
          <details v-if="b.msg.reasoning?.trim()" class="max-w-[92%] px-1">
            <summary class="cursor-pointer list-none text-[12px] font-medium text-faint hover:text-muted">Thinking</summary>
            <p class="mt-1 border-l-2 border-accent/30 pl-3 text-[13px] leading-relaxed whitespace-pre-wrap text-muted">{{ b.msg.reasoning }}</p>
          </details>
        </div>
      </template>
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
