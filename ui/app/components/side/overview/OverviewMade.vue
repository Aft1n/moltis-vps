<script setup lang="ts">
// Made: one tidy row of what this chat produced — up to 4 images, the files it changed, the sites it read.
import type { OverviewProduced } from '~/utils/overview'

const props = defineProps<{ produced: OverviewProduced }>()
const emit = defineEmits<{ image: [url: string]; tab: [tab: 'artifacts']; sites: [] }>()

// Generated media is pruned from the server after its retention window, so an old screenshot can 404:
// a thumbnail that fails to load is dropped instead of showing a broken-image icon.
const failed = ref(new Set<string>())
const thumbs = computed(() => props.produced.thumbs.filter((t) => !failed.value.has(t.url)).slice(0, 4))
function dropThumb(url: string) { failed.value = new Set(failed.value).add(url) }
const wrote = computed(() => props.produced.files.filter((f) => f.action === 'wrote'))
const siteCount = computed(() => props.produced.siteCount)
</script>

<template>
  <section aria-labelledby="overview-made" class="border-t border-line px-4 py-4">
    <div class="flex items-baseline justify-between gap-3">
      <h3 id="overview-made" class="text-[12px] text-faint">Made in this chat</h3>
      <button
        v-if="produced.total"
        type="button"
        class="press rounded-md text-[12px] text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent"
        @click="emit('tab', 'artifacts')"
      >
        See all <span class="tabular-nums">{{ produced.total }}</span>
      </button>
    </div>

    <ul v-if="thumbs.length" class="mt-2.5 grid grid-cols-4 gap-2" aria-label="Images">
      <li v-for="(t, i) in thumbs" :key="`${i}-${t.url.slice(-24)}`">
        <button
          type="button"
          class="press block aspect-square w-full overflow-hidden rounded-md border border-line bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
          :aria-label="`Open ${t.title || 'image'}`"
          @click="emit('image', t.url)"
        >
          <img :src="t.url" :alt="t.title || ''" class="size-full object-cover" loading="lazy" decoding="async" @error="dropThumb(t.url)">
        </button>
      </li>
    </ul>

    <p v-if="wrote.length || siteCount" class="mt-2.5 flex min-w-0 items-center gap-1.5 text-[12px] text-faint">
      <template v-if="wrote.length">
        <Icon name="lucide:file-pen" class="size-3.5 shrink-0" aria-hidden="true" />
        <span class="min-w-0 truncate" :title="wrote.map((f) => f.path).join('\n')">
          Changed {{ wrote.slice(0, 2).map((f) => f.name).join(', ') }}<template v-if="wrote.length > 2"> +{{ wrote.length - 2 }}</template>
        </span>
      </template>
      <span v-if="wrote.length && siteCount" aria-hidden="true">·</span>
      <button
        v-if="siteCount"
        type="button"
        class="press inline-flex shrink-0 items-center gap-1 rounded-md hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
        @click="emit('sites')"
      >
        <Icon name="lucide:globe" class="size-3.5" aria-hidden="true" />
        <span class="tabular-nums">{{ siteCount }}</span> site{{ siteCount === 1 ? '' : 's' }} read
      </button>
    </p>
  </section>
</template>
