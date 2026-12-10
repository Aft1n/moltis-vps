<script setup lang="ts">
// Interactive browser for a live agent browser session. Mount it with the
// browser `session_id` the agent reported, and wire `continue` to the chat send.
import type { BrowserContinueEvent } from '~/utils/browser'
import { CONTINUE_MESSAGE } from '~/utils/browser'

const props = withDefaults(defineProps<{
  /** `session_id` from the agent's browser.request response. */
  sessionId?: string
  /** Chat/session key, passed back on `continue`. */
  sessionKey?: string
  /** Show the captcha handoff prompt above the view. */
  prompt?: boolean
  pollMs?: number
}>(), { pollMs: 1500 })
const emit = defineEmits<{ continue: [event: BrowserContinueEvent] }>()

const browser = useBrowserControl({
  sessionId: () => props.sessionId,
  pollMs: props.pollMs,
})
const { screenshot, dpr, pageUrl, pageTitle, pending, busy, error, active, focusedRef } = browser

onMounted(() => browser.start())
onUnmounted(() => browser.stop())

function send(message = CONTINUE_MESSAGE) {
  emit('continue', { message, sessionKey: props.sessionKey, sessionId: props.sessionId || undefined })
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
        @navigate="browser.navigate"
        @back="browser.back"
        @reload="browser.reload"
        @type="browser.typeText"
        @key="browser.pressKey"
        @continue="send()"
      />

      <p v-if="focusedRef" class="m-0 text-[11px] text-faint" aria-hidden="true">Typing goes into the field you last clicked.</p>
    </template>
  </section>
</template>
