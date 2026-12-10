<script setup lang="ts">
// A side question ("by the way") answered without touching the real conversation:
// ephemeral, no tools, and nothing saved to history.
import { errMsg } from '~/api/shared'

const props = defineProps<{ sessionKey: string; initialQuestion?: string }>()
const { rpc } = useMoltis()
const toast = useToast()

const text = ref(props.initialQuestion ?? '')
const asking = ref(false)
const replies = ref<{ id: number; question: string; answer: string }[]>([])
let seq = 0

async function ask() {
  const q = text.value.trim()
  if (!q || asking.value) return
  asking.value = true
  try {
    const res = await rpc<{ text?: string } | string>('chat.send_sync', {
      text: q,
      _ephemeral: true,
      _tool_policy: { deny: ['*'] },
      _session_key: props.sessionKey,
    }, 300_000)
    const answer = (typeof res === 'string' ? res : res?.text) || '(no response)'
    replies.value.push({ id: ++seq, question: q, answer })
    text.value = ''
  } catch (e) {
    toast.error("Couldn't ask", errMsg(e))
  } finally {
    asking.value = false
  }
}

// `/btw question` arrives as a prop: seed the input and send it straight away (once, on open).
watch(() => props.initialQuestion, (v) => {
  if (!v) return
  text.value = v
  void ask()
}, { immediate: true })

function clear() {
  replies.value = []
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-2">
    <form class="flex items-center gap-2" @submit.prevent="ask">
      <UiInput
        v-model="text"
        :placeholder="asking ? 'Waiting for an answer…' : 'Ask on the side…'"
        icon="lucide:message-circle-question"
        :disabled="asking"
        class="min-w-0 flex-1"
      />
      <UiButton type="submit" size="sm" variant="solid" icon="lucide:send" :loading="asking" :disabled="!text.trim()">
        Ask
      </UiButton>
    </form>

    <div class="flex items-center justify-between gap-2 px-1">
      <span class="flex items-center gap-2 text-[11px] text-faint">
        {{ replies.length ? 'Side answers' : 'Answers stay out of the conversation' }}
        <UiBadge icon="lucide:eye-off">not saved</UiBadge>
      </span>
      <UiIconButton v-if="replies.length" icon="lucide:trash-2" label="Clear side answers" size="sm" @click="clear" />
    </div>

    <div class="scroll-y min-h-0 flex-1 flex flex-col gap-2">
      <div v-if="asking" class="flex items-center gap-2 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5 text-[13px] text-muted">
        <UiSpinner :size="14" />
        Thinking about it…
      </div>

      <UiCard v-for="r in replies" :key="r.id" :padded="false" class="overflow-hidden">
        <div class="flex items-start gap-2 border-b border-line bg-surface-2/50 px-3 py-2">
          <Icon name="lucide:corner-down-right" class="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <p class="min-w-0 flex-1 text-[13px] font-medium text-fg">{{ r.question }}</p>
        </div>
        <p class="px-3 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-muted">{{ r.answer }}</p>
      </UiCard>
    </div>
  </div>
</template>
