<script setup lang="ts">
// Renders agent-authored UI blocks (see app/utils/genui.ts) with the app's design tokens.
// Data-only: JSON in, curated components out. Raw HTML artifacts are opt-in (Settings → Appearance).
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ blocks: GenBlock[] }>()
const emit = defineEmits<{ image: [url: string] }>()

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

const htmlOn = ref(false)
onMounted(() => { try { htmlOn.value = localStorage.getItem('moltis-genui') === 'html' } catch { /* private mode */ } })
</script>

<template>
  <div class="flex flex-col gap-2.5">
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

      <!-- raw HTML artifact: only when the user opted in (Settings → Appearance) -->
      <iframe v-else-if="b.type === 'html' && b.html && htmlOn" :srcdoc="b.html" sandbox="allow-scripts" class="h-72 w-full rounded-2xl border border-line bg-white" />
    </template>
  </div>
</template>
