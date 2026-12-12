<script setup lang="ts">
// Now: who is on this chat and what they are doing this second. Calm when idle, live while working.
import type { OverviewNow } from '~/utils/overview'
import { errMsg } from '~/api/shared'

const props = defineProps<{ now: OverviewNow; sessionKey: string }>()

const chat = useChatStore()
const toast = useToast()
const crew = useCrew()
const agent = computed(() => crew.byId(props.now.agentId) ?? crew.sessionAgent(props.sessionKey) ?? null)
const live = computed(() => props.now.state === 'working' || props.now.state === 'thinking')

// 1s tick only while a run is live (elapsed timer); 30s otherwise (for "replied 3m ago").
const clock = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
watch(live, (on) => {
  clearInterval(tick)
  clock.value = Date.now()
  tick = setInterval(() => { clock.value = Date.now() }, on ? 1000 : 30_000)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(tick))

function elapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}h ${m}m` : `${m}:${String(s % 60).padStart(2, '0')}`
}
function ago(at: number) {
  const s = Math.max(0, (clock.value - at) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

const sentence = computed(() => {
  if (live.value) return props.now.label || 'Working'
  if (props.now.state === 'waiting') return 'Waiting for you'
  return props.now.lastAt ? `Ready · replied ${ago(props.now.lastAt)}` : 'Ready'
})
// Segmented activity bar: one segment per tool call, capped so it stays a thin strip.
const SEGMENTS = 12
const filled = computed(() => Math.min(SEGMENTS, props.now.stepCount))

const stopping = ref(false)
async function stop() {
  if (stopping.value) return
  stopping.value = true
  try { await chat.abort(props.sessionKey) } catch (e) { toast.error("Couldn't stop the reply", errMsg(e)) } finally { stopping.value = false }
}
</script>

<template>
  <section aria-label="Now" class="px-4 py-3">
    <div class="flex min-w-0 items-center gap-3">
      <UiAgentAvatar v-if="agent" :id="agent.id" :name="agent.name" :size="32" accent :busy="live" />
      <span v-else class="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-faint">
        <Icon name="lucide:bot" class="size-4" aria-hidden="true" />
      </span>
      <div class="min-w-0 flex-1">
        <p class="truncate text-[13.5px] font-medium" :class="now.state === 'waiting' ? 'text-warning' : 'text-fg'" role="status" aria-live="polite">
          {{ sentence }}
        </p>
        <p v-if="live" class="truncate text-[12px] tabular-nums text-faint">
          <span v-if="agent">{{ agent.name }} · </span>
          <time v-if="now.runStartedAt">{{ elapsed(clock - now.runStartedAt) }}</time>
          <template v-if="now.stepCount"> · {{ now.stepCount }} step{{ now.stepCount === 1 ? '' : 's' }}</template>
        </p>
        <p v-else-if="agent" class="truncate text-[12px] text-faint">{{ agent.name }}</p>
      </div>
      <UiIconButton v-if="live" icon="lucide:square" label="Stop the reply" size="sm" variant="soft" :loading="stopping" @click="stop" />
    </div>
    <div v-if="live" class="mt-2.5 flex gap-0.5" aria-hidden="true">
      <span
        v-for="i in SEGMENTS"
        :key="i"
        :class="[
          'h-0.5 flex-1',
          i <= filled ? 'bg-accent' : i === filled + 1 ? 'animate-pulse bg-accent/50' : 'bg-line',
        ]"
      />
    </div>
  </section>
</template>
