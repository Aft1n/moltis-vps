<script setup lang="ts">
// Interactive live browser attached to the agent's running Chromium via
// /browser-bridge. Owns its bridge session; unmount only detaches (never closes
// the agent's browser). Done keeps the page open for the agent and sends a digest.
import type { BrowserContinueEvent } from '~/utils/browser'
import { CONTINUE_MESSAGE, VIEWPORT_PRESETS, normalizeBrowserUrl } from '~/utils/browser'
import { errMsg } from '~/api/shared'
import { useGenResolved } from '~/composables/useGenResolved'

const props = withDefaults(defineProps<{
  /** Chat/session key, passed back on `continue`. */
  sessionKey?: string
  /** Open this page in a new tab of the already-running browser. */
  url?: string
  /** Why the agent handed this over. */
  reason?: string
  /** Show the captcha handoff hint bar. Defaults on when a handoff `url` is given. */
  prompt?: boolean
  /** Start in fullscreen. */
  fullscreen?: boolean
  pollMs?: number
}>(), { pollMs: 700 })
const emit = defineEmits<{
  continue: [event: BrowserContinueEvent]
  done: [digest: string]
}>()

const browser = useBrowserControl({
  url: () => props.url,
  pollMs: props.pollMs,
})
const { screenshot, dpr, pageUrl, pageTitle, busy, opening, error, active, visible, pages, targetId, ownedTab } = browser
const handoff = useBrowserHandoff()
const genResolved = useGenResolved()
const toast = useToast()
const sending = ref(false)
const finishing = ref(false)
const expanded = ref(!!props.fullscreen)
const showPrompt = computed(() => props.prompt ?? !!props.url)
const controlsOpen = ref(true)
const typing = ref('')
const viewport = ref('')
const viewportLabel = computed(() => VIEWPORT_PRESETS.find((p) => p.value === viewport.value)?.label || 'Viewport')

useBackClose(expanded)
watch(() => props.fullscreen, (v) => { if (v !== undefined) expanded.value = v })

function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !expanded.value) return
  e.preventDefault()
  e.stopPropagation()
  expanded.value = false
}
onMounted(() => window.addEventListener('keydown', onKeydown, true))
onUnmounted(() => window.removeEventListener('keydown', onKeydown, true))

onMounted(() => {
  handoff.state.opening = true
  browser.start()
})
// Unmount only stops polling and detaches the bridge session; the browser stays
// open for the agent. Done handles flushing a cold-started gateway session.
onUnmounted(() => {
  handoff.state.opening = false
  void browser.detach(false)
})

watch(() => browser.opening.value, (v) => { handoff.state.opening = v })
watch(() => browser.error.value, (e) => { if (e) handoff.state.opening = false })
watch(active, (on) => { if (on) handoff.state.opening = false })

// Re-opening the same pane with a new handoff URL navigates the live page.
watch(() => props.url, (raw) => {
  if (!raw) return
  const normalized = normalizeBrowserUrl(raw)
  if (!normalized) return
  if (normalized === pageUrl.value) return
  if (active.value) void browser.navigate(normalized)
  else void browser.attachInitial()
})

watch(() => handoff.state.nonce, () => {
  if (props.url && !active.value) void browser.attachInitial()
})

function applyViewport(preset: string) {
  viewport.value = preset
  if (preset === 'fit') {
    void browser.setViewport(window.innerWidth, window.innerHeight)
    return
  }
  if (preset === 'desktop') void browser.setViewport(1280, 800)
  else if (preset === 'wide') void browser.setViewport(1920, 1080)
  else if (preset === 'mobile') void browser.setViewport(390, 844, true)
}

function toggleFullscreen() {
  expanded.value = !expanded.value
  if (expanded.value) applyViewport('fit')
}

function send(message = CONTINUE_MESSAGE) {
  emit('continue', { message, sessionKey: props.sessionKey, sessionId: browser.session.value || undefined })
}

