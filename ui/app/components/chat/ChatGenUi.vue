<script setup lang="ts">
// Renders agent-authored UI blocks (see app/utils/genui.ts) with the app's design tokens.
// Data-only: JSON in, curated components out. Raw HTML artifacts are opt-in (Settings → Appearance).
import type { GenBlock } from '~/utils/genui'

const props = withDefaults(defineProps<{ blocks: GenBlock[]; variant?: 'native' | 'a2ui' }>(), { variant: 'native' })
const emit = defineEmits<{ image: [url: string]; action: [text: string] }>()

const toneClass: Record<string, string> = {
  accent: 'border-accent/40 bg-accent-soft text-accent',
  success: 'border-success/40 bg-success-soft text-success',
  warning: 'border-warning/40 bg-warning-soft text-warning',
  danger: 'border-danger/40 bg-danger-soft text-danger',
  neutral: 'border-line bg-surface-2 text-muted',
}

// One chart component draws line/bar/spark with inline SVG; no chart library, tokens only.
function chartPath(values: (number | null)[], w: number, h: number, min: number, max: number, kind: GenBlock['kind']) {
  const n = values.length
  if (!n) return { line: '', bars: [] as { x: number; w: number; y: number; h: number }[] }
  const span = max - min || 1
  const x = (i: number) => (n === 1 ? w / 2 : (i / (n - 1)) * w)
  const y = (v: number) => h - ((v - min) / span) * h
  if (kind === 'bar') {
    const bw = (w / n) * 0.62
    return {
      line: '',
      bars: values.map((v, i) => {
        const val = v ?? min
        const top = y(val)
        return { x: x(i) - bw / 2, w: bw, y: top, h: Math.max(0, h - top) }
      }),
    }
  }
  let line = ''
  let started = false
  values.forEach((v, i) => {
    if (v == null) { started = false; return }
    line += `${started ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)}`
    started = true
  })
  return { line, bars: [] }
}
function chartScale(blocks: GenBlock[]) {
  const vals = blocks.flatMap((b) => (b.series ?? []).flatMap((s) => s.values)).filter((v): v is number => typeof v === 'number')
  const min = vals.length ? Math.min(...vals) : 0
  const max = vals.length ? Math.max(...vals) : 1
  return { min: min > 0 ? 0 : min, max: max === min ? min + 1 : max }
}

