<script setup lang="ts">
// An editable draft (email, message, post, note). "Send" posts the edited text back to the
// assistant as a chat message; the assistant does the actual sending.
import type { GenBlock } from '~/utils/genui'
import { useGenResolved } from '~/composables/useGenResolved'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const emit = defineEmits<{ action: [text: string] }>()
const { get, resolve } = useGenResolved()
const { copy, copied, isSupported } = useClipboard({ copiedDuring: 1600, legacy: true })
const toast = useToast()

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const KIND_ICON: Record<string, string> = { email: 'lucide:mail', message: 'lucide:message-square', post: 'lucide:megaphone', note: 'lucide:sticky-note' }
const kind = computed(() => (str(props.block.draftKind) in KIND_ICON ? str(props.block.draftKind) : 'message'))
const title = computed(() => str(props.block.title).trim() || 'Draft')
const to = computed(() => str(props.block.to).trim())
const original = computed(() => ({ subject: str(props.block.subject).trim(), body: str(props.block.text) }))
const subject = ref(original.value.subject)
const body = ref(original.value.body)
const edited = computed(() => subject.value !== original.value.subject || body.value !== original.value.body)
const resolved = computed(() => get(props.blockId))
/** After a reload the edited text is gone (only the status persists); don't pass the original off as what was sent. */
const sentHere = ref(false)
const editedElsewhere = computed(() => !sentHere.value && !!resolved.value?.label.includes('edited'))
const overLimit = computed(() => body.value.length > 280)
const confirmLabel = computed(() => str(props.block.confirmLabel).trim() || 'Send')

async function copyBody() {
  try {
    await copy(body.value)
  } catch {
    toast.error('Could not copy')
  }
}

function send() {
  if (resolved.value || !body.value.trim()) return
  sentHere.value = true
  resolve(props.blockId, { label: edited.value ? 'Sent · as edited' : 'Sent', outcome: 'yes' })
  emit('action', `${str(props.block.confirmSend).trim() || 'Send it as written below.'}\n\n`
    + (to.value ? `To: ${to.value}\n` : '')
    + (subject.value.trim() ? `Subject: ${subject.value.trim()}\n` : '')
    + `\n${body.value}`)
}
</script>

<template>
  <section class="rounded-2xl border border-line bg-surface-2/50 p-4" :aria-label="title">
    <div class="flex items-center gap-3">
      <span class="grid size-8 shrink-0 place-items-center rounded-xl bg-surface-3 text-muted" aria-hidden="true">
        <Icon :name="KIND_ICON[kind]!" class="size-4" />
      </span>
      <h3 class="min-w-0 flex-1 truncate text-[14px] font-medium text-fg">{{ title }}</h3>
      <span
        v-if="kind === 'post'"
        :class="['shrink-0 text-[12px] tabular-nums', overLimit ? 'text-warning' : 'text-faint']"
        :title="overLimit ? 'Longer than 280 characters' : undefined"
      >{{ body.length }}/280</span>
    </div>

    <div v-if="to || original.subject" class="mt-3 flex flex-col gap-2">
      <div v-if="to" class="flex items-center gap-2 text-[13px]">
        <span class="w-14 shrink-0 text-faint">To</span>
        <span class="min-w-0 truncate rounded-pill border border-line bg-surface-3 px-2.5 py-1 text-fg" :title="to">{{ to }}</span>
      </div>
      <div v-if="original.subject" class="flex items-center gap-2 text-[13px]">
        <span class="w-14 shrink-0 text-faint">Subject</span>
        <UiInput v-if="!resolved" v-model="subject" aria-label="Subject" class="min-w-0 flex-1" />
        <span v-else class="min-w-0 flex-1 break-words text-fg">{{ subject }}</span>
      </div>
    </div>

    <UiTextarea
      v-if="!resolved"
      v-model="body"
      class="mt-3"
      autoresize
      :rows="4"
      :max-height="340"
      :aria-label="`${title} text`"
    />
    <p v-else-if="editedElsewhere" class="mt-3 text-[12.5px] text-faint">The edited text is in the message you sent.</p>
    <p v-else class="mt-3 rounded-xl border border-line bg-surface/50 px-3.5 py-3 text-[14px] leading-relaxed break-words whitespace-pre-wrap text-muted">{{ body }}</p>

    <div aria-live="polite">
      <p v-if="resolved" class="mt-3 flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2.5 text-[13px] font-medium text-success">
        <Icon name="lucide:check" class="size-4 shrink-0" aria-hidden="true" />{{ resolved.label }}
      </p>
    </div>

    <div v-if="!resolved" class="mt-4 flex flex-wrap items-center justify-end gap-2">
      <UiButton v-if="isSupported" variant="ghost" :icon="copied ? 'lucide:check' : 'lucide:copy'" @click="copyBody">
        {{ copied ? 'Copied' : 'Copy' }}
      </UiButton>
      <UiButton variant="solid" icon="lucide:send" :disabled="!body.trim()" @click="send">{{ confirmLabel }}</UiButton>
    </div>
  </section>
</template>
