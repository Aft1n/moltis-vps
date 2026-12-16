<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

interface SourceRow { title: string; url: string; site: string; snippet: string; date: string }
const props = defineProps<{ block: GenBlock; blockId: string }>()
const emit = defineEmits<{ detail: [index: number] }>()
const title = computed(() => (typeof props.block.title === 'string' ? props.block.title.trim() : ''))

function safeUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null
  try {
    const u = new URL(v)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}
function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}
const sources = computed<SourceRow[]>(() => (Array.isArray(props.block.sources) ? props.block.sources : [])
  .filter((s) => s && typeof s === 'object')
  .map((s): SourceRow | null => {
    const url = safeUrl(s.url)
    if (!url) return null
    return {
      title: (typeof s.title === 'string' && s.title.trim()) || hostOf(url),
      url,
      site: (typeof s.site === 'string' && s.site.trim()) || hostOf(url),
      snippet: typeof s.snippet === 'string' ? s.snippet.trim() : '',
      date: typeof s.date === 'string' ? s.date.trim() : '',
    }
  })
  .filter((s): s is SourceRow => s !== null))
</script>

<template>
  <div v-if="sources.length" class="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface-2/50">
    <div class="flex items-center gap-2 border-b border-line px-4 py-2.5">
      <Icon name="lucide:library" class="size-4 shrink-0 text-accent" aria-hidden="true" />
      <p class="min-w-0 truncate text-[14px] font-medium text-fg">{{ title || 'Sources' }}</p>
      <span class="ml-auto shrink-0 text-[11.5px] tabular-nums text-faint">{{ sources.length }}</span>
    </div>
    <ol class="flex flex-col divide-y divide-line">
      <li v-for="(s, i) in sources" :key="i" class="flex min-w-0 items-start gap-1">
        <button
          type="button"
          class="press group flex min-w-0 flex-1 items-start gap-3 px-4 py-3 text-left hover:bg-surface-2"
          :aria-label="`Details for source ${i + 1}: ${s.title}`"
          @click="emit('detail', i)"
        >
          <span class="mt-0.5 inline-flex min-w-5 shrink-0 justify-center rounded-md bg-surface-3 px-1 py-0.5 text-[11px] font-semibold tabular-nums text-muted" aria-hidden="true">{{ i + 1 }}</span>
          <span class="min-w-0 flex-1">
            <span class="block text-[13px] leading-snug font-medium break-words text-fg group-hover:text-accent">{{ s.title }}</span>
            <span v-if="s.site || s.date" class="mt-0.5 flex flex-wrap gap-x-1.5 text-[11.5px] text-faint">
              <span v-if="s.site" class="break-all">{{ s.site }}</span>
              <span v-if="s.site && s.date" aria-hidden="true">·</span>
              <span v-if="s.date">{{ s.date }}</span>
            </span>
            <span v-if="s.snippet" class="mt-1 block text-[12px] leading-relaxed break-words text-muted">{{ s.snippet }}</span>
          </span>
        </button>
        <a
          :href="s.url"
          target="_blank"
          rel="noopener noreferrer"
          class="press mt-1.5 grid size-9 shrink-0 place-items-center rounded-xl text-accent hover:bg-surface-2"
          :aria-label="`Open source ${i + 1}: ${s.title}`"
        >
          <Icon name="lucide:arrow-up-right" class="size-3.5" aria-hidden="true" />
        </a>
      </li>
    </ol>
  </div>
</template>
