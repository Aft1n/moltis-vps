<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const title = computed(() => str(props.block.title))

function assetUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (/^\/api\/sessions\/[^/?#]+\/media\/[^/?#]+/.test(s)) return s
  try {
    const u = new URL(s)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}
function iconFor(kind: string, name: string): string {
  const k = `${kind} ${name}`.toLowerCase()
  if (/image|png|jpe?g|gif|webp|svg/.test(k)) return 'lucide:image'
  if (/pdf/.test(k)) return 'lucide:file-text'
  if (/zip|rar|tar|gz|archive/.test(k)) return 'lucide:file-archive'
  if (/audio|mp3|wav|ogg|m4a|voice/.test(k)) return 'lucide:file-audio'
  if (/video|mp4|mov|webm/.test(k)) return 'lucide:file-video'
  if (/sheet|xls|csv/.test(k)) return 'lucide:file-spreadsheet'
  if (/code|js|ts|json|html|css|py|sh|ical|ics/.test(k)) return 'lucide:file-code'
  if (/doc|rtf|txt|md/.test(k)) return 'lucide:file-text'
  return 'lucide:file'
}
const files = computed(() => (Array.isArray(props.block.files) ? props.block.files : [])
  .filter((f) => f && typeof f === 'object')
  .map((f) => {
    const url = assetUrl(f.url)
    const name = str(f.name)
    if (!url || !name) return null
    const kind = str(f.kind)
    const size = str(f.size)
    return { name, url, icon: iconFor(kind, name), meta: [kind, size].filter(Boolean).join(' · ') }
  })
  .filter((f): f is { name: string; url: string; icon: string; meta: string } => !!f))
</script>

<template>
  <div v-if="files.length" class="min-w-0 rounded-2xl border border-line bg-surface-2/50 p-4">
    <p v-if="title" class="mb-2.5 text-[14px] font-medium break-words text-fg">{{ title }}</p>
    <ul class="flex flex-col gap-2">
      <li v-for="(f, i) in files" :key="i" class="min-w-0">
        <a
          :href="f.url"
          :target="f.url.startsWith('/') ? undefined : '_blank'"
          :rel="f.url.startsWith('/') ? undefined : 'noopener noreferrer'"
          :download="f.url.startsWith('/') ? f.name : undefined"
          class="press flex min-w-0 items-center gap-3 rounded-xl border border-line bg-surface/60 px-3 py-2.5 hover:border-accent/50"
        >
          <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-3 text-muted" aria-hidden="true">
            <Icon :name="f.icon" class="size-4.5" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[13px] font-medium text-fg">{{ f.name }}</span>
            <span v-if="f.meta" class="block truncate text-[11.5px] text-faint">{{ f.meta }}</span>
          </span>
          <Icon name="lucide:download" class="size-4 shrink-0 text-accent" aria-hidden="true" />
          <span class="sr-only">Open {{ f.name }}</span>
        </a>
      </li>
    </ul>
  </div>
</template>
