<script setup lang="ts">
import { formatWhen, useRoutines, type CronJob } from '~/api/routines'
import { errMsg } from '~/api/shared'

const props = withDefaults(defineProps<{ jobs?: CronJob[]; emptyText?: string; heading?: boolean }>(), {
  emptyText: 'No upcoming reminders.',
  heading: true,
})
const emit = defineEmits<{ changed: [] }>()
const routines = useRoutines()
const toast = useToast()
const busy = ref<string | null>(null)

const source = computed(() => props.jobs ?? routines.jobs.value)
const reminders = computed(() => {
  const now = Date.now()
  return source.value
    .filter((j) => !j.system && j.schedule?.kind === 'at' && j.enabled && (j.schedule.at_ms ?? 0) > now)
    .sort((a, b) => (a.schedule.at_ms ?? 0) - (b.schedule.at_ms ?? 0))
})

async function cancel(job: CronJob) {
  if (busy.value) return
  busy.value = job.id
  try {
    await routines.remove(job.id)
    toast.success('Reminder cancelled', job.name)
    emit('changed')
  } catch (e) {
    toast.error("Couldn't cancel the reminder", errMsg(e))
  } finally {
    busy.value = null
  }
}

async function snooze(job: CronJob, minutes = 10) {
  if (busy.value) return
  busy.value = job.id
  try {
    const at = Date.now() + minutes * 60_000
    await routines.update(job.id, { schedule: { kind: 'at', at_ms: at } })
    toast.success('Snoozed', `${job.name} · ${formatWhen(at)}`)
    emit('changed')
  } catch (e) {
    toast.error("Couldn't snooze the reminder", errMsg(e))
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <section aria-label="Upcoming reminders" class="flex min-w-0 flex-col gap-1.5">
    <div v-if="heading" class="flex items-center gap-1.5">
      <Icon name="lucide:bell-ring" class="size-3.5 text-accent" aria-hidden="true" />
      <h3 class="text-[12px] font-medium text-muted">Upcoming reminders</h3>
      <span v-if="reminders.length" class="text-[11px] tabular-nums text-faint">{{ reminders.length }}</span>
    </div>
    <ul v-if="reminders.length" class="flex min-w-0 flex-col divide-y divide-line rounded-2xl border border-line bg-surface-2/40">
      <li v-for="job in reminders" :key="job.id" class="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2">
        <span class="min-w-0 flex-1 basis-36">
          <span class="block truncate text-[13px] font-medium text-fg">{{ job.name.replace(/^Reminder:\s*/i, '') }}</span>
          <span class="block text-[11px] text-faint">{{ formatWhen(job.schedule.at_ms) }}</span>
        </span>
        <span class="flex shrink-0 items-center gap-1">
          <button
            type="button"
            class="press rounded-pill border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
            :disabled="busy === job.id"
            :aria-label="`Snooze ${job.name} by 10 minutes`"
            @click="snooze(job, 10)"
          >
            Snooze 10m
          </button>
          <button
            type="button"
            class="press rounded-pill border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-danger transition-colors hover:border-danger/50 disabled:opacity-50"
            :disabled="busy === job.id"
            :aria-label="`Cancel ${job.name}`"
            @click="cancel(job)"
          >
            Cancel
          </button>
        </span>
      </li>
    </ul>
    <p v-else class="text-[12px] text-faint">{{ emptyText }}</p>
  </section>
</template>
