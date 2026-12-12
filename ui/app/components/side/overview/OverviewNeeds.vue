<script setup lang="ts">
// Needs you: everything blocked on the user, answerable inline (approvals, retry, queue) or one tap from the chat.
import type { NeedItem } from '~/utils/overview'
import { errMsg } from '~/api/shared'

const props = defineProps<{ needs: NeedItem[]; sessionKey: string }>()
const emit = defineEmits<{ jump: [msgId: string] }>()

const chat = useChatStore()
const toast = useToast()

const CARD_VERB: Record<NonNullable<NeedItem['cardType']>, string> = {
  confirm: 'Confirm', draft: 'Fill in', form: 'Fill in', poll: 'Pick', choices: 'Pick',
}

// One in-flight action per need so its buttons can show progress and not double-fire.
const busy = ref<Record<string, string>>({})
async function run(n: NeedItem, what: string, failure: string, fn: () => Promise<unknown>) {
  if (busy.value[n.id]) return
  busy.value[n.id] = what
  try { await fn() } catch (e) { toast.error(failure, errMsg(e)) } finally { delete busy.value[n.id] }
}
const decide = (n: NeedItem, d: 'approved' | 'denied') =>
  run(n, d, d === 'approved' ? "Couldn't allow the command" : "Couldn't deny the command", () => chat.resolveApproval(n.requestId!, d))
const retry = (n: NeedItem) => run(n, 'retry', "Couldn't retry", () => chat.retry('again'))
const cancel = (n: NeedItem) => run(n, 'cancel', "Couldn't cancel the queued messages", () => chat.cancelQueued(props.sessionKey))
</script>

<template>
  <section aria-labelledby="overview-needs" class="border-t border-line border-l-2 border-l-warning bg-warning-soft/40">
    <h3 id="overview-needs" class="px-4 pt-2.5 pb-1 text-[13px] font-medium text-fg">
      Needs you <span class="text-faint tabular-nums">{{ needs.length }}</span>
    </h3>
    <TransitionGroup tag="ul" name="fade" class="divide-y divide-line" aria-live="polite">
      <li v-for="n in needs" :key="n.id" class="px-4 py-2.5">
        <!-- approval: the command, then deny / allow -->
        <template v-if="n.kind === 'approval'">
          <p class="text-[12px] text-muted">Run this command?</p>
          <code class="mt-1 block truncate rounded-md bg-surface-2 px-2 py-1 font-mono text-[12px] text-fg" :title="n.detail || n.title">{{ n.detail || n.title }}</code>
          <div class="mt-2 flex justify-end gap-2">
            <UiButton size="sm" variant="ghost" :disabled="!!busy[n.id]" :loading="busy[n.id] === 'denied'" @click="decide(n, 'denied')">Don't run</UiButton>
            <UiButton size="sm" variant="solid" :disabled="!!busy[n.id]" :loading="busy[n.id] === 'approved'" @click="decide(n, 'approved')">Allow</UiButton>
          </div>
        </template>

        <div v-else class="flex min-w-0 items-center gap-3">
          <Icon
            :name="n.kind === 'card' ? 'lucide:square-check' : n.kind === 'error' ? 'lucide:circle-alert' : 'lucide:clock'"
            :class="['size-4 shrink-0', n.kind === 'error' ? 'text-danger' : 'text-warning']"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1">
            <p class="truncate text-[13px] text-fg">
              <template v-if="n.kind === 'card'">{{ n.cardType ? CARD_VERB[n.cardType] : 'Answer' }}: {{ n.title }}</template>
              <template v-else>{{ n.title }}</template>
            </p>
            <p v-if="n.detail" class="line-clamp-2 text-[12px] text-muted">{{ n.detail }}</p>
          </div>
          <UiButton v-if="n.kind === 'card' && n.msgId" size="sm" variant="soft" @click="emit('jump', n.msgId)">Review</UiButton>
          <UiButton v-else-if="n.kind === 'error'" size="sm" variant="soft" icon="lucide:rotate-ccw" :loading="busy[n.id] === 'retry'" @click="retry(n)">Retry</UiButton>
          <UiButton v-else-if="n.kind === 'queued'" size="sm" variant="ghost" :loading="busy[n.id] === 'cancel'" @click="cancel(n)">Cancel</UiButton>
        </div>
      </li>
    </TransitionGroup>
  </section>
</template>
