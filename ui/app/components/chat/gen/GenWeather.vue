<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
defineEmits<{ action: [text: string] }>()

// Order matters: "thunder rain" is lightning, "partly sunny" / "partly cloudy" is cloud-sun.
const ICONS: [RegExp, string][] = [
  [/thunder|lightning|storm/i, 'lucide:cloud-lightning'],
  [/snow|sleet|hail|blizzard|ice/i, 'lucide:cloud-snow'],
  [/rain|shower|drizzle/i, 'lucide:cloud-rain'],
  [/fog|mist|haze|smoke/i, 'lucide:cloud-fog'],
  [/wind|gust|breez/i, 'lucide:wind'],
  [/partly|mostly sunny|few clouds|scattered/i, 'lucide:cloud-sun'],
  [/cloud|overcast/i, 'lucide:cloud'],
  [/sun|clear|fair|hot/i, 'lucide:sun'],
]
const iconFor = (c: unknown) => (typeof c === 'string' && ICONS.find(([re]) => re.test(c))?.[1]) || 'lucide:cloud-sun'

const temp = (v: unknown) => {
  if (v == null || v === '') return ''
  const n = Number(v)
  return Number.isFinite(n) ? `${Math.round(n)}°` : String(v)
}

const unit = computed(() => (props.block.unit === 'F' ? 'F' : props.block.unit === 'C' ? 'C' : ''))
const now = computed(() => temp(props.block.value))
const condition = computed(() => (typeof props.block.condition === 'string' ? props.block.condition.trim() : ''))
const icon = computed(() => iconFor(condition.value))
const sunny = computed(() => icon.value === 'lucide:sun')
const days = computed(() => (Array.isArray(props.block.days) ? props.block.days : [])
  .filter((d) => d && typeof d === 'object')
  .slice(0, 7))
</script>

<template>
  <div class="rounded-2xl border border-line bg-surface-2/50 p-4">
    <div class="flex items-center gap-3.5">
      <div
        :class="['grid size-14 shrink-0 place-items-center rounded-xl', sunny ? 'bg-warning-soft text-warning' : 'bg-accent-soft text-accent']"
        aria-hidden="true"
      >
        <Icon :name="icon" class="size-7" />
      </div>
      <div class="min-w-0 flex-1">
        <h3 class="truncate text-[14px] font-medium text-fg">{{ block.title || 'Weather' }}</h3>
        <p v-if="condition" class="truncate text-[13px] text-muted">{{ condition }}</p>
        <p v-if="block.hint" class="truncate text-[12px] text-faint">{{ block.hint }}</p>
      </div>
      <p v-if="now" class="shrink-0 text-4xl font-semibold tabular-nums text-fg">
        {{ now }}<span v-if="unit" class="text-lg font-medium text-muted">{{ unit }}</span>
      </p>
    </div>

    <ul v-if="days.length" class="no-scrollbar -mx-4 mt-4 flex gap-1 overflow-x-auto border-t border-line px-4 pt-3" aria-label="Forecast">
      <li
        v-for="(d, i) in days"
        :key="i"
        class="flex min-w-14 flex-1 shrink-0 flex-col items-center gap-1.5 rounded-xl px-1 py-1.5 text-center"
        :aria-label="`${d.label || ''}: ${d.condition ? `${d.condition}, ` : ''}high ${temp(d.hi)}${d.lo != null ? `, low ${temp(d.lo)}` : ''}`"
      >
        <span class="text-[12px] text-muted" aria-hidden="true">{{ d.label }}</span>
        <Icon :name="iconFor(d.condition)" class="size-5 text-muted" aria-hidden="true" />
        <span class="text-[13px] tabular-nums" aria-hidden="true">
          <span class="font-medium text-fg">{{ temp(d.hi) }}</span>
          <span v-if="d.lo != null" class="ml-1 text-faint">{{ temp(d.lo) }}</span>
        </span>
      </li>
    </ul>
  </div>
</template>
