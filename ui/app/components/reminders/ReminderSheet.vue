<script setup lang="ts">
import { formatWhen, toLocalInput, useRoutines } from '~/api/routines'
import { errMsg } from '~/api/shared'
import {
  browserTimezone, parseReminderText, reminderQuickPicks, type QuickPickId,
} from '~/utils/reminderParse'

const props = withDefaults(defineProps<{ originSessionKey?: string; prefill?: string }>(), { originSessionKey: 'main', prefill: '' })
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ created: [id: string] }>()

const routines = useRoutines()
const toast = useToast()

const what = ref('')
const choice = ref<QuickPickId | 'custom'>('1h')
const customAt = ref('')
const saving = ref(false)
const error = ref('')
const now = ref(Date.now())
const picks = computed(() => reminderQuickPicks(now.value))
const timezone = browserTimezone()

watch(open, (isOpen) => {
  if (!isOpen) return
  now.value = Date.now()
  error.value = ''
  const parsed = parseReminderText(props.prefill, now.value)
  what.value = parsed.isReminder ? parsed.what : props.prefill.trim()
  if (parsed.atMs && parsed.atMs > now.value) {
    choice.value = 'custom'
    customAt.value = toLocalInput(parsed.atMs)
  } else {
    choice.value = '1h'
    customAt.value = ''
  }
}, { immediate: true })

function selectedAtMs(): number {
  if (choice.value === 'custom') return customAt.value ? new Date(customAt.value).getTime() : NaN
  const pick = reminderQuickPicks(Date.now()).find((p) => p.id === choice.value)
  return pick?.atMs ?? NaN
}

async function create() {
  if (saving.value) return
  const text = what.value.replace(/\s+/g, ' ').trim()
  if (!text) {
    error.value = 'Tell me what to remind you about.'
    return
  }
  const atMs = selectedAtMs()
  if (!Number.isFinite(atMs) || atMs <= Date.now()) {
    error.value = 'Pick a time in the future.'
    return
  }
  saving.value = true
  error.value = ''
  try {
    const { job, isolated } = await routines.createReminder({ what: text, atMs, originSessionKey: props.originSessionKey })
    toast.success('Reminder set', `${formatWhen(atMs)}${isolated ? ' · runs on its own' : ''}`)
    open.value = false
    what.value = ''
    emit('created', job.id)
  } catch (e) {
    error.value = errMsg(e, "Couldn't set the reminder")
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiSheet v-model:open="open" title="Remind me" description="A one-time nudge; I’ll send it into this chat when it’s time.">
    <form id="reminder-form" class="flex flex-col gap-4" @submit.prevent="create">
      <UiField label="What should I remind you about?" required>
        <UiInput v-model="what" placeholder="e.g. Call the dentist" autofocus aria-label="What should I remind you about" />
      </UiField>

      <div class="flex flex-col gap-2">
        <span class="text-sm font-medium text-fg">When</span>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Quick reminder times">
          <button
            v-for="p in picks"
            :key="p.id"
            type="button"
            :aria-pressed="choice === p.id"
            :class="[
              'press flex min-h-12 flex-col items-start justify-center rounded-2xl border px-3 py-2 text-left transition-colors',
              choice === p.id ? 'border-accent bg-accent-soft text-fg' : 'border-line bg-surface-2/60 text-muted hover:border-line-strong hover:text-fg',
            ]"
            @click="choice = p.id"
          >
            <span class="text-[13px] font-medium">{{ p.label }}</span>
            <span class="text-[11px] text-faint">{{ formatWhen(p.atMs) }}</span>
          </button>
        </div>
        <UiField label="Or pick a date and time" :hint="`Times use ${timezone}`">
          <UiInput
            :model-value="choice === 'custom' ? customAt : ''"
            type="datetime-local"
            aria-label="Custom date and time"
            @update:model-value="(v) => { customAt = String(v ?? ''); choice = 'custom' }"
          />
        </UiField>
      </div>

      <p v-if="error" role="alert" class="text-[13px] text-danger">{{ error }}</p>
      <p class="text-[12px] text-faint">Fires once and removes itself. You can cancel or snooze it in Routines.</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" @click="open = false">Cancel</UiButton>
      <UiButton variant="solid" type="submit" form="reminder-form" icon="lucide:bell-ring" :loading="saving" :disabled="!what.trim()">
        Set reminder
      </UiButton>
    </template>
  </UiSheet>
</template>
