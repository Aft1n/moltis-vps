<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const title = computed(() => str(props.block.title))
const days = computed(() => (Array.isArray(props.block.days) ? props.block.days : [])
  .filter((d) => d && typeof d === 'object')
  .map((d, i) => ({
    label: str(d.label) || `Day ${i + 1}`,
    date: str(d.date),
    items: (Array.isArray(d.items) ? d.items : [])
      .filter((it) => it && typeof it === 'object' && str(it.title))
      .map((it) => ({
        time: str(it.time),
        title: str(it.title),
        place: str(it.place),
        text: str(it.text),
        icon: str(it.icon) || 'lucide:map-pin',
      })),
  }))
  .filter((d) => d.items.length))
</script>

<template>
  <div v-if="days.length" class="min-w-0 rounded-2xl border border-line bg-surface-2/50 p-4">
    <h3 v-if="title" class="text-[14px] font-medium break-words text-fg">{{ title }}</h3>
    <div class="mt-3 flex flex-col gap-4">
      <section v-for="(day, di) in days" :key="di" class="min-w-0">
        <header class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h4 class="text-[13px] font-semibold break-words text-fg">{{ day.label }}</h4>
          <span v-if="day.date" class="text-[11.5px] text-faint">{{ day.date }}</span>
        </header>
        <ol class="relative mt-2 flex flex-col gap-3 pl-5">
          <span class="absolute top-1 bottom-1 left-[7px] w-px bg-line" aria-hidden="true" />
          <li v-for="(it, ii) in day.items" :key="ii" class="relative min-w-0">
            <span class="absolute top-1.5 -left-5 size-3 rounded-full border-2 border-bg bg-accent" aria-hidden="true" />
            <div class="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span v-if="it.time" class="shrink-0 text-[11.5px] font-medium tabular-nums text-accent">{{ it.time }}</span>
              <p class="flex min-w-0 items-center gap-1.5 text-[13px] font-medium break-words text-fg">
                <Icon :name="it.icon" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
                <span class="min-w-0 break-words">{{ it.title }}</span>
              </p>
            </div>
            <p v-if="it.place" class="mt-1 flex items-start gap-1.5 text-[12px] text-muted">
              <Icon name="lucide:map-pin" class="mt-0.5 size-3 shrink-0 text-faint" aria-hidden="true" />
              <span class="min-w-0 break-words">{{ it.place }}</span>
            </p>
            <p v-if="it.text" class="mt-0.5 text-[12.5px] leading-relaxed break-words text-muted">{{ it.text }}</p>
          </li>
        </ol>
      </section>
    </div>
  </div>
</template>
