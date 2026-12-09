<script setup lang="ts">
import { useAdvancedNetworkAudit, formatBytes } from '~/api/advanced'

const { entries, loading, error, paused, filters, refresh, clear } = useAdvancedNetworkAudit()
const scroller = useTemplateRef<HTMLElement>('scroller')
const follow = ref(true)
function onScroll() {
  const el = scroller.value
  if (el) follow.value = el.scrollHeight - el.scrollTop - el.clientHeight < 60
}

watch(filters, useDebounceFn(() => refresh(), 300), { deep: true })
watch(() => entries.value.length, async () => {
  if (paused.value || !follow.value) return
  await nextTick()
  if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
})

const time = (ts: string) => {
  const d = new Date(ts)
  return `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.${String(d.getMilliseconds()).padStart(3, '0')}`
}
const protocolLabel = (p: string) => p === 'http_connect' ? 'CONNECT' : 'HTTP'
const actionTone = (a: string) => a === 'allowed' || a === 'approved_by_user' ? 'success' : a === 'denied' ? 'danger' : a === 'timeout' ? 'warning' : 'neutral'
const actionLabel = (a: string) => a === 'approved_by_user' ? 'approved' : a
</script>

<template>
  <UiPage title="Network" subtitle="Every outbound request, and whether it was allowed." icon="lucide:shield-check" back="/advanced" wide>
    <template #actions>
      <UiButton :variant="paused ? 'solid' : 'soft'" :icon="paused ? 'lucide:play' : 'lucide:pause'" @click="paused = !paused">
        {{ paused ? 'Resume' : 'Pause' }}
      </UiButton>
      <UiIconButton icon="lucide:rotate-cw" label="Refresh" variant="soft" @click="refresh()" />
      <UiIconButton icon="lucide:eraser" label="Clear view" variant="soft" @click="clear" />
    </template>

    <div class="flex flex-wrap items-center gap-2">
      <UiInput v-model="filters.domain" placeholder="Filter domain…" icon="lucide:globe" clearable class="w-44" />
      <UiSelect v-model="filters.protocol" class="w-40" :options="[{ value: '', label: 'All protocols' }, { value: 'http_connect', label: 'CONNECT' }, { value: 'http_forward', label: 'HTTP' }]" />
      <UiSelect v-model="filters.action" class="w-40" :options="[
        { value: '', label: 'All actions' },
        { value: 'allowed', label: 'Allowed' },
        { value: 'approved_by_user', label: 'Approved' },
        { value: 'denied', label: 'Denied' },
        { value: 'timeout', label: 'Timeout' },
      ]" />
    </div>

    <UiCard :padded="false" class="overflow-hidden">
      <div class="flex items-center justify-between border-b border-line px-3 py-2 text-xs text-muted">
        <span class="inline-flex items-center gap-2">
          <span :class="['size-2 rounded-pill', paused ? 'bg-warning' : 'bg-success']" aria-hidden="true" />
          {{ paused ? 'Paused' : 'Live' }} · {{ entries.length }} entries
        </span>
      </div>
      <div ref="scroller" class="scroll-y max-h-[64dvh] min-h-64 font-mono text-[12px] leading-[1.5]" @scroll="onScroll">
        <div v-if="loading && !entries.length" class="flex flex-col gap-2 p-3">
          <UiSkeleton v-for="i in 8" :key="i" class="h-6" />
        </div>
        <UiEmpty v-else-if="error" compact icon="lucide:cloud-off" title="Couldn't load audit log" :text="error">
          <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
        </UiEmpty>
        <UiEmpty v-else-if="!entries.length" compact icon="lucide:shield-check" title="No requests yet" text="Outbound traffic appears here as the agent makes it." />
        <div v-else>
          <div v-for="(e, i) in entries" :key="`${e.timestamp}-${i}`" :class="['flex flex-wrap items-baseline gap-x-2 border-b border-line/40 px-3 py-1', e.action === 'denied' && 'bg-danger-soft', e.action === 'timeout' && 'bg-warning-soft']">
            <span class="shrink-0 text-faint tabular-nums">{{ time(e.timestamp) }}</span>
            <span class="shrink-0 font-semibold text-info">{{ protocolLabel(e.protocol) }}</span>
            <UiBadge :tone="actionTone(e.action)" class="my-0.5">{{ actionLabel(e.action) }}</UiBadge>
            <span class="shrink-0 text-fg">{{ e.domain }}:{{ e.port }}</span>
            <span class="min-w-0 flex-1 break-all text-muted">
              <template v-if="e.method">{{ e.method }} </template><template v-if="e.url">{{ e.url }} </template>
              <span class="text-faint">{{ formatBytes(e.bytes_sent) }}↑ {{ formatBytes(e.bytes_received) }}↓ · {{ e.duration_ms }}ms</span>
              <span v-if="e.error" class="text-danger"> · {{ e.error }}</span>
            </span>
          </div>
        </div>
      </div>
    </UiCard>
  </UiPage>
</template>
