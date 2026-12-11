<script setup lang="ts">
// A table block: never widens the page (horizontal scroll inside), wraps cells, and can expand
// into a full-screen dialog from its header button.
import type { GenBlock } from '~/utils/genui'

const props = withDefaults(defineProps<{ block: GenBlock; expandable?: boolean; fill?: boolean }>(), { expandable: false, fill: false })
const emit = defineEmits<{ expand: [] }>()
const columns = computed(() => props.block.columns ?? [])
const rows = computed(() => (props.block.rows ?? []).slice(0, 40))
// Pin the first column only once the table actually scrolls sideways, so its label stays readable.
const firstColClass = computed(() => overflowing.value ? 'sticky left-0 z-[2] bg-surface-2 shadow-[inset_-1px_0_0_var(--c-line)]' : '')
const firstCellClass = computed(() => overflowing.value ? 'sticky left-0 z-[1] bg-surface-2 shadow-[inset_-1px_0_0_var(--c-line)]' : '')

const scroller = useTemplateRef<HTMLElement>('scroller')
const overflowing = ref(false)
function measure() {
  const el = scroller.value
  overflowing.value = !!el && el.scrollWidth > el.clientWidth + 2
}
onMounted(() => {
  measure()
  window.addEventListener('resize', measure)
})
watch(() => props.block, () => nextTick(measure))
onBeforeUnmount(() => window.removeEventListener('resize', measure))
</script>

<template>
  <div :class="['max-w-full min-w-0 overflow-hidden rounded-2xl border border-line bg-surface-2/50', fill && 'flex h-full min-h-0 flex-col']">
    <div class="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2.5">
      <span class="truncate text-[14px] font-medium text-fg">{{ block.title || 'Table' }}</span>
      <button
        v-if="expandable"
        type="button"
        class="press inline-flex shrink-0 items-center gap-1 rounded-pill px-2 py-1 text-[11.5px] text-muted hover:bg-surface-2 hover:text-fg"
        aria-label="Expand table"
        @click="emit('expand')"
      >
        <Icon name="lucide:maximize-2" class="size-3.5" aria-hidden="true" />Expand table
      </button>
    </div>
    <div class="relative min-h-0 min-w-0" :class="fill && 'flex-1'">
      <div
        ref="scroller"
        class="max-w-full min-w-0 overflow-auto overscroll-contain [scrollbar-width:thin]"
        :class="fill ? 'h-full' : 'max-h-80'"
      >
        <table class="w-full min-w-max border-collapse text-[13px] tabular-nums">
          <thead class="sticky top-0 z-[3] bg-surface-2">
            <tr>
              <th
                v-for="(c, ci) in columns" :key="ci"
                :class="['whitespace-nowrap px-4 py-2 text-left text-[12.5px] font-medium text-muted', ci === 0 ? firstColClass : '']"
              >{{ c }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, ri) in rows" :key="ri" class="border-t border-line align-top">
              <td
                v-for="(cell, ci) in row" :key="ci"
                :class="['max-w-72 break-words px-4 py-2 align-top', ci === 0 ? ['text-fg', firstCellClass] : 'text-muted']"
              >{{ cell }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <span v-if="overflowing" class="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-surface-2 to-transparent" aria-hidden="true" />
      <span v-if="overflowing" class="pointer-events-none absolute right-1.5 bottom-1.5 rounded-pill bg-surface-3 px-2 py-0.5 text-[10px] text-faint">Scroll →</span>
    </div>
  </div>
</template>
