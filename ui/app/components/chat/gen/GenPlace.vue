<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'
import { markBroken } from '~/utils/media'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const emit = defineEmits<{ action: [text: string]; image: [url: string, all?: { url: string; name?: string }[]]; detail: [] }>()

function safeUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}
function assetUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (/^\/api\/sessions\/[^/?#]+\/media\/[^/?#]+/.test(s)) return s
  try {
    const u = new URL(s)
    return u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

const name = computed(() => str(props.block.title) || 'Place')
const image = computed(() => assetUrl(props.block.image))
const failed = ref(false)
watch(image, () => (failed.value = false))
const rating = computed(() => {
  const n = Number(props.block.rating)
  return props.block.rating == null || !Number.isFinite(n) ? null : Math.min(5, Math.max(0, n))
})
const reviews = computed(() => {
  const n = Number(props.block.reviews)
  if (props.block.reviews == null || !Number.isFinite(n) || n < 0) return ''
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
})
const meta = computed(() => [str(props.block.category), str(props.block.price)].filter(Boolean).join(' · '))
const website = computed(() => safeUrl(props.block.url))
const phone = computed(() => {
  const raw = props.block.phone == null ? '' : String(props.block.phone).trim()
  const tel = (raw.startsWith('+') ? '+' : '') + raw.replace(/\D/g, '')
  return tel.replace('+', '').length >= 3 ? { raw, tel } : null
})
const mapHref = computed(() => {
  const lat = Number(props.block.lat)
  const lon = Number(props.block.lon)
  if (props.block.lat != null && props.block.lon != null && Number.isFinite(lat) && Number.isFinite(lon)) {
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=15/${lat}/${lon}`
  }
  const q = str(props.block.address) || name.value
  return q ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(q)}` : null
})
const send = computed(() => str(props.block.send))

function openImage() {
  if (!image.value) return
  emit('image', image.value, [{ url: image.value, name: name.value }])
}
function onImageError() {
  failed.value = true
  if (image.value) markBroken(image.value)
}
function onCardClick(e: MouseEvent) {
  if ((e.target as HTMLElement | null)?.closest('a,button,input,select,textarea,[role="button"]')) return
  emit('detail')
}
</script>

<template>
  <div class="min-w-0 cursor-pointer overflow-hidden rounded-2xl border border-line bg-surface-2/50 transition-colors hover:border-accent/30" @click="onCardClick">
    <button
      v-if="image && !failed"
      type="button"
      class="press relative block w-full"
      :aria-label="`Open image of ${name}`"
      @click.stop="openImage"
    >
      <img :src="image" :alt="name" class="block max-h-64 w-full object-cover" loading="lazy" decoding="async" @error="onImageError">
    </button>
    <div v-else-if="image" class="grid h-32 place-items-center bg-surface-3 text-faint" aria-hidden="true">
      <Icon name="lucide:image-off" class="size-5" />
    </div>

    <div class="flex min-w-0 flex-col gap-2.5 p-4">
      <div class="flex min-w-0 items-start gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 class="min-w-0 text-[15px] font-medium break-words text-fg">{{ name }}</h3>
            <span v-if="block.badge" class="rounded-pill bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">{{ block.badge }}</span>
          </div>
          <p v-if="meta" class="mt-0.5 text-[12.5px] text-muted">{{ meta }}</p>
        </div>
        <span v-if="rating !== null" class="flex shrink-0 items-center gap-1 pt-0.5" role="img" :aria-label="`Rated ${rating.toFixed(1)} out of 5${reviews ? ` from ${reviews} reviews` : ''}`">
          <Icon name="lucide:star" class="size-4 fill-current text-warning" aria-hidden="true" />
          <span class="text-[13px] font-medium tabular-nums text-fg" aria-hidden="true">{{ rating.toFixed(1) }}</span>
          <span v-if="reviews" class="text-[11.5px] tabular-nums text-faint" aria-hidden="true">({{ reviews }})</span>
        </span>
      </div>

      <ul v-if="block.address || block.hours || phone" class="flex flex-col gap-1.5 text-[13px]">
        <li v-if="block.address" class="flex items-start gap-2 text-muted">
          <Icon name="lucide:map-pin" class="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden="true" />
          <span class="min-w-0 break-words">{{ block.address }}</span>
        </li>
        <li v-if="block.hours" class="flex items-start gap-2 text-muted">
          <Icon name="lucide:clock" class="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden="true" />
          <span class="min-w-0 break-words">{{ block.hours }}</span>
        </li>
        <li v-if="phone" class="flex items-start gap-2 text-muted">
          <Icon name="lucide:phone" class="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden="true" />
          <span class="min-w-0 break-words tabular-nums">{{ phone.raw }}</span>
        </li>
      </ul>

      <p v-if="block.text" class="text-[13px] leading-relaxed break-words text-muted">{{ block.text }}</p>

      <div class="flex flex-wrap gap-2 pt-0.5">
        <UiButton v-if="mapHref" size="sm" icon="lucide:map-pin" :to="mapHref" target="_blank" rel="noopener noreferrer">Directions</UiButton>
        <UiButton v-if="website" size="sm" variant="ghost" icon-right="lucide:external-link" :to="website" target="_blank" rel="noopener noreferrer">Website</UiButton>
        <a
          v-if="phone"
          :href="`tel:${phone.tel}`"
          class="press inline-flex h-9 items-center gap-1.5 rounded-pill border border-line bg-surface-2 px-3 text-[13px] font-medium text-fg hover:border-accent hover:text-accent"
        >
          <Icon name="lucide:phone" class="size-3.5" aria-hidden="true" />Call
        </a>
        <UiButton v-if="send" size="sm" variant="ghost" icon="lucide:message-circle" @click.stop="emit('action', send)">{{ send }}</UiButton>
        <UiButton size="sm" variant="ghost" icon="lucide:info" @click.stop="emit('detail')">Details</UiButton>
      </div>
    </div>
  </div>
</template>
