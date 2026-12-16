<script setup lang="ts">
// Card detail sheet: shows only fields the card does not already draw, plus an explicit
// on-demand disposable side question whose answer streams in and is cached per (session, card).
import type { GenBlock } from '~/utils/genui'
import { errMsg } from '~/api/shared'
import { useSessions } from '~/api/sessions'
import { useProjects } from '~/api/projects'
import { useToast } from '~/composables/useToast'
import { useChatStore } from '~/stores/chat'
import {
  buildRecap, promoteEphemeralToSidechat, type EphemeralThread,
} from '~/utils/ephemeral'
import { getCardDetailCache, setCardDetailCache } from '~/utils/cardDetailCache'
import {
  buildCardDetailPrompt, cardDetailCacheKey, cardDetailCopyText, cardDetailHash, cardDetailPrimaryUrl,
  cardDetailQuote, cardDetailTitle, cardDetailTypeLabel, detailItemFor, extraDetailFor,
  type CardDetailKind,
} from '~/utils/genui-detail'

const props = defineProps<{
  block: GenBlock
  kind: CardDetailKind
  itemIndex?: number
  sessionKey: string
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ action: [text: string]; image: [url: string, all?: { url: string; name?: string }[]] }>()

const { rpc } = useMoltis()
const toast = useToast()
const { copy } = useClipboard({ copiedDuring: 1600, legacy: true })
const sessions = useSessions()
const { patch: patchSession, remove: removeSession } = sessions
const { projects } = useProjects()
const chat = useChatStore()

const idx = computed(() => props.itemIndex ?? 0)
const item = computed(() => detailItemFor(props.kind, props.block, idx.value))
const extra = computed(() => extraDetailFor(props.kind, item.value, props.block))
const title = computed(() => cardDetailTitle(props.kind, item.value, props.block))
const typeLabel = computed(() => cardDetailTypeLabel(props.kind))
const primaryUrl = computed(() => cardDetailPrimaryUrl(props.kind, item.value, props.block))
const cacheKey = computed(() => cardDetailCacheKey(props.sessionKey, cardDetailHash(props.kind, item.value, props.block, idx.value)))

const session = computed(() => sessions.sessions.value.find((s) => s.key === props.sessionKey) || null)
const project = computed(() => projects.value.find((p) => p.id === (session.value?.projectId ?? '')) || null)

const answer = ref('')
const answerAt = ref(0)
const asking = ref(false)
const streaming = ref(false)
const loadingCache = ref(false)
const fromCache = ref(false)
const error = ref('')
let seq = 0

function resetAnswer() {
  seq++
  answer.value = ''
  answerAt.value = 0
  asking.value = false
  streaming.value = false
  fromCache.value = false
  error.value = ''
}

watch([open, cacheKey], async ([isOpen]) => {
  resetAnswer()
  if (!isOpen) return
  const token = ++seq
  loadingCache.value = true
  const cached = await getCardDetailCache(cacheKey.value).catch(() => null)
  if (token !== seq) return
  loadingCache.value = false
  if (cached?.text) {
    answer.value = cached.text
    answerAt.value = cached.updatedAt
    fromCache.value = true
  }
}, { immediate: true })
onBeforeUnmount(() => { seq++ })

function cardPrompt(): string {
  const recap = buildRecap(chat.messages, chat.messages.length, 6).lines
  return buildCardDetailPrompt(props.kind, item.value, props.block, {
    chatTitle: session.value?.title ?? undefined,
    project: project.value?.label ?? undefined,
    recap,
  })
}

