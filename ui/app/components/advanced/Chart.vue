<script setup lang="ts">
// Inline SVG time-series chart (no chart library). Values are already scaled; x = timestamps.
interface Series { label: string; color?: string; values: (number | null)[] }
const props = withDefaults(defineProps<{
  series: Series[]
  times: number[]
  height?: number
  format?: (n: number) => string
}>(), { height: 150, format: (n: number) => String(n) })

const W = 600
const PAD = 4
const top = computed(() => Math.max(1, ...props.series.flatMap((s) => s.values.map((v) => (v ?? 0)))))
const last = (values: (number | null)[]) => {
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i]
    if (v != null) return v
  }
  return 0
}
const shape = computed(() => props.series.map((s) => {
  const n = s.values.length
  const points = s.values.map((v, i) => {
    const x = n <= 1 ? PAD : PAD + (i / (n - 1)) * (W - PAD * 2)
    const y = props.height - PAD - ((v ?? 0) / top.value) * (props.height - PAD * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  return { ...s, path: points.join(' '), latest: last(s.values) }
}))
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span v-for="s in shape" :key="s.label" class="inline-flex items-center gap-1.5 text-xs text-muted">
        <span class="size-2 rounded-pill" :style="{ background: s.color }" aria-hidden="true" />
        {{ s.label }} <span class="font-medium text-fg tabular-nums">{{ format(s.latest) }}</span>
      </span>
    </div>
    <svg :viewBox="`0 0 ${W} ${height}`" preserveAspectRatio="none" class="w-full overflow-visible" :style="{ height: `${height}px` }" role="img" :aria-label="series.map((s) => s.label).join(', ')">
      <line v-for="f in [0.25, 0.5, 0.75]" :key="f" :x1="PAD" :x2="W - PAD" :y1="PAD + f * (height - PAD * 2)" :y2="PAD + f * (height - PAD * 2)" stroke="var(--c-line)" stroke-width="1" vector-effect="non-scaling-stroke" />
      <polyline
        v-for="s in shape"
        :key="s.label"
        :points="s.path"
        fill="none"
        :stroke="s.color"
        stroke-width="2"
        stroke-linejoin="round"
        stroke-linecap="round"
        vector-effect="non-scaling-stroke"
      />
    </svg>
    <div v-if="times.length > 1" class="flex justify-between text-[11px] text-faint tabular-nums">
      <span>{{ new Date(times[0] ?? 0).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}</span>
      <span>{{ new Date(times[times.length - 1] ?? 0).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}</span>
    </div>
  </div>
</template>
