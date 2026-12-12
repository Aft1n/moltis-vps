<script setup lang="ts">
// Interactive browser for a live browser.request session. Mount it with the
// browser `session_id` the agent reported, or with `url` to open a UI-owned one
// (bot-wall handoff). `done` carries the page digest the chat can send.
import type { BrowserContinueEvent } from '~/utils/browser'
import { CONTINUE_MESSAGE } from '~/utils/browser'
import { errMsg } from '~/api/shared'
import { useGenResolved } from '~/composables/useGenResolved'

const props = withDefaults(defineProps<{
  /** `session_id` from a browser.request response. */
  sessionId?: string
  /** Chat/session key, passed back on `continue`. */
  sessionKey?: string
  /** Open (or navigate to) this page; creates a UI-owned session when none exists. */
  url?: string
  /** Why the agent handed this over; a login reason also promises remembered sign-ins. */
  reason?: string
  /** Show the captcha handoff prompt above the view. */
  prompt?: boolean
  pollMs?: number
}>(), { pollMs: 1500 })
const emit = defineEmits<{
  continue: [event: BrowserContinueEvent]
  session: [sessionId: string]
  done: [digest: string]
}>()

const browser = useBrowserControl({
  sessionId: () => props.sessionId,
  pollMs: props.pollMs,
})
const { screenshot, dpr, pageUrl, pageTitle, pending, busy, opening, error, active, focusedRef, visible } = browser
const handoff = useBrowserHandoff()
const genResolved = useGenResolved()
const toast = useToast()
const sending = ref(false)
/** Screenshot zoom: fitted to the pane, or actual page size for reading small text. */
const fit = ref(true)
/** A reason that mentions a login makes "sign-ins are remembered" an honest promise. */
const remembered = computed(() => /log[\s-]?in|sign[\s-]?in/i.test(props.reason || handoff.state.request?.reason || ''))

onMounted(() => browser.start())
// A pane that goes away (back to Canvas, another thread, dock closed) takes its
// browser with it: Chromium costs ~0.4 GB, so don't leave it to the idle TTL.
onUnmounted(async () => {
  handoff.state.opening = false
  const closed = await browser.close()
  emit('session', '')
  if (closed) toast.success('Browser closed — RAM freed')
})

watch(() => browser.sessionId.value, (id) => {
  if (!id) return
  handoff.state.opening = false
  if (id !== props.sessionId) emit('session', id)
})

// The card disables Solve while the pane is starting or waiting on a failed open.
watch(() => browser.opening.value, (v) => { handoff.state.opening = v })
watch(() => browser.error.value, (e) => { if (e) handoff.state.opening = false })

watch(() => props.url, (url) => {
  if (url) void browser.openUrl(url)
}, { immediate: true })

// A second Solve (after a failure or after Kill) must retry even though the
// address string is unchanged; the dock bumps nonce on every handoff.
watch(() => handoff.state.nonce, () => {
  if (!browser.sessionId.value && props.url) void browser.openUrl(props.url)
})

/** Stop polling, close the gateway session, forget it, and tell the user RAM is back. */
async function kill(announce = true) {
  const closed = await browser.close()
  handoff.state.opening = false
  emit('session', '')
  if (closed && announce) toast.success('Browser closed — RAM freed')
}

/** After a failed open: start again. A session that never produced a frame is discarded first. */
async function retry() {
  if (!browser.sessionId.value) {
    if (props.url) void browser.openUrl(props.url)
    return
  }
  if (!pageUrl.value && props.url) {
    await browser.close()
    emit('session', '')
    void browser.openUrl(props.url)
    return
  }
  void browser.load()
}

function send(message = CONTINUE_MESSAGE) {
  emit('continue', { message, sessionKey: props.sessionKey, sessionId: props.sessionId || browser.sessionId.value || undefined })
}

