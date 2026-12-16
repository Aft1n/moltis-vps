<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const emit = defineEmits<{ action: [text: string]; detail: [] }>()

const DAY_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

// Date-only strings are local all-day dates; `new Date('2026-12-20')` would be UTC midnight.
function parse(v: unknown): Date | null {
  if (typeof v !== 'string' || !v.trim()) return null
  const m = DAY_ONLY.exec(v.trim())
  const d = m ? new Date(+m[1]!, +m[2]! - 1, +m[3]!) : new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

function safeUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null
  try {
    const u = new URL(v)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

const title = computed(() => props.block.title?.trim() || 'Event')
const rawAt = computed(() => (typeof props.block.at === 'string' ? props.block.at.trim() : ''))
const allDay = computed(() => DAY_ONLY.test(rawAt.value))
const start = computed(() => parse(props.block.at))
const end = computed(() => {
  const e = parse(props.block.end)
  return e && start.value && e.getTime() >= start.value.getTime() ? e : null
})

const month = computed(() => start.value?.toLocaleDateString(undefined, { month: 'short' }) ?? '')
const day = computed(() => start.value?.getDate() ?? '')

const when = computed(() => {
  const s = start.value
  if (!s) return rawAt.value
  try {
    const fmt = new Intl.DateTimeFormat(undefined, allDay.value
      ? { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }
      : { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    return end.value ? fmt.formatRange(s, end.value) : fmt.format(s)
  } catch {
    return s.toLocaleString()
  }
})

const place = computed(() => (typeof props.block.place === 'string' ? props.block.place.trim() : ''))
const mapHref = computed(() => (place.value ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(place.value)}` : null))
const link = computed(() => safeUrl(props.block.url))

const attendees = computed(() => (Array.isArray(props.block.attendees) ? props.block.attendees : [])
  .filter((a): a is string => typeof a === 'string' && !!a.trim()))
const shown = computed(() => attendees.value.slice(0, 4))

// RFC 5545 §3.3.11 TEXT escaping.
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
const ymd = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
// shortcut: folds by UTF-16 units not octets, so multibyte lines may exceed 75 octets; clients tolerate it.
const fold = (line: string) => line.match(/.{1,73}/g)?.join('\r\n ') ?? line

function downloadIcs() {
  const s = start.value
  if (!s) return
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Moltis//Chat//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}@moltis`,
    `DTSTAMP:${utc(new Date())}`,
  ]
  if (allDay.value) {
    const e = end.value ?? s
    lines.push(`DTSTART;VALUE=DATE:${ymd(s)}`, `DTEND;VALUE=DATE:${ymd(new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1))}`)
  } else {
    lines.push(`DTSTART:${utc(s)}`, `DTEND:${utc(end.value ?? new Date(s.getTime() + 3_600_000))}`)
  }
  lines.push(`SUMMARY:${esc(title.value)}`)
  if (place.value) lines.push(`LOCATION:${esc(place.value)}`)
  if (props.block.text) lines.push(`DESCRIPTION:${esc(String(props.block.text))}`)
  if (link.value) lines.push(`URL:${link.value}`)
  lines.push('END:VEVENT', 'END:VCALENDAR')

  const blob = new Blob([`${lines.map(fold).join('\r\n')}\r\n`], { type: 'text/calendar;charset=utf-8' })
  const href = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = href
  a.download = `${title.value.replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'event'}.ics`
  a.click()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
}
function onCardClick(e: MouseEvent) {
  if ((e.target as HTMLElement | null)?.closest('a,button,input,select,textarea,[role="button"]')) return
  emit('detail')
}
</script>

<template>
  <div class="cursor-pointer rounded-2xl border border-line bg-surface-2/50 p-4 transition-colors hover:border-accent/30" @click="onCardClick">
    <div class="flex gap-3.5">
      <div
        class="grid size-14 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"
        :aria-label="start ? when : undefined"
        :role="start ? 'img' : undefined"
      >
        <div v-if="start" aria-hidden="true" class="text-center leading-none">
          <div class="text-[11px] font-medium">{{ month }}</div>
          <div class="mt-1 text-xl font-semibold tabular-nums text-fg">{{ day }}</div>
        </div>
        <Icon v-else name="lucide:calendar" class="size-5" aria-hidden="true" />
      </div>

      <div class="min-w-0 flex-1">
        <h3 class="text-[14px] font-medium text-fg">{{ title }}</h3>
        <p v-if="when" class="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted">
          <Icon name="lucide:clock" class="size-3.5 shrink-0" aria-hidden="true" />
          <span class="min-w-0">{{ when }}</span>
        </p>
        <p v-if="place" class="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted">
          <Icon name="lucide:map-pin" class="size-3.5 shrink-0" aria-hidden="true" />
          <a
            :href="mapHref!"
            target="_blank"
            rel="noopener noreferrer"
            class="min-w-0 truncate underline decoration-line-strong underline-offset-2 hover:text-fg"
          >{{ place }}</a>
        </p>
      </div>
    </div>

    <p v-if="block.text" class="mt-3 text-[13px] leading-relaxed whitespace-pre-line text-muted">{{ block.text }}</p>

    <div v-if="attendees.length" class="mt-3 flex items-center gap-2" :aria-label="`Attendees: ${attendees.join(', ')}`" role="group">
      <div class="flex -space-x-2" aria-hidden="true">
        <UiAvatar v-for="(a, i) in shown" :key="i" :name="a" :size="24" class="ring-2 ring-surface-2" />
      </div>
      <span class="text-[12px] text-faint">
        {{ attendees.length === 1 ? attendees[0] : `${attendees.length} attending` }}
      </span>
    </div>

    <div class="mt-4 flex flex-wrap gap-2">
      <UiButton v-if="start" size="sm" icon="lucide:calendar-plus" @click.stop="downloadIcs">Add to calendar</UiButton>
      <UiButton v-if="link" size="sm" variant="ghost" :to="link" target="_blank" rel="noopener noreferrer" icon-right="lucide:external-link">Open link</UiButton>
      <UiButton size="sm" variant="ghost" icon="lucide:info" @click.stop="emit('detail')">Details</UiButton>
    </div>
  </div>
</template>
