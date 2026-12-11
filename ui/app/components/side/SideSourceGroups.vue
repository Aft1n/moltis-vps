<script setup lang="ts">
// Pages the agent visited, folded by domain, as flat hairline rows for the side panel.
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
  <ul v-if="groups.length" class="divide-y divide-line">
    <li v-for="g in groups" :key="g.host">
      <button
        type="button"
        class="press flex w-full min-w-0 items-center gap-2 px-4 py-2 text-left hover:bg-surface-2"
        :aria-expanded="expanded.has(g.host)"
        :aria-controls="idOf(g.host)"
        @click="toggle(g.host)"
      >
        <Icon name="lucide:globe" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate text-[13px] text-fg">{{ g.host }}</span>
        <span class="shrink-0 text-[12px] tabular-nums text-faint">{{ g.items.length }}</span>
        <span class="shrink-0 text-[12px] text-faint">{{ when(g.last) }}</span>
        <Icon :name="expanded.has(g.host) ? 'lucide:chevron-up' : 'lucide:chevron-down'" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
      </button>
      <div v-if="expanded.has(g.host)" :id="idOf(g.host)" class="divide-y divide-line border-t border-line bg-surface-2/40">
        <a
          v-for="s in rowsOf(g.host, g.items)"
          :key="s.url"
          :href="s.url"
          target="_blank"
          rel="noopener noreferrer"
          class="press group flex min-w-0 items-center gap-2 py-1.5 pr-4 pl-9 hover:bg-surface-2"
        >
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[12.5px] text-fg">{{ s.title || g.host }}</span>
            <span class="block truncate text-[11.5px] text-faint">{{ s.url }}</span>
          </span>
          <Icon name="lucide:arrow-up-right" class="size-3.5 shrink-0 text-faint group-hover:text-accent" aria-hidden="true" />
          <span class="sr-only">(opens in a new tab)</span>
        </a>
        <button
          v-if="g.items.length > 4"
          type="button"
          class="press w-full py-1.5 pr-4 pl-9 text-left text-[12px] font-medium text-accent hover:bg-surface-2"
          @click="showAll.has(g.host) ? showAll.delete(g.host) : showAll.add(g.host)"
        >
          {{ showAll.has(g.host) ? 'Show less' : `Show all (${g.items.length})` }}
        </button>
      </div>
    </li>
  </ul>
  <p v-else class="px-4 py-2.5 text-[12px] text-faint">
    No pages yet. Sources appear when the agent browses or reads the web.
  </p>
</template>
