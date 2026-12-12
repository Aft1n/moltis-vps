<script setup lang="ts">
// Plan: the newest checklist the assistant posted, with a progress ring and where it is now.
import type { OverviewPlan } from '~/utils/overview'

const props = defineProps<{ plan: OverviewPlan }>()
const emit = defineEmits<{ jump: [msgId: string] }>()

const R = 15
const C = 2 * Math.PI * R
const dash = computed(() => C * (props.plan.total ? props.plan.done / props.plan.total : 0))
</script>

<template>
  <section aria-labelledby="overview-plan" class="border-b border-line px-4 py-3">
    <div class="flex min-w-0 items-center gap-3">
      <svg width="36" height="36" viewBox="0 0 36 36" class="shrink-0 -rotate-90" role="img" :aria-label="`${plan.done} of ${plan.total} done`">
        <circle cx="18" cy="18" :r="R" fill="none" stroke="var(--c-line-strong)" stroke-width="3" />
        <circle cx="18" cy="18" :r="R" fill="none" stroke="var(--c-accent)" stroke-width="3" stroke-linecap="round" :stroke-dasharray="`${dash} ${C}`" class="transition-[stroke-dasharray] duration-500" />
      </svg>
      <div class="min-w-0 flex-1">
        <h3 id="overview-plan" class="truncate text-[13px] font-medium text-fg">{{ plan.title || 'Plan' }}</h3>
        <p class="text-[12px] tabular-nums text-faint">{{ plan.done }} of {{ plan.total }} done</p>
      </div>
      <button type="button" class="press shrink-0 rounded-md px-1.5 py-1 text-[12.5px] text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent" @click="emit('jump', plan.msgId)">
        Jump
      </button>
    </div>
    <ol v-if="plan.items.length" class="mt-2.5 space-y-1.5">
      <li v-for="(it, i) in plan.items" :key="i" class="flex min-w-0 items-start gap-2.5 text-[13px]" :aria-current="it.status === 'current' ? 'step' : undefined">
        <span class="mt-[3px] grid size-3.5 shrink-0 place-items-center" aria-hidden="true">
          <Icon v-if="it.status === 'done'" name="lucide:check" class="size-3.5 text-success" />
          <span v-else-if="it.status === 'current'" class="size-2 animate-pulse rounded-full bg-accent" />
          <span v-else class="size-2 rounded-full border border-line-strong" />
        </span>
        <span class="min-w-0 flex-1">
          <span :class="it.status === 'done' ? 'text-faint line-through' : it.status === 'current' ? 'font-medium text-fg' : 'text-muted'">{{ it.text }}</span>
          <span class="sr-only">{{ it.status === 'done' ? ', done' : it.status === 'current' ? ', in progress' : '' }}</span>
          <span v-if="it.hint" class="block truncate text-[12px] text-faint">{{ it.hint }}</span>
        </span>
      </li>
    </ol>
  </section>
</template>
