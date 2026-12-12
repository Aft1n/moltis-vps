<script setup lang="ts">
// Produced: images made or captured, files touched and sites visited in this chat.
import type { OverviewProduced } from '~/utils/overview'

const props = defineProps<{ produced: OverviewProduced }>()
const emit = defineEmits<{ image: [url: string]; tab: [tab: 'artifacts'] }>()

const MAX = 8
const thumbs = computed(() => props.produced.thumbs.slice(0, MAX))
// "+N" covers everything the strip leaves out (other artifacts included).
const more = computed(() => Math.max(0, props.produced.total - thumbs.value.length))
</script>

<template>
  <section aria-labelledby="overview-produced" class="border-b border-line px-4 py-3">
    <h3 id="overview-produced" class="text-[13px] font-medium text-fg">
      Produced <span v-if="produced.total" class="text-faint tabular-nums">{{ produced.total }}</span>
    </h3>

    <ul v-if="thumbs.length || more" class="mt-2 flex flex-wrap gap-1.5" aria-label="Images">
      <li v-for="(t, i) in thumbs" :key="`${i}-${t.url.slice(-24)}`">
        <button type="button" class="press block size-14 overflow-hidden rounded-md border border-line bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent" :aria-label="`Open ${t.title || 'image'}`" @click="emit('image', t.url)">
          <img :src="t.url" :alt="t.title || ''" class="size-full object-cover" loading="lazy" decoding="async">
        </button>
      </li>
      <li v-if="more">
        <button type="button" class="press grid size-14 place-items-center rounded-md border border-line bg-surface-2 text-[13px] tabular-nums text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent" :aria-label="`${more} more, open Artifacts`" @click="emit('tab', 'artifacts')">
          +{{ more }}
        </button>
      </li>
    </ul>

    <ul v-if="produced.files.length" class="mt-2.5 flex flex-wrap gap-1.5" aria-label="Files touched">
      <li v-for="f in produced.files" :key="f.path" :title="f.path" class="inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-md bg-surface-2 px-2 text-[12px] text-muted">
        <Icon :name="f.action === 'wrote' ? 'lucide:file-pen' : 'lucide:file-text'" :class="['size-3.5 shrink-0', f.action === 'wrote' && 'text-accent']" aria-hidden="true" />
        <span class="truncate">{{ f.name }}</span>
        <span class="sr-only">{{ f.action === 'wrote' ? ', written' : ', read' }}</span>
      </li>
    </ul>

    <ul v-if="produced.sites.length" class="mt-2.5 flex flex-wrap gap-1.5" aria-label="Sites visited">
      <li v-for="s in produced.sites" :key="s.host" class="inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-md bg-surface-2 px-2 text-[12px] text-muted">
        <Icon name="lucide:globe" class="size-3.5 shrink-0" aria-hidden="true" />
        <span class="truncate">{{ s.host }}</span>
        <span v-if="s.count > 1" class="shrink-0 tabular-nums text-faint">×{{ s.count }}</span>
      </li>
    </ul>
  </section>
</template>
