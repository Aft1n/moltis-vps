<script setup lang="ts">
// Pages the agent visited, folded by domain. Shared by the Canvas row and the Chat info panel.
import type { ActivitySource } from '~/utils/activity'

const props = defineProps<{ sources: ActivitySource[] }>()

const groups = computed(() => {
  const byHost = new Map<string, { host: string; items: ActivitySource[]; last: number }>()
  for (const s of props.sources) {
    let host = ''
    try { host = new URL(s.url).hostname.replace(/^www\./, '') } catch { host = s.url }
    const g = byHost.get(host) ?? { host, items: [], last: 0 }
    g.items.push(s)
    g.last = Math.max(g.last, s.at ?? 0)
    byHost.set(host, g)
  }
  return Array.from(byHost.values())
    .sort((a, b) => b.items.length - a.items.length || a.host.localeCompare(b.host))
    .map((g) => ({ ...g, items: g.items.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)) }))
})
const expanded = reactive(new Set<string>())
const showAll = reactive(new Set<string>())
function toggle(host: string) {
  if (expanded.has(host)) expanded.delete(host)
  else expanded.add(host)
}
function rowsOf(host: string, items: ActivitySource[]) {
  return showAll.has(host) ? items : items.slice(0, 4)
}
function when(at?: number) {
  if (!at) return ''
  const d = new Date(at)
  if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
const idOf = (host: string) => `src-${host.replace(/[^a-z0-9]/gi, '-')}`
</script>

<template>
  <div v-if="groups.length" class="flex flex-col gap-1.5">
    <div v-for="g in groups" :key="g.host" class="overflow-hidden rounded-xl border border-line bg-surface-2/40">
      <button
        type="button"
        class="press flex w-full min-w-0 items-center gap-2 px-2.5 py-2 text-left"
        :aria-expanded="expanded.has(g.host)"
        :aria-controls="idOf(g.host)"
        @click="toggle(g.host)"
      >
        <Icon name="lucide:globe" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate text-[12.5px] font-medium text-fg">{{ g.host }}</span>
        <span class="shrink-0 rounded-md bg-surface-3 px-1.5 py-0.5 text-[10.5px] tabular-nums text-faint">{{ g.items.length }}</span>
        <span class="shrink-0 text-[10.5px] text-faint">{{ when(g.last) }}</span>
        <Icon :name="expanded.has(g.host) ? 'lucide:chevron-up' : 'lucide:chevron-down'" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
      </button>
      <div v-if="expanded.has(g.host)" :id="idOf(g.host)" class="divide-y divide-line border-t border-line">
        <a
          v-for="s in rowsOf(g.host, g.items)"
          :key="s.url"
          :href="s.url"
          target="_blank"
          rel="noopener noreferrer"
          class="press group flex min-w-0 items-center gap-2 px-2.5 py-1.5"
        >
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[12px] text-fg">{{ s.title || g.host }}</span>
            <span class="block truncate text-[10.5px] text-faint">{{ s.url }}</span>
          </span>
          <span class="shrink-0 text-[10.5px] text-accent opacity-70 group-hover:opacity-100">Open</span>
        </a>
        <button
          v-if="g.items.length > 4"
          type="button"
          class="press w-full px-2.5 py-1.5 text-left text-[10.5px] font-semibold text-accent hover:bg-surface-3"
          @click="showAll.has(g.host) ? showAll.delete(g.host) : showAll.add(g.host)"
        >
          {{ showAll.has(g.host) ? 'Show less' : `Show all (${g.items.length})` }}
        </button>
      </div>
    </div>
  </div>
  <p v-else class="rounded-xl border border-dashed border-line px-3 py-3 text-center text-[11.5px] text-faint">
    No pages yet — sources appear when the agent browses or reads the web.
  </p>
</template>