const donutTotal = computed(() => (props.blocks.flatMap((b) => b.segments ?? []).reduce((n, seg) => n + (seg.value || 0), 0)))
function donutArcs(segments: { label: string; value: number; color?: string }[]) {
  const total = segments.reduce((n, s) => n + (s.value || 0), 0) || 1
  let at = 0
  return segments.map((seg, i) => {
    const sweep = (seg.value / total) * 360
    const arc = { start: at, sweep, color: seg.color || `var(--c-${['accent', 'c1', 'c2', 'c3', 'c4'][i % 5]})`, label: seg.label, value: seg.value }
    at += sweep
    return arc
  })
}
function heatLevel(v: number | null | undefined) {
  if (v == null) return 'bg-surface-2'
  if (v <= 0) return 'bg-surface-2'
  if (v < 25) return 'bg-accent/20'
  if (v < 50) return 'bg-accent/40'
  if (v < 75) return 'bg-accent/65'
  return 'bg-accent'
}
function osmSrc(b: GenBlock) {
  const zoom = b.zoom ?? 12
  if (typeof b.lat === 'number' && typeof b.lon === 'number') {
    const span = 360 / 2 ** zoom
    const bbox = [b.lon - span, b.lat - span / 2, b.lon + span, b.lat + span / 2].map((n) => n.toFixed(4)).join(',')
    return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&marker=${b.lat},${b.lon}&zoom=${zoom}`
  }
  return null
}
function kanbanColumns(b: GenBlock): { title: string; items: string[] }[] {
  const cols = b.columns ?? []
  return Array.isArray(cols) && cols.length && typeof cols[0] === 'string'
    ? [{ title: b.title || 'Items', items: cols as string[] }]
    : (cols as { title: string; items: string[] }[])
}
const htmlOn = ref(false)
onMounted(() => { try { htmlOn.value = localStorage.getItem('moltis-genui') === 'html' } catch { /* private mode */ } })
</script>

<template>
  <div :class="['flex flex-col', variant === 'a2ui' ? 'gap-2' : 'gap-2.5']">
    <template v-for="(b, i) in blocks" :key="i">
      <!-- stat tiles -->
      <div v-if="b.type === 'stat'" class="flex items-end gap-3 rounded-2xl border border-line bg-surface-2/60 px-4 py-3">
        <div class="min-w-0">
          <p class="text-[12px] font-medium tracking-wide text-muted uppercase">{{ b.label || b.title }}</p>
          <p class="mt-0.5 text-2xl font-semibold tracking-tight text-fg tabular-nums">{{ b.value }}</p>
          <p v-if="b.hint" class="mt-0.5 text-[12px] text-faint">{{ b.hint }}</p>
        </div>
        <UiBadge v-if="typeof b.trend === 'number'" :tone="b.trend >= 0 ? 'success' : 'danger'" class="mb-1 ml-auto">
          {{ b.trend >= 0 ? '↑' : '↓' }} {{ Math.abs(b.trend) }}%
        </UiBadge>
      </div>

      <!-- charts: line / bar / spark, inline SVG -->
      <UiCard v-else-if="b.type === 'chart'" class="p-4">
        <p v-if="b.title" class="mb-2 text-[13px] font-medium text-fg">{{ b.title }}</p>
        <svg viewBox="0 0 320 120" class="h-32 w-full" role="img" :aria-label="b.title || 'chart'" preserveAspectRatio="none">
          <line v-for="g in [0, 0.5, 1]" :key="g" x1="0" :y1="8 + g * 96" x2="320" :y2="8 + g * 96" stroke="var(--c-line)" stroke-width="1" />
          <template v-for="(s, si) in b.series || []" :key="si">
            <path v-if="b.kind !== 'bar'" :d="chartPath(s.values, 320, 96, chartScale(blocks).min, chartScale(blocks).max, b.kind).line" fill="none"
              :stroke="s.color || `var(--c-${['accent', 'c1', 'c2', 'c3'][si % 4]})`" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 8)" />
            <rect v-for="(bar, bi) in (b.kind === 'bar' ? chartPath(s.values, 320, 96, chartScale(blocks).min, chartScale(blocks).max, 'bar').bars : [])" :key="bi"
              :x="bar.x" :y="bar.y + 8" :width="bar.w" :height="bar.h" rx="2" :fill="s.color || 'var(--c-accent)'" opacity="0.85" />
          </template>
        </svg>
        <div class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-faint">
          <span v-for="(s, si) in b.series || []" :key="si" class="flex items-center gap-1.5">
            <span class="size-2 rounded-full" :style="{ background: s.color || `var(--c-${['accent', 'c1', 'c2', 'c3'][si % 4]})` }" />
            {{ s.label }}<template v-if="b.unit"> · {{ b.unit }}</template>
          </span>
        </div>
        <div v-if="b.labels?.length" class="mt-1 flex justify-between text-[10px] text-faint">
          <span>{{ b.labels[0] }}</span><span>{{ b.labels.at(-1) }}</span>
        </div>
      </UiCard>

      <!-- table -->
      <div v-else-if="b.type === 'table'" class="overflow-x-auto rounded-2xl border border-line">
        <table class="w-full border-collapse text-[13px]">
          <thead v-if="b.columns?.length" class="bg-surface-2">
            <tr><th v-for="(c, ci) in b.columns" :key="ci" class="px-3 py-2 text-left font-semibold text-fg">{{ c }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="(row, ri) in (b.rows || []).slice(0, 40)" :key="ri" class="border-t border-line">
              <td v-for="(cell, ci) in row" :key="ci" class="px-3 py-2 text-muted">{{ cell }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- checklist -->
      <UiCard v-else-if="b.type === 'checklist'" class="p-4">
        <p v-if="b.title" class="mb-2 text-[13px] font-medium text-fg">{{ b.title }}</p>
        <ul class="flex flex-col gap-2">
          <li v-for="(it, ii) in b.items || []" :key="ii" class="flex items-start gap-2.5 text-[14px]">
            <Icon :name="it.done ? 'lucide:check-circle-2' : 'lucide:circle'" :class="['mt-0.5 size-4 shrink-0', it.done ? 'text-success' : 'text-faint']" aria-hidden="true" />
            <span class="min-w-0"><span :class="it.done ? 'text-muted line-through' : 'text-fg'">{{ it.text }}</span>
              <span v-if="it.hint" class="block text-[12px] text-faint">{{ it.hint }}</span></span>
          </li>
        </ul>
      </UiCard>

      <!-- timeline -->
      <div v-else-if="b.type === 'timeline'" class="rounded-2xl border border-line bg-surface/60 p-4">
        <p v-if="b.title" class="mb-3 text-[13px] font-medium text-fg">{{ b.title }}</p>
        <ol class="relative flex flex-col gap-3 pl-5">
          <span class="absolute top-1 bottom-1 left-[7px] w-px bg-line" aria-hidden="true" />
          <li v-for="(ev, ei) in b.events || []" :key="ei" class="relative">
            <span :class="['absolute -left-5 top-1 size-3.5 rounded-full border-2 border-bg', ev.tone === 'success' ? 'bg-success' : ev.tone === 'warning' ? 'bg-warning' : ev.tone === 'danger' ? 'bg-danger' : 'bg-accent']" />
            <p class="text-[14px] font-medium text-fg">{{ ev.title }} <span v-if="ev.at" class="ml-1 text-[11px] font-normal text-faint">{{ ev.at }}</span></p>
            <p v-if="ev.text" class="text-[13px] leading-relaxed text-muted">{{ ev.text }}</p>
          </li>
        </ol>
      </div>

      <!-- cards -->
      <div v-else-if="b.type === 'cards'" class="grid gap-2 sm:grid-cols-2">
        <component :is="c.to ? 'NuxtLink' : 'div'" v-for="(c, ci) in b.cards || []" :key="ci" :to="c.to"
          class="press flex items-start gap-3 rounded-2xl border border-line bg-surface-2/60 p-3.5 transition-colors hover:border-accent/40">
          <Icon :name="c.icon || 'lucide:sparkles'" class="mt-0.5 size-4.5 shrink-0 text-accent" aria-hidden="true" />
          <span class="min-w-0">
            <span class="block text-[14px] font-medium text-fg">{{ c.title }}</span>
            <span v-if="c.text" class="mt-0.5 block text-[12.5px] leading-relaxed text-muted">{{ c.text }}</span>
          </span>
        </component>
      </div>

      <!-- progress -->
      <div v-else-if="b.type === 'progress'" class="rounded-2xl border border-line bg-surface-2/60 p-4">
        <div class="mb-1.5 flex items-baseline justify-between text-[13px]"><span class="text-fg">{{ b.title || b.label }}</span><span class="font-semibold text-fg tabular-nums">{{ Math.round(b.percent ?? 0) }}%</span></div>
        <UiProgress :value="b.percent ?? 0" />
        <p v-if="b.hint" class="mt-1.5 text-[12px] text-faint">{{ b.hint }}</p>
      </div>

      <!-- key/value -->
      <dl v-else-if="b.type === 'kv'" class="grid gap-x-6 gap-y-1.5 rounded-2xl border border-line bg-surface/60 p-4 text-[13px] sm:grid-cols-2">
        <template v-for="(p, pi) in b.pairs || []" :key="pi">
          <dt class="text-faint">{{ p.k }}</dt><dd class="text-fg sm:text-right">{{ p.v }}</dd>
        </template>
      </dl>

      <!-- callout -->
      <div v-else-if="b.type === 'callout'" :class="['flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-[13.5px]', toneClass[b.tone || 'neutral']]">
        <Icon name="lucide:info" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div class="min-w-0"><p v-if="b.title" class="font-semibold">{{ b.title }}</p><p class="leading-relaxed">{{ b.text }}</p></div>
      </div>

      <!-- gallery -->
      <div v-else-if="b.type === 'gallery'" class="grid grid-cols-3 gap-2">
        <button v-for="(img, gi) in (b.images || []).slice(0, 9)" :key="gi" type="button" class="press overflow-hidden rounded-xl border border-line" @click="emit('image', img.url)">
          <img :src="img.url" :alt="img.name || 'image'" class="aspect-square w-full object-cover" loading="lazy" />
        </button>
      </div>

      <!-- links -->
      <div v-else-if="b.type === 'links'" class="flex flex-col gap-1.5">
        <a v-for="(l, li) in b.links || []" :key="li" :href="l.href" target="_blank" rel="noopener noreferrer"
          class="press flex items-center gap-2 rounded-xl border border-line bg-surface/60 px-3 py-2 text-[13px] hover:border-accent/50">
          <Icon name="lucide:arrow-up-right" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span class="truncate text-fg">{{ l.label }}</span>
          <span v-if="l.hint" class="ml-auto shrink-0 text-[11px] text-faint">{{ l.hint }}</span>
        </a>
      </div>

      <!-- quick actions: chips that send a message when clicked -->
      <div v-else-if="b.type === 'actions'" class="flex flex-wrap gap-2">
        <button v-for="(a, ai) in b.actions || []" :key="ai" type="button"
          class="press flex items-center gap-1.5 rounded-pill border border-line bg-surface-2/70 px-3.5 py-2 text-[13px] font-medium text-fg transition-colors hover:border-accent hover:bg-accent-soft"
          @click="emit('action', a.send || a.label)">
          <Icon :name="a.icon || 'lucide:arrow-right'" class="size-3.5 text-accent" aria-hidden="true" />{{ a.label }}
        </button>
      </div>

      <!-- choices: expressive clickable cards -->
      <div v-else-if="b.type === 'choices'" class="grid gap-2 sm:grid-cols-2">
        <button v-for="(c, ci) in b.choices || []" :key="ci" type="button"
          class="press flex items-start gap-3 rounded-2xl border border-line bg-surface/70 p-3.5 text-left transition-colors hover:border-accent hover:bg-accent-soft/40"
          @click="emit('action', c.send || c.title)">
          <Icon :name="c.icon || 'lucide:circle-dot'" class="mt-0.5 size-4.5 shrink-0 text-accent" aria-hidden="true" />
          <span class="min-w-0"><span class="block text-[14px] font-medium text-fg">{{ c.title }}</span>
            <span v-if="c.text" class="mt-0.5 block text-[12.5px] leading-relaxed text-muted">{{ c.text }}</span></span>
        </button>
      </div>

      <!-- gauge: one value against a range -->
      <div v-else-if="b.type === 'gauge'" class="rounded-2xl border border-line bg-surface-2/60 p-4">
        <svg viewBox="0 0 200 110" class="h-28 w-full" role="img" :aria-label="b.title || 'gauge'">
          <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke="var(--c-line)" stroke-width="10" />
          <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke="var(--c-accent)" stroke-width="10"
            :stroke-dasharray="`${(Math.min(1, Math.max(1/((b.max ?? 100)/(b.value as number ?? 0)) , 0)) * Math.PI * 80).toFixed(1)} 999`" />
        </svg>
        <p class="-mt-2 text-center text-xl font-semibold text-fg tabular-nums">{{ b.value }}</p>
        <p class="text-center text-[12px] text-faint">{{ b.title }}<template v-if="b.max"> · of {{ b.max }}</template></p>
      </div>

      <!-- donut -->
      <UiCard v-else-if="b.type === 'donut'" class="p-4">
        <div class="flex items-center gap-5">
          <svg viewBox="0 0 100 100" class="size-28 shrink-0" role="img" :aria-label="b.title || 'donut'">
            <circle cx="50" cy="50" r="40" fill="none" stroke="var(--c-surface-3)" stroke-width="14" />
            <circle v-for="(arc, ai) in donutArcs(b.segments || [])" :key="ai" cx="50" cy="50" r="40" fill="none" :stroke="arc.color" stroke-width="14"
              :stroke-dasharray="`${(arc.sweep / 360) * 251.3} 251.3`" :transform="`rotate(${arc.start - 90} 50 50)`" />
            <text x="50" y="54" text-anchor="middle" class="fill-current text-fg" font-size="16" font-weight="600">{{ donutTotal }}</text>
          </svg>
          <ul class="flex min-w-0 flex-col gap-1.5 text-[13px]">
            <li v-for="(arc, ai) in donutArcs(b.segments || [])" :key="ai" class="flex items-center gap-2">
              <span class="size-2.5 rounded-full" :style="{ background: arc.color }" /><span class="truncate text-fg">{{ arc.label }}</span>
              <span class="ml-auto pl-2 text-faint tabular-nums">{{ Math.round((arc.value / donutTotal) * 100) }}%</span>
            </li>
          </ul>
        </div>
        <p v-if="b.title" class="mt-2 text-[13px] font-medium text-fg">{{ b.title }}</p>
      </UiCard>

      <!-- heatmap: weeks × weekdays -->
      <UiCard v-else-if="b.type === 'heatmap'" class="p-4">
        <div class="flex justify-between"><p class="text-[13px] font-medium text-fg">{{ b.title }}</p><span class="text-[11px] text-faint">less → more</span></div>
        <div class="mt-2 grid grid-cols-7 gap-1">
          <span v-for="d in ['M','T','W','T','F','S','S']" :key="d" class="text-center text-[10px] text-faint">{{ d }}</span>
          <span v-for="(cell, ci) in b.cells || []" :key="ci" :class="['aspect-square rounded-[4px]', heatLevel(cell.value)]" :title="cell.value == null ? 'No data' : String(cell.value)" />
        </div>
      </UiCard>

      <!-- kanban -->
      <div v-else-if="b.type === 'kanban'" class="grid gap-2 overflow-x-auto sm:grid-cols-3">
        <div v-for="(col, ci) in kanbanColumns(b)" :key="ci" class="min-w-44 rounded-2xl border border-line bg-surface/60 p-3">
          <p class="mb-2 flex items-center justify-between text-[12px] font-semibold tracking-wide text-faint uppercase">{{ col.title }}<span class="text-fg">{{ col.items.length }}</span></p>
          <div class="flex flex-col gap-1.5">
            <p v-for="(it, ii) in col.items" :key="ii" class="rounded-xl border border-line bg-surface-2/70 px-2.5 py-1.5 text-[12.5px] text-fg">{{ it }}</p>
          </div>
        </div>
      </div>

      <!-- quote -->
      <blockquote v-else-if="b.type === 'quote'" class="rounded-2xl border-l-4 border-accent bg-accent-soft/40 py-3 pr-4 pl-4">
        <p class="text-[15px] leading-relaxed text-fg italic">“{{ b.text }}”</p>
        <p v-if="b.by" class="mt-1.5 text-[12px] text-faint">— {{ b.by }}</p>
      </blockquote>

      <!-- audio player -->
      <div v-else-if="b.type === 'audio' && b.src" class="rounded-2xl border border-line bg-surface-2/60 p-3">
        <p class="mb-1.5 flex items-center gap-2 text-[12.5px] text-muted"><Icon name="lucide:volume-2" class="size-4 text-accent" aria-hidden="true" />{{ b.title || 'Audio' }}</p>
        <audio :src="b.src" controls preload="metadata" class="w-full" />
      </div>

      <!-- unified diff -->
      <div v-else-if="b.type === 'diff'" class="overflow-hidden rounded-2xl border border-line">
        <pre class="max-h-72 overflow-auto bg-surface-2 p-3 font-mono text-[12px] leading-relaxed"><code>
<span v-for="(line, li) in (b.diff || b.text || '').split('\n')" :key="li" :class="line.startsWith('+') ? 'text-success' : line.startsWith('-') ? 'text-danger' : line.startsWith('@@') ? 'text-accent' : 'text-muted'">{{ line }}
</span></code></pre>
      </div>

      <!-- map (OpenStreetMap embed from coordinates) -->
      <div v-else-if="b.type === 'map' && osmSrc(b)" class="overflow-hidden rounded-2xl border border-line">
        <iframe :src="osmSrc(b)!" loading="lazy" class="h-56 w-full" title="Map" />
        <div class="flex items-center justify-between bg-surface-2 px-3 py-2 text-[12px] text-faint">
          <span>{{ b.title || 'Map' }}</span><a :href="`https://www.openstreetmap.org/?mlat=${b.lat}&mlon=${b.lon}#map=${b.zoom ?? 12}`" target="_blank" rel="noopener noreferrer" class="text-accent underline-offset-2 hover:underline">Open</a>
        </div>
      </div>

      <!-- generic embed (sandboxed, no same-origin) -->
      <div v-else-if="b.type === 'embed' && b.embed && /^https:\/\//.test(b.embed)" class="overflow-hidden rounded-2xl border border-line">
        <iframe :src="b.embed" sandbox="allow-scripts allow-popups" loading="lazy" class="h-72 w-full bg-white" :title="b.title || 'Embed'" />
      </div>

      <template v-else-if="b.type === 'embed'" />

      <!-- raw HTML artifact: only when the user opted in (Settings → Appearance) -->
      <iframe v-else-if="b.type === 'html' && b.html && htmlOn" :srcdoc="b.html" sandbox="allow-scripts" class="h-72 w-full rounded-2xl border border-line bg-white" />
    </template>
  </div>
</template>
