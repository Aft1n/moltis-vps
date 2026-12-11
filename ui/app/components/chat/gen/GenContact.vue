<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
defineEmits<{ action: [text: string] }>()

function safeUrl(v: unknown, httpsOnly = false): string | null {
  if (typeof v !== 'string') return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || (!httpsOnly && u.protocol === 'http:') ? u.href : null
  } catch {
    return null
  }
}

const name = computed(() => props.block.title?.trim() || 'Contact')
const image = computed(() => safeUrl(props.block.image, true) ?? undefined)
const email = computed(() => {
  const e = typeof props.block.email === 'string' ? props.block.email.trim() : ''
  return /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[^\s@<>()"',;:]+$/.test(e) ? e : ''
})
const phone = computed(() => {
  const raw = props.block.phone == null ? '' : String(props.block.phone).trim()
  const tel = (raw.startsWith('+') ? '+' : '') + raw.replace(/\D/g, '')
  return tel.replace('+', '').length >= 3 ? { raw, tel } : null
})
const site = computed(() => safeUrl(props.block.url))
const siteLabel = computed(() => (site.value ? new URL(site.value).host.replace(/^www\./, '') : ''))
</script>

<template>
  <div class="rounded-2xl border border-line bg-surface-2/50 p-4">
    <div class="flex items-center gap-3">
      <UiAvatar :src="image" :name="name" :size="44" />
      <div class="min-w-0 flex-1">
        <h3 class="truncate text-[14px] font-medium text-fg">{{ name }}</h3>
        <p v-if="block.text" class="truncate text-[13px] text-muted">{{ block.text }}</p>
      </div>
    </div>

    <ul v-if="email || phone || site" class="mt-3 flex flex-col gap-1.5">
      <li v-if="email" class="flex items-center gap-1">
        <a
          :href="`mailto:${email}`"
          class="press flex min-w-0 flex-1 items-center gap-2 rounded-pill bg-surface-3/60 px-3 py-1.5 text-[13px] text-fg hover:bg-surface-3"
        >
          <Icon name="lucide:mail" class="size-4 shrink-0 text-muted" aria-hidden="true" />
          <span class="truncate">{{ email }}</span>
        </a>
        <UiCopy :value="email" label="Copy email" />
      </li>
      <li v-if="phone" class="flex items-center gap-1">
        <a
          :href="`tel:${phone.tel}`"
          class="press flex min-w-0 flex-1 items-center gap-2 rounded-pill bg-surface-3/60 px-3 py-1.5 text-[13px] text-fg hover:bg-surface-3"
        >
          <Icon name="lucide:phone" class="size-4 shrink-0 text-muted" aria-hidden="true" />
          <span class="truncate tabular-nums">{{ phone.raw }}</span>
        </a>
        <UiCopy :value="phone.tel" label="Copy phone number" />
      </li>
      <li v-if="site" class="flex items-center gap-1">
        <a
          :href="site"
          target="_blank"
          rel="noopener noreferrer"
          class="press flex min-w-0 flex-1 items-center gap-2 rounded-pill bg-surface-3/60 px-3 py-1.5 text-[13px] text-fg hover:bg-surface-3"
        >
          <Icon name="lucide:globe" class="size-4 shrink-0 text-muted" aria-hidden="true" />
          <span class="truncate">{{ siteLabel }}</span>
          <Icon name="lucide:external-link" class="ml-auto size-3.5 shrink-0 text-faint" aria-hidden="true" />
        </a>
      </li>
    </ul>
  </div>
</template>