async function sendDigest() {
  if (sending.value) return
  sending.value = true
  try {
    const digest = await browser.pageDigest()
    handoff.noteDigest(pageUrl.value || props.url || '', digest)
    // Done answers the card that started this handoff, in every presentation mode.
    const blockId = handoff.state.request?.blockId
    if (blockId) genResolved.resolve(blockId, { label: 'Solved', outcome: 'done' })
    emit('done', digest)
    toast.success('Page sent to chat')
    // The handoff is done: close after the digest so the page is not kept for nothing.
    await kill(false)
  } catch (e) {
    toast.error("Couldn't read the page", errMsg(e))
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <section class="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3" aria-label="Interactive browser">
    <BrowserPrompt v-if="prompt" @continue="send()" />

    <header class="flex min-w-0 items-center gap-2">
      <span
        class="size-2 shrink-0 rounded-pill"
        :class="error ? 'bg-danger' : active && visible ? 'bg-success motion-safe:animate-pulse' : 'bg-faint'"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <p class="m-0 truncate text-[13px] font-semibold text-fg">{{ pageTitle || 'Browser' }}</p>
        <p class="m-0 truncate text-[12px] text-faint sm:text-[11px]">{{ pageUrl || (opening ? 'Opening…' : active ? 'No page loaded' : 'No browser session') }}</p>
      </div>
      <UiIconButton
        v-if="active"
        icon="lucide:power"
        label="Kill browser"
        variant="danger"
        size="sm"
        @click="kill()"
      />
      <span class="shrink-0 text-[12px] text-faint sm:text-[11px]" aria-live="polite">
        {{ !active ? (opening ? 'Starting browser…' : error ? 'Browser failed' : 'No browser session') : pending ? 'Loading…' : busy ? 'Working…' : visible ? 'Live' : 'Idle' }}
      </span>
    </header>

    <div v-if="opening && !active" class="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface-2/50 px-4 py-6 text-center">
      <UiSpinner :size="20" label="Starting browser" />
      <p class="m-0 text-[13px] font-medium text-fg">Starting the browser…</p>
      <p class="m-0 max-w-sm text-[12px] leading-relaxed text-muted">
        Chromium is cold-starting for this page. The first launch can take up to 20 seconds.
      </p>
    </div>

    <div v-else-if="!active && error" role="alert" class="flex flex-col gap-3 rounded-xl border border-danger/40 bg-danger-soft px-4 py-4">
      <div class="flex items-start gap-2.5 text-[12.5px] text-danger">
        <Icon name="lucide:circle-alert" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p class="m-0 min-w-0 flex-1 leading-relaxed">{{ error }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UiButton size="sm" variant="solid" icon="lucide:rotate-cw" :loading="opening" @click="retry">Retry</UiButton>
        <UiButton size="sm" icon="lucide:play" @click="send()">Ask the agent to continue</UiButton>
      </div>
    </div>

    <div v-else-if="!active" class="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface-2/50 px-4 py-6 text-center">
      <Icon name="lucide:monitor-off" class="size-6 text-faint" aria-hidden="true" />
      <p class="m-0 max-w-sm text-[13px] leading-relaxed text-muted">
        The browser isn't running for this chat — ask the agent to open a page.
      </p>
      <div class="flex flex-wrap justify-center gap-2">
        <UiButton v-if="url" size="sm" variant="solid" icon="lucide:rotate-cw" :loading="opening" @click="retry">Start browser</UiButton>
        <UiButton size="sm" icon="lucide:play" @click="send()">Ask the agent to continue</UiButton>
      </div>
    </div>

    <template v-else>
      <div v-if="error" role="alert" class="flex flex-wrap items-center gap-2 rounded-xl border border-danger/40 bg-danger-soft px-3 py-2 text-[12px] text-danger">
        <span class="min-w-0 flex-1">{{ error }}</span>
        <UiButton size="sm" icon="lucide:rotate-cw" @click="retry">Retry</UiButton>
      </div>

      <BrowserView
        :src="screenshot"
        :scale="dpr"
        :busy="busy"
        :fit="fit"
        @pick="(p) => browser.clickPoint(p.x, p.y)"
      />

      <BrowserToolbar
        :url="pageUrl"
        :active="active"
        :busy="busy"
        :sending="sending"
        :fit="fit"
        @navigate="browser.navigate"
        @back="browser.back"
        @reload="browser.reload"
        @type="browser.typeText"
        @key="browser.pressKey"
        @scroll="browser.scrollBy"
        @toggle-fit="fit = !fit"
        @continue="send()"
        @done="sendDigest"
      />

      <p v-if="remembered" class="m-0 text-[12px] text-faint sm:text-[11px]">Sign-ins here are remembered for the assistant.</p>

      <details class="rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-[12px] text-muted">
        <summary class="cursor-pointer select-none font-medium hover:text-fg">Having trouble?</summary>
        <p class="m-0 mt-1.5 leading-relaxed">
          Some checks need real mouse input and may not pass here. If it keeps failing, tell the assistant.
        </p>
      </details>

      <p v-if="focusedRef" class="m-0 text-[12px] text-faint sm:text-[11px]" aria-hidden="true">Typing goes into the field you last clicked.</p>
    </template>
  </section>
</template>
