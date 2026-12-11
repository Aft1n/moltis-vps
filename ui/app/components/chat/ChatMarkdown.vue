<script lang="ts">
import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: true })
const esc = md.utils.escapeHtml
md.renderer.rules.fence = (tokens, idx) => {
  const t = tokens[idx]!
  const lang = (t.info || '').trim().split(/\s+/)[0] || ''
  return `<div class="md-code"><div class="md-code-bar"><span>${esc(lang || 'text')}</span><button type="button" class="md-copy" data-copy aria-label="Copy code">Copy</button></div><pre><code${lang ? ` class="language-${esc(lang)}" data-lang="${esc(lang)}"` : ''}>${esc(t.content)}</code></pre></div>`
}
md.renderer.rules.table_open = () => '<div class="md-table"><table>'
md.renderer.rules.table_close = () => '</table></div>'

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
  if (node.tagName === 'IMG') {
    node.setAttribute('loading', 'lazy')
    node.setAttribute('decoding', 'async')
  }
})

export function renderMarkdown(text: string) {
  return DOMPurify.sanitize(md.render(text), { ADD_ATTR: ['target'] })
}

type Highlighter = (code: string, lang: string) => Promise<string>
let highlighter: Promise<Highlighter> | null = null
function getHighlighter() {
  highlighter ??= import('shiki').then((m) => (code: string, lang: string) =>
    m.codeToHtml(code, { lang, themes: { light: 'vitesse-light', dark: 'vitesse-dark' }, defaultColor: false }))
  return highlighter
}
</script>

<script setup lang="ts">
import { parseGenUi, splitGenUi, type GenBlock } from '~/utils/genui'
import { blocksMedia, markBroken, type Media } from '~/utils/media'

const props = defineProps<{ text: string; streaming?: boolean }>()
const genEnabled = ref(true)
const genVariant = ref<'native' | 'a2ui'>('native')
const tick = ref(0)
interface Segment { kind: 'md' | 'ui' | 'ui-error' | 'ui-loading'; html?: string; blocks?: GenBlock[]; raw?: string }
const segments = computed<Segment[]>(() => {
  if (!genEnabled.value) return [{ kind: 'md', html: renderMarkdown(props.text || '') }]
  const out: Segment[] = []
  for (const seg of splitGenUi(props.text || '', { streaming: !!props.streaming })) {
    if (seg.kind === 'md') out.push({ kind: 'md', html: renderMarkdown(seg.text) })
    else if (seg.kind === 'ui-loading') {
      // While the fence is still arriving nothing of it may be shown; on a finished stream,
      // parse/repair it (a truncated fence may still yield blocks) or fall back to the card.
      if (props.streaming) { out.push({ kind: 'ui-loading' }); continue }
      const blocks = parseGenUi(seg.text)
      out.push(blocks.length ? { kind: 'ui', blocks } : { kind: 'ui-error', raw: seg.text })
    } else {
      const blocks = parseGenUi(seg.text)
      // Never let a malformed fence leak into the prose: show a compact card instead.
      out.push(blocks.length ? { kind: 'ui', blocks } : { kind: 'ui-error', raw: seg.text })
    }
  }
  return out
})
onMounted(() => { try {
    genEnabled.value = localStorage.getItem('moltis-genui-enabled') !== '0'
    genVariant.value = localStorage.getItem('moltis-genui') === 'a2ui' ? 'a2ui' : 'native'
  } catch { /* private mode */ } })
const emit = defineEmits<{ image: [src: string, all?: Media[]]; action: [text: string] }>()
const root = useTemplateRef<HTMLElement>('root')
const html = ref('')
let raf = 0

function render() {
  raf = 0
  html.value = renderMarkdown(props.text || '')
}
// While streaming, coalesce re-renders to one per frame.
watch(() => props.text, () => {
  if (!props.streaming) return render()
  if (!raf) raf = requestAnimationFrame(render)
}, { immediate: true })
onBeforeUnmount(() => cancelAnimationFrame(raf))