async function ask() {
  if (asking.value) return
  error.value = ''
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    error.value = answer.value ? 'You are offline — showing the saved answer.' : 'You are offline. Connect to look this up.'
    return
  }
  const token = ++seq
  asking.value = true
  streaming.value = true
  fromCache.value = false
  answer.value = ''
  answerAt.value = 0
  const id = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
  const backingKey = `session:eph-detail-${id}`
  // Hidden one-shot session keeps the main chat untouched; deleted again once answered.
  void patchSession(backingKey, { label: `↳ Card · ${title.value}`.slice(0, 80), archived: true }).catch(() => {})
  try {
    const res = await rpc<{ text?: string } | string>('chat.send_sync', {
      text: cardPrompt(),
      _ephemeral: true,
      _tool_policy: { deny: ['*'] },
      _session_key: backingKey,
    }, 300_000)
    if (token !== seq) return
    const full = (typeof res === 'string' ? res : res?.text) || ''
    if (!full.trim()) {
      error.value = 'The assistant returned an empty answer. Try again or ask in the main chat.'
      return
    }
    // Persist the full answer before revealing it, so closing mid-reveal still warms the cache.
    const now = Date.now()
    answerAt.value = now
    void setCardDetailCache(cacheKey.value, { text: full, updatedAt: now }).catch(() => {})
    const chunk = 28
    for (let i = 0; i < full.length; i += chunk) {
      if (token !== seq) return
      answer.value = full.slice(0, i + chunk)
      await new Promise((r) => setTimeout(r, 16))
    }
    if (token !== seq) return
    answer.value = full
    streaming.value = false
  } catch (e) {
    if (token === seq) error.value = `Couldn't fetch more: ${errMsg(e)}`
  } finally {
    if (token === seq) {
      asking.value = false
      streaming.value = false
    }
    void removeSession(backingKey, { force: true }).catch(() => {})
  }
}

function openImage(url: string) {
  emit('image', url, extra.value.images.map((i) => ({ url: i.url, name: i.name })))
}

function askInMainChat() {
  emit('action', cardDetailQuote(props.kind, item.value, props.block))
  open.value = false
}

async function copyDetail() {
  try {
    await copy(cardDetailCopyText(props.kind, item.value, props.block, extra.value, answer.value))
    toast.success('Copied', 'Card details are on your clipboard.')
  } catch {
    toast.error("Couldn't copy")
  }
}

