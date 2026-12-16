<script setup lang="ts">
import type { GenBlock, GenTestResult } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const title = computed(() => (typeof props.block.title === 'string' ? props.block.title.trim() : ''))
const duration = computed(() => (typeof props.block.duration === 'string' ? props.block.duration.trim() : ''))
const cases = computed<GenTestResult[]>(() => (Array.isArray(props.block.cases) ? props.block.cases : [])
  .filter((c) => c && typeof c === 'object' && typeof c.name === 'string' && c.name.trim() !== ''))
const counts = computed(() => {
  let pass = 0
  let fail = 0
  let skip = 0
  for (const c of cases.value) {
    if (c.status === 'fail') fail += 1
    else if (c.status === 'skip') skip += 1
    else pass += 1
  }
  return { pass, fail, skip }
})
const statusIcon: Record<string, string> = { pass: 'lucide:circle-check-2', fail: 'lucide:circle-x', skip: 'lucide:circle-minus' }
const statusClass: Record<string, string> = { pass: 'text-success', fail: 'text-danger', skip: 'text-faint' }
</script>

<template>
  <div class="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface-2/50">
    <div class="flex min-w-0 flex-col gap-2 border-b border-line px-4 py-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-1.5">
      <p class="flex min-w-0 items-center gap-2 text-[14px] font-medium text-fg sm:flex-1">
        <Icon name="lucide:flask-conical" class="size-4 shrink-0 text-accent" aria-hidden="true" />
        <span class="min-w-0 break-words">{{ title || 'Test results' }}</span>
      </p>
      <div class="flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium tabular-nums" aria-label="Test summary">
        <span v-if="counts.pass" class="rounded-pill bg-success-soft px-2 py-0.5 text-success">{{ counts.pass }} passed</span>
        <span v-if="counts.fail" class="rounded-pill bg-danger-soft px-2 py-0.5 text-danger">{{ counts.fail }} failed</span>
        <span v-if="counts.skip" class="rounded-pill bg-surface-3 px-2 py-0.5 text-muted">{{ counts.skip }} skipped</span>
        <span v-if="duration" class="rounded-pill bg-surface-3 px-2 py-0.5 text-muted">{{ duration }}</span>
      </div>
    </div>

    <ul class="max-h-96 divide-y divide-line overflow-auto">
      <li v-for="(c, i) in cases" :key="i" class="flex min-w-0 items-start gap-2.5 px-4 py-2.5">
        <Icon :name="statusIcon[c.status] || statusIcon.pass!" :class="['mt-0.5 size-4 shrink-0', statusClass[c.status] || statusClass.pass]" aria-hidden="true" />
        <span class="sr-only">{{ c.status === 'fail' ? 'Failed' : c.status === 'skip' ? 'Skipped' : 'Passed' }}</span>
        <div class="min-w-0 flex-1">
          <p class="text-[13px] leading-relaxed break-words text-fg">{{ c.name }}</p>
          <p v-if="c.file" class="mt-0.5 font-mono text-[11px] break-all text-faint">{{ c.file }}</p>
          <pre v-if="c.error" class="mt-1.5 overflow-x-auto rounded-lg bg-danger-soft/50 p-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words text-danger">{{ c.error }}</pre>
        </div>
        <span v-if="c.duration" class="shrink-0 pt-0.5 text-[11px] tabular-nums text-faint">{{ c.duration }}</span>
      </li>
    </ul>
  </div>
</template>