async function highlight() {
  if (props.streaming || !root.value) return
  const blocks = root.value.querySelectorAll<HTMLElement>('pre code[data-lang]:not([data-hl])')
  if (!blocks.length) return
  const hl = await getHighlighter()
  for (const code of blocks) {
    code.dataset.hl = '1'
    try {
      const out = await hl(code.textContent ?? '', code.dataset.lang!)
      const wrap = document.createElement('div')
      wrap.innerHTML = out
      const pre = wrap.firstElementChild as HTMLElement | null
      if (pre) code.parentElement?.replaceWith(pre)
    } catch { /* unknown language: keep plain */ }
  }
}
watch([segments, tick, () => props.streaming], () => nextTick(highlight), { flush: 'post', deep: true })
onMounted(highlight)

const toast = useToast()
function copyRaw(raw?: string) {
  if (!raw) return
  navigator.clipboard?.writeText(raw).then(
    () => toast.success('Raw UI data copied'),
    () => toast.error('Could not copy'),
  )
}
// Every image this reply can show, so the viewer opens with the whole set and swiping works.
function replyImages(): Media[] {
  const out: Media[] = []
  for (const seg of segments.value) {
    if (seg.kind === 'ui') out.push(...blocksMedia(seg.blocks ?? []))
    else if (seg.html) {
      for (const m of seg.html.matchAll(/<img[^>]+src="([^"]+)"/g)) out.push({ url: m[1]!.replace(/&amp;/g, '&') })
    }
  }
  return out
}

function onClick(e: MouseEvent) {
  const el = e.target as HTMLElement
  const copy = el.closest<HTMLElement>('[data-copy]')
  if (copy) {
    const code = copy.closest('.md-code')?.querySelector('pre')?.textContent ?? ''
    navigator.clipboard?.writeText(code).then(() => {
      copy.textContent = 'Copied'
      setTimeout(() => (copy.textContent = 'Copy'), 1500)
    }, () => toast.error('Could not copy'))
    return
  }
  if (el.tagName === 'IMG') {
    e.preventDefault()
    const src = (el as HTMLImageElement).src
    emit('image', src, replyImages())
  }
}

// An external image the browser refuses (CSP, 404, offline) would collapse to an empty box.
// Markdown is raw HTML, so catch the error at the root and swap the tag for a tappable link.
const BROKEN_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m3 15 5-5 4 4 3-3 6 6"/><path d="m5 5 14 14"/></svg>'
function onError(e: Event) {
  const img = e.target as HTMLImageElement | null
  if (!img || img.tagName !== 'IMG' || img.classList.contains('md-img-broken')) return
  markBroken(img.currentSrc || img.src)
  const link = document.createElement('a')
  link.href = img.currentSrc || img.src
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  link.className = 'md-img-broken'
  const label = document.createElement('span')
  label.textContent = img.alt ? `Image unavailable — ${img.alt}` : 'Image unavailable'
  link.innerHTML = BROKEN_ICON
  link.append(label)
  img.replaceWith(link)
}
</script>

<template>
  <div ref="root" :class="['md', streaming && 'md-streaming']" @click="onClick" @error.capture="onError">
    <template v-for="(seg, si) in segments" :key="si">
      <!-- eslint-disable-next-line vue/no-v-html -- sanitized by DOMPurify -->
      <div v-if="seg.kind === 'md'" v-html="seg.html" />
      <ChatGenUi v-else-if="seg.kind === 'ui' && seg.blocks?.length" :blocks="seg.blocks" :variant="genVariant" class="my-2" @image="(u) => emit('image', u)" @action="(t) => emit('action', t)" />
      <div v-else-if="seg.kind === 'ui-loading'" class="my-2 rounded-2xl border border-line bg-surface-2/60 p-3.5" role="status" aria-live="polite" aria-label="Preparing visuals">
        <p class="flex items-center gap-2 text-[12.5px] text-muted">
          <span class="size-1.5 animate-pulse rounded-full bg-accent" aria-hidden="true" />Preparing visuals…
        </p>
        <span class="mt-2 flex flex-col gap-1.5" aria-hidden="true">
          <span class="h-2 w-3/4 animate-pulse rounded-pill bg-surface-3" />
          <span class="h-2 w-1/2 animate-pulse rounded-pill bg-surface-3" />
        </span>
      </div>
      <div v-else-if="seg.kind === 'ui-error'" class="my-2 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface-2/60 px-3.5 py-3">
        <Icon name="lucide:triangle-alert" class="size-4 shrink-0 text-warning" aria-hidden="true" />
        <span class="min-w-0 flex-1">
          <span class="block text-[13px] font-medium text-fg">Visual content failed to render</span>
          <span class="block text-[12px] text-muted">The reply's UI data was malformed, so it was not shown on the page.</span>
        </span>
        <UiButton size="sm" variant="soft" icon="lucide:copy" @click="copyRaw(seg.raw)">Copy raw JSON</UiButton>
      </div>
    </template>
  </div>