function continueInSideChat() {
  if (!answer.value.trim()) return
  const now = Date.now()
  const threadTitle = `Card · ${title.value}`.slice(0, 40)
  const thread: EphemeralThread = {
    id: `card-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    title: threadTitle,
    sourceSessionKey: props.sessionKey,
    selection: title.value,
    sourceExcerpt: `${typeLabel.value} · ${title.value}`,
    createdAt: now,
  }
  promoteEphemeralToSidechat(thread, [
    { role: 'user', text: `Tell me more about ${title.value}.`, at: answerAt.value || now },
    { role: 'assistant', text: answer.value, at: answerAt.value || now },
  ], threadTitle)
  toast.success('Continued in side chat', 'Find it in Canvas — this chat is unchanged.')
  open.value = false
  try { window.dispatchEvent(new CustomEvent('moltis:btw', { detail: { question: '' } })) } catch { /* SSR */ }
}

function onAnswerAction(t: string) {
  emit('action', t)
  open.value = false
}
</script>

<template>
  <UiSheet v-model:open="open" :title="title" :description="typeLabel" side="right">
    <div v-if="item" class="flex min-w-0 flex-col gap-3" data-testid="card-detail">
      <p v-if="extra.description" class="text-[13px] leading-relaxed break-words whitespace-pre-wrap text-muted">{{ extra.description }}</p>

      <dl v-if="extra.pairs.length" class="grid min-w-0 gap-x-4 gap-y-2 rounded-2xl border border-line bg-surface-2/40 p-3.5 text-[13px] sm:grid-cols-[minmax(5.5rem,auto)_1fr]">
        <template v-for="(p, pi) in extra.pairs" :key="pi">
          <dt class="text-[12px] text-faint sm:pt-px">{{ p.k }}</dt>
          <dd class="min-w-0 break-words text-fg sm:text-right">{{ p.v }}</dd>
        </template>
      </dl>

      <section v-if="extra.points.length" class="min-w-0">
        <p class="mb-1.5 text-[11px] font-semibold tracking-wide text-faint uppercase">Good to know</p>
        <ul class="flex flex-col gap-1.5">
          <li v-for="(p, pi) in extra.points" :key="pi" class="flex gap-2 text-[13px] leading-relaxed text-muted">
            <span class="shrink-0 text-faint" aria-hidden="true">·</span><span class="min-w-0 break-words">{{ p }}</span>
          </li>
        </ul>
      </section>

      <div v-if="extra.pros.length || extra.cons.length" class="grid min-w-0 gap-2 sm:grid-cols-2">
        <section v-if="extra.pros.length" class="min-w-0 rounded-2xl border border-line bg-surface-2/40 p-3">
          <p class="mb-1 text-[11px] font-semibold tracking-wide text-success uppercase">Pros</p>
          <ul class="flex flex-col gap-1">
            <li v-for="(p, pi) in extra.pros" :key="pi" class="flex gap-1.5 text-[12.5px] leading-relaxed text-muted">
              <span class="shrink-0 text-success" aria-hidden="true">+</span><span class="min-w-0 break-words">{{ p }}</span>
            </li>
          </ul>
        </section>
        <section v-if="extra.cons.length" class="min-w-0 rounded-2xl border border-line bg-surface-2/40 p-3">
          <p class="mb-1 text-[11px] font-semibold tracking-wide text-warning uppercase">Cons</p>
          <ul class="flex flex-col gap-1">
            <li v-for="(p, pi) in extra.cons" :key="pi" class="flex gap-1.5 text-[12.5px] leading-relaxed text-muted">
              <span class="shrink-0 text-warning" aria-hidden="true">−</span><span class="min-w-0 break-words">{{ p }}</span>
            </li>
          </ul>
        </section>
      </div>

      <section v-if="extra.attendees.length" class="min-w-0">
        <p class="mb-1.5 text-[11px] font-semibold tracking-wide text-faint uppercase">Attending</p>
        <div class="flex flex-wrap gap-1.5">
          <span v-for="(a, ai) in extra.attendees" :key="ai" class="max-w-full truncate rounded-pill bg-surface-3 px-2.5 py-1 text-[12px] text-fg">{{ a }}</span>
        </div>
      </section>

      <div v-if="extra.map" class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-line bg-surface-2/40 px-3.5 py-2.5 text-[12.5px]">
        <span class="flex items-center gap-1.5 text-muted">
          <Icon name="lucide:map-pin" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span class="tabular-nums">{{ extra.map.lat.toFixed(4) }}, {{ extra.map.lon.toFixed(4) }}</span>
        </span>
        <a :href="extra.map.href" target="_blank" rel="noopener noreferrer" class="ml-auto shrink-0 text-accent underline underline-offset-2">Open map</a>
      </div>

      <div v-if="extra.links.length" class="flex min-w-0 flex-col gap-1.5">
        <p class="text-[11px] font-semibold tracking-wide text-faint uppercase">Links</p>
        <a v-for="(l, li) in extra.links" :key="li" :href="l.href" target="_blank" rel="noopener noreferrer"
          class="press flex min-w-0 items-center gap-2 rounded-xl border border-line bg-surface/60 px-3 py-2 text-[13px] hover:border-accent/50"
          :aria-label="l.hint ? `${l.label} (${l.hint})` : l.label">
          <Icon name="lucide:arrow-up-right" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span class="min-w-0 flex-1 break-words text-fg">{{ l.label }}<span v-if="l.hint" class="mt-0.5 block text-[11.5px] text-faint">{{ l.hint }}</span></span>
        </a>
      </div>

      <div v-if="extra.sources.length" class="flex min-w-0 flex-col gap-1.5">
        <p class="text-[11px] font-semibold tracking-wide text-faint uppercase">Sources</p>
        <a v-for="(s, si) in extra.sources" :key="si" :href="s.url" target="_blank" rel="noopener noreferrer"
          class="press flex min-w-0 flex-col gap-0.5 rounded-xl border border-line bg-surface/60 px-3 py-2 text-[13px] hover:border-accent/50">
          <span class="flex min-w-0 items-center gap-1.5 text-fg">
            <Icon name="lucide:library" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span class="min-w-0 truncate">{{ s.title }}</span>
          </span>
          <span v-if="s.site || s.date" class="break-all text-[11.5px] text-faint">{{ s.site }}<template v-if="s.site && s.date"> · </template>{{ s.date }}</span>
          <span v-if="s.snippet" class="text-[12px] leading-relaxed text-muted">{{ s.snippet }}</span>
        </a>
      </div>

      <div v-if="extra.images.length" class="min-w-0">
        <p class="mb-1.5 text-[11px] font-semibold tracking-wide text-faint uppercase">Images</p>
        <div class="grid grid-cols-2 gap-2">
          <button v-for="(img, ii) in extra.images" :key="ii" type="button" class="press overflow-hidden rounded-xl border border-line bg-surface-3"
            :aria-label="`Open image ${img.name || ii + 1}`" @click="openImage(img.url)">
            <img :src="img.url" :alt="img.name || 'Card image'" class="aspect-[16/10] w-full object-cover" loading="lazy" decoding="async">
          </button>
        </div>
      </div>

      <p v-if="!extra.hasExtra" data-testid="detail-empty" class="rounded-2xl border border-dashed border-line bg-surface-2/30 px-3.5 py-3 text-[12.5px] leading-relaxed text-muted">
        Nothing extra is stored on this card — it already shows what the reply included. Ask below for fresh detail.
      </p>

      <section class="min-w-0 rounded-2xl border border-line bg-surface-2/40 p-3.5" aria-label="More from the assistant">
        <div class="flex min-w-0 items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-[13px] font-medium text-fg">More from the assistant</p>
            <p class="text-[11.5px] text-faint">Fetched on demand · not added to this chat</p>
          </div>
          <UiButton v-if="answer && !asking && !loadingCache" size="sm" variant="soft" icon="lucide:refresh-cw" @click="ask">Refresh</UiButton>
        </div>

        <div v-if="loadingCache" class="mt-3 flex items-center gap-2 text-[12.5px] text-muted" role="status">
          <UiSpinner :size="14" />Checking saved notes…
        </div>
        <div v-else-if="asking && !answer" class="mt-3 flex items-center gap-2 text-[12.5px] text-muted" role="status" aria-live="polite">
          <UiSpinner :size="14" />Looking into this…
        </div>
        <div v-else-if="answer" class="mt-3 min-w-0" data-testid="card-detail-answer">
          <ChatMarkdown :text="answer" :streaming="streaming" class="detail-answer" @image="(u) => emit('image', u)" @action="onAnswerAction" />
          <p v-if="fromCache && !asking" class="mt-2 text-[11px] text-faint">Saved from an earlier lookup.</p>
        </div>
        <div v-else class="mt-3">
          <UiButton variant="solid" icon="lucide:sparkles" class="w-full sm:w-auto" @click="ask">Tell me more</UiButton>
          <p class="mt-1.5 text-[11.5px] leading-relaxed text-faint">Asks a disposable side question with this card's context; your main chat stays unchanged.</p>
        </div>
        <p v-if="error" class="mt-2 text-[12px] leading-relaxed text-danger" role="alert">{{ error }}</p>
      </section>
    </div>

    <template #footer>
      <div class="flex w-full min-w-0 flex-wrap items-center gap-2">
        <UiButton v-if="primaryUrl" size="sm" variant="soft" icon="lucide:external-link" :to="primaryUrl" target="_blank" rel="noopener noreferrer">Open link</UiButton>
        <UiButton v-if="answer && !asking" size="sm" variant="soft" icon="lucide:messages-square" @click="continueInSideChat">Continue in side chat</UiButton>
        <UiButton size="sm" variant="soft" icon="lucide:message-square" @click="askInMainChat">Ask in main chat</UiButton>
        <UiButton size="sm" variant="ghost" icon="lucide:copy" @click="copyDetail">Copy</UiButton>
      </div>
    </template>
  </UiSheet>
</template>

<style scoped>
.detail-answer :deep(.md) { font-size: 13.5px; line-height: 1.55; }
.detail-answer :deep(.md p) { margin: 0.35em 0; }
.detail-answer :deep(.md ul), .detail-answer :deep(.md ol) { margin: 0.35em 0; padding-left: 1.15em; }
</style>
