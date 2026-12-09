<script setup lang="ts">
import { useAdvancedLogs, LOG_LEVELS } from '~/api/advanced'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { entries, status, loading, error, paused, filters, refresh, clear, asText } = useAdvancedLogs()
const scroller = useTemplateRef<HTMLElement>('scroller')
const follow = ref(true)
function onScroll() {
  const el = scroller.value
  if (el) follow.value = el.scrollHeight - el.scrollTop - el.clientHeight < 60
}
const enabled = computed(() => (status.value.enabled_levels ?? { info: true, warn: true, error: true }))

const levelOptions = computed(() => [
  { value: '', label: 'All levels' },
  ...LOG_LEVELS
    .filter((l) => l === 'info' || l === 'warn' || l === 'error' || enabled.value[l])
    .map((l) => ({ value: l, label: l.charAt(0).toUpperCase() + l.slice(1) })),
])

watch(() => filters.level, (v) => { if (v && !enabled.value[v]) filters.level = '' })
watch(filters, useDebounceFn(() => { refresh() }, 300), { deep: true })
watch(() => entries.value.length, async () => {
  if (paused.value || !follow.value) return
  await nextTick()
  if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
})

function download() {
  const a = document.createElement('a')
  a.href = '/api/logs/download'
  a.download = 'moltis-logs.jsonl'
  a.click()
}
async function copy() {
  try {
    await navigator.clipboard.writeText(asText())
    toast.success('Copied logs')
  } catch (e) {
    toast.error("Couldn't copy", errMsg(e))
  }
}
const tone: Record<string, string> = {
  error: 'text-danger', warn: 'text-warning', info: 'text-fg', debug: 'text-faint', trace: 'text-faint',
}
const bg: Record<string, string> = { error: 'bg-danger-soft', warn: 'bg-warning-soft' }
const time = (ts: string) => {
  const d = new Date(ts)
  return `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.${String(d.getMilliseconds()).padStart(3, '0')}`
}
</script>

<template>
  <UiPage title="Logs" subtitle="What the server is doing, as it happens." icon="lucide:scroll-text" back="/advanced" wide>
    <template #actions>
      <UiButton :variant="paused ? 'solid' : 'soft'" :icon="paused ? 'lucide:play' : 'lucide:pause'" @click="paused = !paused">
        {{ paused ? 'Resume' : 'Pause' }}
      </UiButton>
      <UiIconButton icon="lucide:rotate-cw" label="Refresh" variant="soft" @click="refresh()" />
      <UiMenu :items="[
        { label: 'Download .jsonl', icon: 'lucide:download', onSelect: download },
        { label: 'Copy visible', icon: 'lucide:copy', onSelect: copy },
        'divider',
        { label: 'Clear view', icon: 'lucide:eraser', onSelect: clear },
      ]" />
    </template>

    <div class="flex flex-wrap items-center gap-2">
      <UiSelect v-model="filters.level" :options="levelOptions" class="w-36" />
      <UiInput v-model="filters.target" placeholder="Filter target…" icon="lucide:filter" clearable class="w-44" />
      <UiInput v-model="filters.search" placeholder="Search messages…" icon="lucide:search" clearable class="min-w-40 flex-1" />
    </div>

    <UiCard :padded="false" class="overflow-hidden">
      <div class="flex items-center justify-between border-b border-line px-3 py-2 text-xs text-muted">
        <span class="inline-flex items-center gap-2">
          <span :class="['size-2 rounded-pill', paused ? 'bg-warning' : 'bg-success']" aria-hidden="true" />
          {{ paused ? 'Paused' : 'Live' }} · {{ entries.length }} entries
        </span>
        <span class="flex gap-2">
          <UiBadge v-if="enabled.debug" tone="neutral">debug on</UiBadge>
          <UiBadge v-if="enabled.trace" tone="neutral">trace on</UiBadge>
        </span>
      </div>
      <div ref="scroller" class="scroll-y max-h-[62dvh] min-h-64 overflow-x-hidden font-mono text-[12px] leading-[1.5]" @scroll="onScroll">
        <div v-if="loading && !entries.length" class="flex flex-col gap-2 p-3">
          <UiSkeleton v-for="i in 8" :key="i" class="h-5" />
        </div>
        <UiEmpty v-else-if="error" compact icon="lucide:cloud-off" title="Couldn't load logs" :text="error">
          <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
        </UiEmpty>
        <UiEmpty v-else-if="!entries.length" compact icon="lucide:scroll-text" title="Nothing logged yet" text="Entries appear here as the server runs." />
        <div v-else>
          <div
            v-for="(e, i) in entries"
            :key="`${e.ts}-${i}`"
            :class="['flex flex-wrap items-baseline gap-x-2 border-b border-line/40 px-3 py-1', bg[e.level.toLowerCase()]]"
          >
            <span class="shrink-0 text-faint tabular-nums">{{ time(e.ts) }}</span>
            <span :class="['w-9 shrink-0 font-semibold uppercase', tone[e.level.toLowerCase()] ?? 'text-fg']">{{ e.level.slice(0, 5) }}</span>
            <span class="shrink-0 text-info">{{ e.target }}</span>
            <span class="min-w-0 flex-1 break-words whitespace-pre-wrap text-fg">{{ e.message }}
              <span v-if="e.fields && Object.keys(e.fields).length" class="text-faint">
                {{ Object.entries(e.fields).map(([k, v]) => `${k}=${v}`).join(' ') }}
              </span>
            </span>
          </div>
        </div>
      </div>
    </UiCard>
  </UiPage>
</template>