</template>

<style>
.md { font-size: 16px; line-height: 1.65; color: var(--c-fg); overflow-wrap: anywhere; }
.md > :first-child { margin-top: 0; }
.md > :last-child { margin-bottom: 0; }
.md p, .md ul, .md ol, .md blockquote, .md .md-code, .md .md-table, .md pre { margin: 0.7em 0; }
.md h1, .md h2, .md h3, .md h4 { margin: 1.2em 0 0.45em; font-weight: 650; letter-spacing: -0.015em; line-height: 1.25; }
.md h1 { font-size: 1.45em; }
.md h2 { font-size: 1.25em; }
.md h3 { font-size: 1.1em; }
.md ul, .md ol { padding-left: 1.4em; }
.md ul { list-style: disc; }
.md ol { list-style: decimal; }
.md li { margin: 0.25em 0; }
.md li::marker { color: var(--c-accent); }
.md a { color: var(--c-accent); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
.md a:hover { text-decoration-thickness: 2px; }
.md strong { font-weight: 650; }
.md hr { border: 0; height: 1px; background: var(--c-line); margin: 1.4em 0; }
.md blockquote { position: relative; padding: 0.45em 0.9em 0.45em 2.2em; color: var(--c-muted); background: var(--c-surface-2); border-radius: 0.7em; }
.md blockquote::before { content: '“'; position: absolute; left: 0.55em; top: 0.1em; font-size: 1.6em; line-height: 1; color: var(--c-accent); }
.md :not(pre) > code { font-family: var(--font-mono); font-size: 0.86em; background: var(--c-surface-3); padding: 0.12em 0.4em; border-radius: 0.4em; }
.md img { max-width: 100%; height: auto; object-fit: contain; border-radius: 1rem; cursor: zoom-in; border: 1px solid var(--c-line); }
.md .md-img-broken { display: inline-flex; max-width: 100%; align-items: center; gap: 0.4em; padding: 0.35em 0.7em; border: 1px dashed var(--c-line); border-radius: 0.7em; color: var(--c-muted); font-size: 0.92em; text-decoration: none; vertical-align: middle; }
.md .md-img-broken svg { flex: none; }
.md .md-img-broken span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md .md-code { border: 1px solid var(--c-line); border-radius: 1rem; overflow: hidden; background: var(--c-surface-2); }
.md .md-code-bar { display: flex; align-items: center; justify-content: space-between; height: 2.25rem; padding: 0 0.4rem 0 0.9rem; border-bottom: 1px solid var(--c-line); font-family: var(--font-mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--c-faint); }
.md .md-copy { font-family: var(--font-sans); text-transform: none; letter-spacing: 0; font-size: 12px; color: var(--c-muted); padding: 0.3rem 0.7rem; border-radius: 999px; min-height: 28px; }
.md .md-copy:hover { background: var(--c-surface-3); color: var(--c-fg); }
.md pre { margin: 0 !important; padding: 0.9rem; overflow-x: auto; font-size: 13px; line-height: 1.6; background: transparent !important; }
.md pre code { font-family: var(--font-mono); }
.md .shiki span { color: var(--shiki-dark); }
.light .md .shiki span { color: var(--shiki-light); }
.md .md-table { overflow-x: auto; border: 1px solid var(--c-line); border-radius: 1rem; }
.md table { width: 100%; border-collapse: collapse; font-size: 0.92em; }
.md th, .md td { padding: 0.55em 0.85em; text-align: left; border-bottom: 1px solid var(--c-line); }
.md th { font-weight: 600; background: var(--c-surface-2); }
.md tr:last-child td { border-bottom: 0; }
.md-streaming > :last-child::after {
  content: '';
  display: inline-block;
  width: 0.55em;
  height: 0.55em;
  margin-left: 0.25em;
  border-radius: 999px;
  background: var(--c-accent);
  vertical-align: 0.05em;
  animation: md-caret 1s ease-in-out infinite;
}
@keyframes md-caret { 50% { opacity: 0.25; transform: scale(0.7); } }
</style>