async function sendDigest() {
  if (sending.value) return
  sending.value = true
  try {
    const digest = browser.pageDigest()
    handoff.noteDigest(pageUrl.value || props.url || '', digest)
    const blockId = handoff.state.request?.blockId
    if (blockId) genResolved.resolve(blockId, { label: 'Solved', outcome: 'done' })
    // Browser stays open for the agent; only a browser we cold-started is closed
    // after detaching, so cookies flush to the shared profile. Finish before
    // emitting done so a pop-up portal does not close mid-request.
    finishing.value = true
    await browser.finish()
    handoff.state.opening = false
    emit('done', digest)
  } catch (e) {
    toast.error("Couldn't finish the browser handoff", errMsg(e))
  } finally {
    finishing.value = false
    sending.value = false
  }
}

function sendTyping() {
  const text = typing.value
  if (!text) return
  typing.value = ''
  void browser.typeText(text)
}

const quickKeys = [
  { key: 'Enter', label: 'Enter' },
  { key: 'Tab', label: 'Tab' },
  { key: 'Escape', label: 'Esc' },
  { key: 'Backspace', label: '⌫' },
  { key: 'Delete', label: 'Del' },
  { key: 'Space', label: 'Space' },
  { key: 'ArrowUp', label: '↑' },
  { key: 'ArrowDown', label: '↓' },
  { key: 'ArrowLeft', label: '←' },
  { key: 'ArrowRight', label: '→' },
  { key: 'Ctrl+A', label: 'Ctrl+A' },
] as const

async function closeTab() {
  await browser.closeTab()
}

function onPick(p: { x: number; y: number; button: 'left' | 'right' | 'middle' }) {
  void browser.clickPoint(p.x, p.y, p.button)
}

function onScroll(p: { deltaX: number; deltaY: number; x?: number; y?: number }) {
  void browser.scrollBy(p.deltaY, p.deltaX, p.x, p.y)
}
</script>

