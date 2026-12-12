<script setup lang="ts">
// Gaps: one quiet line ("2 things missing") that opens to what this chat lacks, each with its fix.
import type { Gap } from '~/utils/overview'

const props = defineProps<{ gaps: Gap[] }>()
const emit = defineEmits<{ run: [g: Gap]; dismiss: [id: string] }>()
const open = ref(false)
const summary = computed(() => (props.gaps.length === 1 ? '1 thing missing' : `${props.gaps.length} things missing`))
</script>

<template>
  <section class="border-t border-line">
    <button
      type="button"
      class="press flex w-full min-w-0 items-center gap-2.5 px-4 py-3 text-left text-[13px] text-muted hover:bg-surface-2 hover:text-fg focus-visible:bg-surface-2 focus-visible:outline-none"
      :aria-expanded="open"
      aria-controls="overview-gaps"
      @click="open = !open"
    >
      <span class="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
      <span class="min-w-0 flex-1">{{ summary }}</span>
      <Icon name="lucide:chevron-down" :class="['size-3.5 shrink-0 text-faint transition-transform', open && 'rotate-180']" aria-hidden="true" />
    </button>
    <TransitionGroup v-if="open" id="overview-gaps" tag="ul" name="fade" class="space-y-3 px-4 pt-1 pb-4 pl-8">
      <li v-for="g in gaps" :key="g.id" class="flex min-w-0 items-start gap-3">
        <div class="min-w-0 flex-1">
          <p class="text-[13px] text-fg">{{ g.label }}</p>
          <p class="text-[12px] text-faint">{{ g.detail }}</p>
        </div>
        <button type="button" class="press shrink-0 rounded-md px-1 py-0.5 text-[12.5px] font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent" @click="emit('run', g)">
          {{ g.fix }}
        </button>
        <button
          type="button"
          class="press -mr-1 grid size-6 shrink-0 place-items-center rounded-md text-faint/60 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
          :aria-label="`Ignore: ${g.label}`"
          title="Ignore"
          @click="emit('dismiss', g.id)"
        >
          <Icon name="lucide:x" class="size-3.5" aria-hidden="true" />
        </button>
      </li>
    </TransitionGroup>
  </section>
</template>
