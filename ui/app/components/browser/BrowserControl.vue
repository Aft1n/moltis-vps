<script setup lang="ts">
// Interactive browser for a live browser.request session. Mount it with the
// browser `session_id` the agent reported, or with `url` to open a UI-owned one
// (bot-wall handoff). `done` carries the page digest the chat can send.
import type { BrowserContinueEvent } from '~/utils/browser'
import { CONTINUE_MESSAGE } from '~/utils/browser'
import { errMsg } from '~/api/shared'

const props = withDefaults(defineProps<{
  /** `session_id` from a browser.request response. */
  sessionId?: string
  /** Chat/session key, passed back on `continue`. */
  sessionKey?: string
  /** Open (or navigate to) this page; creates a UI-owned session when none exists. */
  url?: string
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
const { screenshot, dpr, pageUrl, pageTitle, pending, busy, error, active, focusedRef } = browser
const handoff = useBrowserHandoff()
const toast = useToast()
const sending = ref(false)

onMounted(() => browser.start())
// A pane that goes away (back to Canvas, another thread, dock closed) takes its
// browser with it: Chromium costs ~0.4 GB, so don't leave it to the idle TTL.
onUnmounted(async () => {
  if (await browser.close()) toast.success('Browser closed — RAM freed')
})

watch(() => browser.sessionId.value, (id) => {
  if (id && id !== props.sessionId) emit('session', id)
})

watch(() => props.url, (url) => {
  if (url) void browser.openUrl(url)
}, { immediate: true })

/** Stop polling, close the gateway session, forget it, and tell the user RAM is back. */
async function kill(announce = true) {
  const closed = await browser.close()
  emit('session', '')
  if (closed && announce) toast.success('Browser closed — RAM freed')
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
        :class="error ? 'bg-danger' : active ? 'bg-success' : 'bg-faint'"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <p class="m-0 truncate text-[13px] font-semibold text-fg">{{ pageTitle || 'Browser' }}</p>
        <p class="m-0 truncate text-[11px] text-faint">{{ pageUrl || (active ? 'No page loaded' : 'No browser session') }}</p>
      </div>
      <UiIconButton
        v-if="active"
        icon="lucide:power"
        label="Kill browser"
        variant="danger"
        size="sm"
        @click="kill()"
      />
      <span class="shrink-0 text-[11px] text-faint" aria-live="polite">
        {{ !active ? 'Inactive' : pending ? 'Loading…' : busy ? 'Working…' : 'Live' }}
      </span>
    </header>

    <div v-if="!active" class="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface-2/50 px-4 py-6 text-center">
      <Icon name="lucide:monitor-off" class="size-6 text-faint" aria-hidden="true" />
      <p class="m-0 max-w-sm text-[13px] leading-relaxed text-muted">
        The browser isn't running for this chat — ask the agent to open a page.
      </p>
      <UiButton size="sm" icon="lucide:play" @click="send()">Ask the agent to continue</UiButton>
    </div>

    <template v-else>
      <div v-if="error" role="alert" class="flex flex-wrap items-center gap-2 rounded-xl border border-danger/40 bg-danger-soft px-3 py-2 text-[12px] text-danger">
        <span class="min-w-0 flex-1">{{ error }}</span>
        <UiButton size="sm" icon="lucide:rotate-cw" @click="browser.load()">Retry</UiButton>
      </div>

      <BrowserView
        :src="screenshot"
        :scale="dpr"
        :busy="busy"
        @pick="(p) => browser.clickPoint(p.x, p.y)"
      />

      <BrowserToolbar
        :url="pageUrl"
        :active="active"
        :busy="busy"
        :sending="sending"
        @navigate="browser.navigate"
        @back="browser.back"
        @reload="browser.reload"
        @type="browser.typeText"
        @key="browser.pressKey"
        @continue="send()"
        @done="sendDigest"
      />

      <p v-if="focusedRef" class="m-0 text-[11px] text-faint" aria-hidden="true">Typing goes into the field you last clicked.</p>
    </template>
  </section>
</template>