<template>
  <Teleport to="body" :disabled="!expanded">
    <section
      :class="[
        'flex min-h-0 flex-1 flex-col overflow-hidden bg-bg',
        expanded ? 'fixed inset-0 z-[100] h-dvh w-dvw rounded-none border-0' : 'h-full',
      ]"
      aria-label="Interactive browser"
    >
      <BrowserPrompt v-if="showPrompt" />

      <header class="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-2 py-1.5">
        <span
          class="size-2 shrink-0 rounded-pill"
          :class="error ? 'bg-danger' : active && visible ? 'bg-success motion-safe:animate-pulse' : 'bg-faint'"
          aria-hidden="true"
        />
        <BrowserToolbar
          :url="pageUrl"
          :title="pageTitle"
          :active="active"
          :busy="busy"
          :pages="pages"
          :target-id="targetId"
          :viewport="viewport"
          :fullscreen="expanded"
          @navigate="browser.navigate"
          @back="browser.back"
          @forward="browser.forward"
          @reload="browser.reload"
          @select-tab="browser.attachTo"
          @refresh-pages="browser.refreshPages"
          @viewport="applyViewport"
          @toggle-fullscreen="toggleFullscreen"
        />
      </header>

      <!-- Opening / empty / error states -->
      <div v-if="finishing" class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4 py-6 text-center">
        <UiSpinner :size="20" label="Finishing" />
        <p class="m-0 text-[13px] text-muted">Finishing…</p>
      </div>

      <div v-else-if="opening && !active" class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4 py-6 text-center">
        <UiSpinner :size="20" label="Starting browser" />
        <p class="m-0 text-[13px] font-medium text-fg">Starting the browser…</p>
        <p class="m-0 max-w-sm text-[12px] leading-relaxed text-muted">
          Chromium is cold-starting for this page. The first launch can take up to 20 seconds.
        </p>
      </div>

      <div v-else-if="!active && error" role="alert" class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4 py-6 text-center">
        <div class="flex max-w-md items-start gap-2.5 text-[12.5px] text-danger">
          <Icon name="lucide:circle-alert" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p class="m-0 min-w-0 flex-1 text-left leading-relaxed">{{ error }}</p>
        </div>
        <div class="flex flex-wrap justify-center gap-2">
          <UiButton size="sm" variant="solid" icon="lucide:rotate-cw" :loading="opening" @click="browser.attachInitial()">Retry</UiButton>
          <UiButton size="sm" icon="lucide:play" @click="send()">Ask the agent to continue</UiButton>
        </div>
      </div>

      <div v-else-if="!active" class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4 py-6 text-center">
        <Icon name="lucide:monitor-off" class="size-6 text-faint" aria-hidden="true" />
        <p class="m-0 max-w-sm text-[13px] leading-relaxed text-muted">
          The browser isn't running for this chat — ask the agent to open a page.
        </p>
        <div class="flex flex-wrap justify-center gap-2">
          <UiButton size="sm" variant="solid" icon="lucide:rotate-cw" :loading="opening" @click="browser.attachInitial()">Start browser</UiButton>
          <UiButton size="sm" icon="lucide:play" @click="send()">Ask the agent to continue</UiButton>
        </div>
      </div>

      <template v-else>
        <div class="relative min-h-0 flex-1 overflow-hidden">
          <BrowserView
            :src="screenshot"
            :scale="dpr"
            :busy="busy"
            @pick="onPick"
            @scroll="onScroll"
          />
          <div
            v-if="error"
            role="alert"
            class="absolute inset-x-2 bottom-2 flex flex-wrap items-center gap-2 rounded-xl border border-danger/40 bg-danger-soft px-3 py-2 text-[12px] text-danger"
          >
            <span class="min-w-0 flex-1">{{ error }}</span>
            <UiButton size="sm" icon="lucide:rotate-cw" @click="browser.refreshFrame()">Retry</UiButton>
          </div>
        </div>

        <footer class="flex shrink-0 flex-col gap-1.5 border-t border-line bg-surface px-2 py-2">
          <div v-if="controlsOpen" class="flex min-w-0 items-center gap-1.5 overflow-x-auto">
            <form class="flex min-w-[9rem] flex-1 items-center gap-1" @submit.prevent="sendTyping">
              <input
                v-model="typing"
                type="text"
                autocomplete="off"
                aria-label="Text to type into the page"
                placeholder="Type into the page"
                class="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface-2/70 px-2.5 text-[13px] text-fg placeholder:text-faint focus:border-accent focus:bg-surface focus:outline-none"
              >
              <UiButton type="submit" size="sm" icon="lucide:corner-down-left" :disabled="!typing">Send</UiButton>
            </form>
            <div class="flex shrink-0 items-center gap-1">
              <button
                v-for="k in quickKeys"
                :key="k.key"
                type="button"
                class="press shrink-0 rounded-pill border border-line bg-surface-2 px-2.5 py-1 text-[12px] text-muted hover:border-line-strong hover:text-fg"
                :aria-label="`Send ${k.key} key`"
                @click="browser.pressKey(k.key)"
              >
                {{ k.label }}
              </button>
            </div>
          </div>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="press grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg"
              :aria-label="controlsOpen ? 'Hide typing controls' : 'Show typing controls'"
              :title="controlsOpen ? 'Hide typing controls' : 'Show typing controls'"
              @click="controlsOpen = !controlsOpen"
            >
              <Icon :name="controlsOpen ? 'lucide:chevron-down' : 'lucide:chevron-up'" class="size-4" aria-hidden="true" />
            </button>
            <button
              v-if="ownedTab"
              type="button"
              class="press h-8 shrink-0 rounded-lg px-2 text-[12px] text-muted hover:bg-surface-3 hover:text-fg"
              title="Close the tab opened for this handoff — the browser stays open"
              @click="closeTab"
            >
              Close tab
            </button>
            <span class="hidden shrink-0 text-[11px] text-faint sm:inline">{{ viewportLabel }}</span>
            <span class="flex-1" />
            <UiButton size="sm" icon="lucide:play" @click="send()">Ask agent to continue</UiButton>
            <UiButton size="sm" variant="solid" icon="lucide:check" :loading="sending" @click="sendDigest">Done — continue</UiButton>
          </div>
        </footer>
      </template>
    </section>
  </Teleport>
</template>
