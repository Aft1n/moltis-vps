<script setup lang="ts">
// Canvas: the agent's visual workspace. What it saw and made (screenshots, generative-UI
// artifacts, pages), with raw tool steps folded behind a disclosure. Everything comes from
// the chat timeline; nothing here talks to the server.
import type { ChatMessage } from '~/api/chat'
import { deriveActivity, deriveArtifacts, type ActivityStatus, type BrowserElement } from '~/utils/activity'

const props = defineProps<{
  messages: ChatMessage[]
  sessionKey: string
  status: { replying: boolean; thinking: boolean }
  initialTab?: 'visuals' | 'sources' | 'ask'
  initialQuestion?: string
}>()
const emit = defineEmits<{
  action: [text: string]
  image: [url: string, all: { url: string; name?: string }[]]
  close: []
}>()

const tab = ref<string>(props.initialTab ?? 'visuals')
watch(() => props.initialTab, (v) => { if (v) tab.value = v })
const activity = computed(() => deriveActivity(props.messages))
const artifacts = computed(() => deriveArtifacts(props.messages))
const steps = computed(() => {
  const now = activity.value.current
  return now ? activity.value.steps.filter((s) => s.id !== now.id) : activity.value.steps
})
const hasVisuals = computed(() => activity.value.screenshots.length > 0)
const hasAnything = computed(() => hasVisuals.value || artifacts.value.length > 0)
const genVariant = ref<'native' | 'a2ui'>('native')
onMounted(() => {
  try { genVariant.value = localStorage.getItem('moltis-genui') === 'a2ui' ? 'a2ui' : 'native' }
  catch { /* private mode */ }
})

const orbState = computed(() => (props.status.thinking ? 'thinking' : props.status.replying ? 'speaking' : 'idle'))
const statusLabel = computed(() => (props.status.thinking ? 'Thinking' : props.status.replying ? 'Working' : 'Idle'))
const live = computed(() => !!activity.value.current || props.status.thinking || props.status.replying)
const liveLabel = computed(() => {
  const name = activity.value.current?.name || ''
  if (/^browser/.test(name)) return 'Browsing…'
  if (/web_search|search_web/.test(name)) return 'Searching…'
  if (/web_fetch|fetch_url|read_url/.test(name)) return 'Reading…'
  if (/^exec|^bash|^shell|^process/.test(name)) return 'Running a command…'
  if (/write_file|edit|patch/.test(name)) return 'Editing files…'
  if (/image|draw/.test(name)) return 'Making an image…'
  if (activity.value.current) return `${activity.value.current.label}…`
  return props.status.thinking ? 'Thinking…' : 'Working…'
})

function iconFor(status: ActivityStatus): string {
  return { running: 'lucide:loader-circle', ok: 'lucide:check', error: 'lucide:circle-x', rejected: 'lucide:ban' }[status]
}
function toneFor(status: ActivityStatus): string {
  return { running: 'text-accent', ok: 'text-success', error: 'text-danger', rejected: 'text-warning' }[status]
}
function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url }
}
function pathOf(url: string): string {
  try {
    const u = new URL(url)
    return u.pathname === '/' && !u.search ? '' : u.pathname + u.search
  } catch { return '' }
}

