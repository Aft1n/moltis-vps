<script setup lang="ts">
// At a glance: a few flat vitals for this chat. Context comes from the live chat context, the rest from the timeline.
import type { OverviewStats } from '~/utils/overview'

const props = defineProps<{ stats: OverviewStats; context: { used: number; window: number; percent: number } | null }>()

function num(n: number) {
  if (n < 1000) return String(n)
  if (n < 1e6) return `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)}k`
  return `${(n / 1e6).toFixed(1)}M`
}
function time(ms: number) {
  const s = Math.round(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}h ${m}m` : `${m}:${String(s % 60).padStart(2, '0')}`
}

const R = 7
const C = 2 * Math.PI * R
const cells = computed(() => {
  const s = props.stats
  return [
    { key: 'turns', value: String(s.turns), label: 'Turns' },
    { key: 'tools', value: num(s.toolCalls), label: 'Tool calls' },
    { key: 'work', value: s.workMs ? time(s.workMs) : '—', label: 'Time worked' },
    { key: 'in', value: s.inputTokens ? num(s.inputTokens) : '—', label: 'Tokens in' },
    { key: 'out', value: s.outputTokens ? num(s.outputTokens) : '—', label: 'Tokens out' },
  ]
})
</script>

<template>
  <section aria-labelledby="overview-stats" class="border-b border-line">
    <h3 id="overview-stats" class="px-4 pt-3 pb-2 text-[13px] font-medium text-fg">At a glance</h3>
    <!-- each cell draws its right + bottom hairline; the overhang on the outer edge is clipped -->
    <dl class="grid grid-cols-2 overflow-hidden border-t border-line min-[400px]:grid-cols-3">
      <div v-if="context" class="-mr-px -mb-px flex flex-col border-r border-b border-line px-4 py-2.5" :title="`${num(context.used)} of ${num(context.window)} tokens`">
        <dt class="text-[12px] text-faint">Context</dt>
        <dd class="order-first flex items-center gap-1.5 text-[18px] font-semibold tabular-nums text-fg">
          <svg width="18" height="18" viewBox="0 0 18 18" class="-rotate-90" aria-hidden="true">
            <circle cx="9" cy="9" :r="R" fill="none" stroke="var(--c-line-strong)" stroke-width="2.5" />
            <circle
              cx="9" cy="9" :r="R" fill="none" stroke-width="2.5" stroke-linecap="round"
              :stroke="context.percent >= 85 ? 'var(--c-danger)' : context.percent >= 65 ? 'var(--c-warning)' : 'var(--c-accent)'"
              :stroke-dasharray="`${(C * context.percent) / 100} ${C}`"
            />
          </svg>
          {{ context.percent }}%
        </dd>
      </div>
      <div v-for="c in cells" :key="c.key" class="-mr-px -mb-px flex flex-col border-r border-b border-line px-4 py-2.5">
        <dt class="text-[12px] text-faint">{{ c.label }}</dt>
        <dd class="order-first text-[18px] font-semibold tabular-nums text-fg">{{ c.value }}</dd>
      </div>
    </dl>
  </section>
</template>
