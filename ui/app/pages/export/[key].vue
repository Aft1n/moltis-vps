<script setup lang="ts">
// Local print-friendly reader for a chat: /export/<key> renders the conversation cleanly and
// "Export as PDF" uses window.print() with a print stylesheet (share links stay server-owned).
import { fetchHistory, historyToMessages, type ChatMessage, type HistoryEntry } from '~/api/chat'
import { useSessions } from '~/api/sessions'
import { errMsg } from '~/api/shared'
import { exportHtmlDocument, readableAssistantMarkdown } from '~/utils/exportChat'
import { renderMarkdown } from '~/utils/markdown'

definePageMeta({ layout: 'blank' })

const route = useRoute()
const sessions = useSessions()
const key = computed(() => decodeURIComponent(String(route.params.key ?? 'main')))
const loading = ref(true)
const error = ref<string | null>(null)
const messages = shallowRef<ChatMessage[]>([])

const title = computed(() => {
  const s = sessions.sessions.value.find((x) => x.key === key.value)
  return s?.label || (key.value === 'main' ? 'Launchpad' : 'Chat')
})
useHead({ title: () => `${title.value} · Export` })

const reader = computed(() => messages.value.map((m) => ({
  id: m.id,
  role: m.role as 'user' | 'assistant',
  at: m.createdAt,
  userText: m.role === 'user' ? m.text : '',
  assistantText: m.role === 'assistant' ? readableAssistantMarkdown(m.text) : '',
})).filter((m) => (m.role === 'user' ? m.userText.trim() : m.assistantText.trim())))

async function load() {
  loading.value = true
  error.value = null
  try {
    const entries: HistoryEntry[] = []
    let cursor: number | null = null
    for (let page = 0; page < 100; page++) {
      const res = await fetchHistory(key.value, { cursor, limit: 500 })
      entries.push(...res.history)
      if (!res.hasMore || res.nextCursor === null || res.nextCursor === cursor) break
      cursor = res.nextCursor
    }
    entries.sort((a, b) => (a.historyIndex ?? a.messageIndex ?? 0) - (b.historyIndex ?? b.messageIndex ?? 0))
    messages.value = historyToMessages(entries, key.value)
      .filter((m) => m.role === 'user' || m.role === 'assistant')
  } catch (e) {
    error.value = errMsg(e, 'Could not load this chat')
  } finally {
    loading.value = false
  }
}

function printPage() {
  window.print()
}

function downloadHtml() {
  const body = reader.value.map((m) => {
    if (m.role === 'user') {
      const p = m.userText.split('\n').map((l) => `<p>${l.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] ?? c))}</p>`).join('')
      return `<article class="msg user"><div class="role">You</div>${p}</article>`
    }
    return `<article class="msg assistant"><div class="role">Assistant</div>${renderMarkdown(m.assistantText)}</article>`
  }).join('\n')
  const html = exportHtmlDocument(title.value, body)
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${title.value.replace(/[^\w\- ]+/g, '').trim() || 'chat'}.html`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1200)
}

function stamp(at: number) {
  if (!at) return ''
  return new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

onMounted(async () => {
  await load()
  if (route.query.print === '1' && !error.value) {
    await nextTick()
    setTimeout(() => window.print(), 250)
  }
})
</script>

<template>
  <div class="export-reader min-h-dvh bg-bg text-fg">
    <header class="no-print sticky top-0 z-10 flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface/90 px-4 py-3 backdrop-blur sm:px-6">
      <NuxtLink :to="`/c/${encodeURIComponent(key)}`" class="press inline-flex h-9 items-center gap-1.5 rounded-pill px-2.5 text-[13px] text-muted hover:bg-surface-2 hover:text-fg">
        <Icon name="lucide:arrow-left" class="size-4" aria-hidden="true" />Back to chat
      </NuxtLink>
      <h1 class="min-w-0 flex-1 truncate px-1 text-[15px] font-semibold">{{ title }}</h1>
      <UiButton size="sm" variant="ghost" icon="lucide:download" :disabled="!reader.length" @click="downloadHtml">Download HTML</UiButton>
      <UiButton size="sm" variant="solid" icon="lucide:printer" :disabled="!reader.length" @click="printPage">Export as PDF</UiButton>
    </header>

    <div class="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <div v-if="loading" class="flex flex-col gap-4">
        <UiSkeleton class="h-8 w-1/3" />
        <UiSkeleton class="h-20" />
        <UiSkeleton class="h-32" />
      </div>
      <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load this chat" :text="error">
        <template #action><UiButton icon="lucide:rotate-ccw" @click="load">Try again</UiButton></template>
      </UiEmpty>
      <UiEmpty v-else-if="!reader.length" icon="lucide:file-text" title="Nothing to export yet" text="This chat has no messages that can be printed." />
      <article v-else class="export-doc flex flex-col gap-7">
        <div class="hidden print:block">
          <h1 class="text-2xl font-semibold">{{ title }}</h1>
          <p class="mt-1 text-[13px]">Exported from Moltis</p>
        </div>
        <section v-for="m in reader" :key="m.id" class="export-msg flex flex-col gap-2" :class="`export-${m.role}`">
          <div class="flex items-center gap-2 text-[11px] font-semibold tracking-[0.06em] text-faint uppercase">
            <span>{{ m.role === 'user' ? 'You' : 'Assistant' }}</span>
            <span v-if="m.at" class="font-normal normal-case tracking-normal opacity-70">{{ stamp(m.at) }}</span>
          </div>
          <div v-if="m.role === 'user'" class="max-w-full rounded-2xl bg-surface-2 px-4 py-2.5 text-[15px] leading-relaxed break-words whitespace-pre-wrap text-fg">{{ m.userText }}</div>
          <ChatMarkdown v-else :text="m.assistantText" />
        </section>
      </article>
    </div>
  </div>
</template>

<style>
@media print {
  html, body, #__nuxt { height: auto !important; overflow: visible !important; background: #fff !important; }
  .export-reader { min-height: 0 !important; background: #fff !important; color: #111 !important; }
  .export-reader .no-print { display: none !important; }
  .export-reader .export-doc { max-width: none !important; padding: 0 !important; }
  .export-reader .export-msg { break-inside: avoid; page-break-inside: avoid; }
  .export-reader .export-user > div:last-child { background: #f4f1ec !important; color: #111 !important; }
  .export-reader * { color: #111 !important; background: transparent !important; box-shadow: none !important; }
  .export-reader .export-user > div:last-child { background: #f4f1ec !important; }
  .export-reader table { border-collapse: collapse; width: 100%; }
  .export-reader th, .export-reader td { border: 1px solid #ccc !important; padding: 6px 8px; }
  .export-reader a { text-decoration: underline; }
  .export-reader pre { border: 1px solid #ccc; padding: 8px; white-space: pre-wrap; }
}
</style>