const allShots = computed(() => activity.value.screenshots.map((s) => ({ url: s.url, name: s.title })))
const toast = useToast()
const { copy } = useClipboard({ copiedDuring: 1600, legacy: true })
async function copyJson(raw: string) {
  try {
    await copy(raw)
    toast.success('Artifact copied', 'The JSON is on your clipboard.')
  } catch {
    toast.error("Couldn't copy the artifact")
  }
}
function openImage(url: string) {
  emit('image', url, allShots.value)
}
function askScreenshot() {
  emit('action', 'Use the browser: take a screenshot of the current page and show it.')
}
function askClick(el: BrowserElement) {
  const text = el.text || el.placeholder || ''
  emit('action', `Use the browser: click element ${el.ref}${text ? ` (${text})` : ''}.`)
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-surface/40">
    <header class="flex items-center gap-2.5 border-b border-line px-3 py-2.5">
      <UiOrb :state="orbState" :size="30" />
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">
          <h2 class="text-[15px] font-semibold tracking-tight text-fg">Canvas</h2>
          <UiBadge :tone="status.thinking || status.replying ? 'accent' : 'neutral'" dot>{{ statusLabel }}</UiBadge>
        </div>
        <p class="truncate text-xs text-faint">{{ activity.current?.label || 'Screens, artifacts and pages' }}</p>
      </div>
      <UiIconButton icon="lucide:x" label="Close Canvas" size="sm" @click="emit('close')" />
    </header>

    <UiTabs
      v-model="tab"
      class="px-2"
      :tabs="[
        { value: 'visuals', label: 'Visuals', icon: 'lucide:image' },
        { value: 'sources', label: 'Sources', icon: 'lucide:link-2', count: activity.sources.length || undefined },
        { value: 'ask', label: 'Ask', icon: 'lucide:message-circle-question' },
      ]"
    />

    <div v-if="tab === 'visuals'" class="scroll-y min-h-0 flex-1">
      <div class="flex flex-col gap-3 px-3 py-3">
        <div v-if="live" class="flex items-center gap-2 rounded-2xl border border-accent/30 bg-accent-soft/30 px-3 py-2">
          <UiSpinner :size="14" />
          <span class="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{{ liveLabel }}</span>
          <span class="shrink-0 text-[11px] tabular-nums text-faint">{{ activity.steps.length }} steps</span>
        </div>

        <section v-if="hasVisuals" class="flex flex-col gap-2">
          <div class="flex items-baseline justify-between px-1">
            <h3 class="text-[10.5px] font-semibold tracking-wider text-faint uppercase">Screenshots</h3>
            <span class="text-[11px] tabular-nums text-faint">{{ activity.screenshots.length }}</span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button
              v-for="s in activity.screenshots"
              :key="s.url"
              type="button"
              class="press group min-w-0 overflow-hidden rounded-xl border border-line bg-surface-2 text-left transition-colors hover:border-line-strong"
              :aria-label="`Open screenshot ${s.title || ''}`"
              @click="openImage(s.url)"
            >
              <img :src="s.url" :alt="s.title || 'Screenshot'" class="block h-20 w-full bg-surface-3 object-cover" loading="lazy" decoding="async">
              <span class="flex items-center gap-1.5 border-t border-line px-2 py-1.5">
                <span class="min-w-0 flex-1 truncate text-[11px] text-faint">{{ s.title || 'Screenshot' }}</span>
                <span class="shrink-0 text-[10.5px] font-semibold text-accent">Open</span>
              </span>
            </button>
          </div>
          <UiButton block size="sm" variant="soft" icon="lucide:camera" @click="askScreenshot">Ask for a screenshot</UiButton>
        </section>

        <section v-if="artifacts.length" class="flex flex-col gap-2">
          <h3 class="px-1 text-[10.5px] font-semibold tracking-wider text-faint uppercase">Artifacts</h3>
          <UiCard v-for="a in artifacts" :key="a.id" :padded="false" class="overflow-hidden">
            <div class="flex items-center justify-between gap-2 border-b border-line bg-surface-2/50 px-2.5 py-1">
              <span class="min-w-0 truncate text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                {{ a.blocks.length }} block{{ a.blocks.length === 1 ? '' : 's' }}
              </span>
              <button
                type="button"
                class="press shrink-0 rounded-pill px-2 py-1 text-[10.5px] font-semibold text-accent hover:bg-surface-3"
                @click="copyJson(a.raw)"
              >
                Copy JSON
              </button>
            </div>
            <div class="scroll-y max-h-[22rem] px-1 py-1.5">
              <ChatGenUi :blocks="a.blocks" :variant="genVariant" @image="(u) => openImage(u)" @action="(t) => emit('action', t)" />
            </div>
          </UiCard>
        </section>

        <section v-if="activity.sources.length" class="flex flex-col gap-1.5">
          <div class="flex items-baseline justify-between px-1">
            <h3 class="text-[10.5px] font-semibold tracking-wider text-faint uppercase">Pages visited</h3>
            <button type="button" class="press rounded-pill px-1.5 text-[11px] text-accent hover:underline" @click="tab = 'sources'">
              All {{ activity.sources.length }}
            </button>
          </div>
          <a
            v-for="s in activity.sources.slice(0, 3)"
            :key="s.url"
            :href="s.url"
            target="_blank"
            rel="noopener noreferrer"
            class="press group flex min-w-0 items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-2.5 py-1.5 transition-colors hover:border-line-strong hover:bg-surface-3"
          >
            <Icon name="lucide:globe" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[12.5px] text-fg">{{ s.title || hostOf(s.url) }}</span>
              <span class="block truncate text-[10.5px] text-faint">{{ hostOf(s.url) }}</span>
            </span>
            <span class="shrink-0 text-[11px] font-semibold text-accent">Open</span>
          </a>
        </section>

        <UiEmpty
          v-if="!hasAnything && !activity.sources.length"
          compact
          icon="lucide:image"
          title="Canvas is empty"
          text="Screenshots, charts and the pages the agent works with land here as it goes — nothing is a log you have to read."
        >
          <template #action>
            <UiButton size="sm" variant="soft" icon="lucide:camera" @click="askScreenshot">Ask for a screenshot</UiButton>
          </template>
        </UiEmpty>

        <details v-if="activity.steps.length" class="rounded-2xl border border-line bg-surface-2/40">
          <summary class="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[12px] text-muted">
            <Icon name="lucide:chevron-right" class="chev size-4 shrink-0 text-faint" aria-hidden="true" />
            <span class="min-w-0 flex-1">Show activity ({{ activity.steps.length }} step{{ activity.steps.length === 1 ? '' : 's' }})</span>
          </summary>
          <div class="divide-y divide-line border-t border-line">
            <div v-for="s in steps" :key="s.id" class="flex min-h-11 items-center gap-2.5 px-3 py-2">
              <span class="grid size-6 shrink-0 place-items-center">
                <UiSpinner v-if="s.status === 'running'" :size="13" />
                <Icon v-else :name="iconFor(s.status)" :class="['size-4', toneFor(s.status)]" aria-hidden="true" />
              </span>
              <span class="min-w-0 flex-1 truncate text-[13px] text-fg">{{ s.label }}</span>
              <span class="max-w-24 shrink-0 truncate font-mono text-[11px] text-faint">{{ s.toolName }}</span>
            </div>
          </div>

          <div v-if="activity.browser?.elements.length" class="flex flex-col gap-1.5 border-t border-line px-3 py-2.5">
            <div class="flex items-baseline justify-between gap-2">
              <h4 class="text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                Page elements · {{ activity.browser.elements.length }}
              </h4>
              <span class="text-[10.5px] text-faint">Tells the agent, not the page</span>
            </div>
            <div class="grid grid-cols-2 gap-1.5">
              <button
                v-for="el in activity.browser.elements"
                :key="el.ref"
                type="button"
                class="press flex min-w-0 flex-col gap-0.5 rounded-xl border border-line bg-surface-2/60 px-2 py-1.5 text-left transition-colors hover:border-line-strong hover:bg-surface-3"
                @click="askClick(el)"
              >
                <span class="flex min-w-0 items-center gap-1.5">
                  <span class="shrink-0 rounded-md bg-surface-3 px-1 font-mono text-[10.5px] text-accent">#{{ el.ref }}</span>
                  <span class="truncate text-[10.5px] text-faint">{{ el.tag || 'element' }}</span>
                </span>
                <span class="truncate text-[12.5px] text-fg">{{ el.text || el.placeholder || '…' }}</span>
              </button>
            </div>
          </div>
        </details>

        <p v-if="!hasAnything && activity.sources.length" class="px-1 text-[11.5px] text-faint">
          {{ activity.steps.length }} tool step{{ activity.steps.length === 1 ? '' : 's' }} folded into Details — screenshots and charts show up here.
        </p>
      </div>
    </div>

    <div v-else-if="tab === 'sources'" class="scroll-y min-h-0 flex-1 px-3 py-3">
      <div v-if="activity.sources.length" class="flex flex-col gap-1.5">
        <a
          v-for="s in activity.sources"
          :key="s.url"
          :href="s.url"
          target="_blank"
          rel="noopener noreferrer"
          class="press group flex min-w-0 items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-2.5 py-2 transition-colors hover:border-line-strong hover:bg-surface-3"
        >
          <Icon name="lucide:globe" class="size-4 shrink-0 text-faint" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[13px] text-fg">{{ s.title || hostOf(s.url) }}</span>
            <span class="block truncate text-[11px] text-faint">{{ hostOf(s.url) }}{{ pathOf(s.url) }}</span>
          </span>
          <span class="shrink-0 text-[11.5px] font-semibold text-accent">Open</span>
        </a>
      </div>
      <UiEmpty
        v-else
        compact
        icon="lucide:link-2"
        title="No pages yet"
        text="When the agent browses, reads or searches the web, the pages it opened are listed here with a one-tap open."
      />
    </div>

    <div v-else class="flex min-h-0 flex-1 flex-col px-3 pt-3 pb-3">
      <SideBtwBox :initial-question="initialQuestion" :session-key="sessionKey" />
    </div>
  </div>
</template>

<style scoped>
details[open] .chev { transform: rotate(90deg); }
.chev { transition: transform 0.2s var(--ease-out); }
@media (prefers-reduced-motion: reduce) { .chev { transition: none; } }
</style>
