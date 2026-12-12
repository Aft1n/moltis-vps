<script setup lang="ts">
// Focus, "needs you": everything blocked on the user, answerable right here (approvals, retry, queue)
// or one tap from the chat. The first one reads as the headline; the rest follow quietly.
import type { NeedItem } from '~/utils/overview'
import { errMsg } from '~/api/shared'

const props = defineProps<{ needs: NeedItem[]; sessionKey: string }>()
const emit = defineEmits<{ jump: [msgId: string] }>()

const chat = useChatStore()
const toast = useToast()

const CARD_VERB: Record<NonNullable<NeedItem['cardType']>, string> = {
  confirm: 'Confirm', draft: 'Fill in', form: 'Fill in', poll: 'Pick', choices: 'Pick', browser: 'Solve',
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

const title = (n: NeedItem) => (n.kind === 'card' ? `${n.cardType ? CARD_VERB[n.cardType] : 'Answer'}: ${n.title}` : n.title)
</script>

<template>
  <div>
    <div class="flex items-center gap-2">
      <span class="size-2 shrink-0 rounded-full bg-warning" aria-hidden="true" />
      <h3 id="overview-focus-title" class="text-[15px] font-medium text-fg">
        {{ needs.length === 1 ? 'Waiting for you' : `${needs.length} things waiting for you` }}
      </h3>
    </div>

    <TransitionGroup tag="ul" name="rise" class="mt-3 divide-y divide-line">
      <li v-for="n in needs" :key="n.id" class="py-3 first:pt-0 last:pb-0">
        <!-- approval: the exact command, then a clear yes / no -->
        <template v-if="n.kind === 'approval'">
          <p class="text-[13px] text-muted">{{ n.title }}</p>
          <code class="mt-2 block max-h-24 overflow-auto rounded-md bg-surface-2 px-2.5 py-2 font-mono text-[12px] leading-relaxed break-all whitespace-pre-wrap text-fg">{{ n.detail || n.title }}</code>
          <div class="mt-3 flex gap-2">
            <UiButton size="sm" variant="solid" :disabled="!!busy[n.id]" :loading="busy[n.id] === 'approved'" @click="decide(n, 'approved')">Allow</UiButton>
            <UiButton size="sm" variant="ghost" :disabled="!!busy[n.id]" :loading="busy[n.id] === 'denied'" @click="decide(n, 'denied')">Don't run</UiButton>
          </div>
        </template>

        <!-- browser handoff: the agent hit a bot wall; the chat card opens the live browser -->
        <template v-else-if="n.kind === 'browser'">
          <div class="flex items-start gap-2.5">
            <span class="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-warning-soft text-warning" aria-hidden="true">
              <Icon name="lucide:shield-question" class="size-3.5" />
            </span>
            <div class="min-w-0">
              <p class="text-[13px] font-medium text-fg">{{ n.title }}</p>
              <p v-if="n.detail" class="mt-0.5 line-clamp-2 text-[12px] text-faint">{{ n.detail }}</p>
            </div>
          </div>
          <div class="mt-2.5 pl-[34px]">
            <UiButton v-if="n.msgId" size="sm" variant="solid" icon="lucide:external-link" @click="emit('jump', n.msgId)">Open</UiButton>
          </div>
        </template>

        <template v-else>
          <p class="text-[13px] font-medium text-fg">{{ title(n) }}</p>
          <p v-if="n.detail" class="mt-0.5 line-clamp-2 text-[12px] text-faint">{{ n.detail }}</p>
          <div class="mt-2.5 flex gap-2">
            <UiButton v-if="n.kind === 'card' && n.msgId" size="sm" variant="soft" icon-right="lucide:arrow-right" @click="emit('jump', n.msgId)">Answer in chat</UiButton>
            <template v-else-if="n.kind === 'error'">
              <UiButton size="sm" variant="soft" icon="lucide:rotate-ccw" :loading="busy[n.id] === 'retry'" @click="retry(n)">Try again</UiButton>
              <UiButton v-if="n.msgId" size="sm" variant="ghost" @click="emit('jump', n.msgId)">See it</UiButton>
            </template>
            <UiButton v-else-if="n.kind === 'queued'" size="sm" variant="ghost" :loading="busy[n.id] === 'cancel'" @click="cancel(n)">Cancel them</UiButton>
          </div>
        </template>
      </li>
    </TransitionGroup>
  </div>
</template>
