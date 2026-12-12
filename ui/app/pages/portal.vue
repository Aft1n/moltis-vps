<script setup lang="ts">
// Standalone browser for the handoff's "Open in a window" mode: a full-viewport
// BrowserControl that posts the page digest (or its closing) to the chat tab.
import { PORTAL_CHANNEL } from '~/composables/useBrowserHandoff'

definePageMeta({ layout: 'blank' })

const route = useRoute()
const url = computed(() => String(route.query.url || ''))
const chatKey = computed(() => String(route.query.chat || 'main'))
const reason = computed(() => String(route.query.reason || ''))
const title = String(route.query.title || 'Solve this page')
useHead({ title })

let channel: BroadcastChannel | null = null
let sent = false

onMounted(() => {
  if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(PORTAL_CHANNEL)
  window.addEventListener('pagehide', onPageHide)
})

function done(digest: string) {
  channel?.postMessage({ type: 'digest', chat: chatKey.value, text: digest })
  sent = true
  // One task for BroadcastChannel to deliver the digest, then the window can go.
  setTimeout(() => window.close(), 80)
}

/** "Ask the agent to continue" posts the handoff line without a page digest. */
function sendContinue(e: { message: string }) {
  channel?.postMessage({ type: 'continue', chat: chatKey.value, text: e.message })
  sent = true
  setTimeout(() => window.close(), 80)
}

/** A window closed without Done still tells the chat tab, so its card is not left waiting. */
function onPageHide() {
  if (sent) return
  channel?.postMessage({ type: 'closed', chat: chatKey.value })
}

onUnmounted(() => {
  window.removeEventListener('pagehide', onPageHide)
  channel?.close()
  channel = null
})
</script>

<template>
  <div class="flex h-full flex-col gap-3 p-3">
    <BrowserControl
      v-if="url"
      :url="url"
      :session-key="chatKey"
      :reason="reason || undefined"
      class="min-h-0"
      @done="done"
      @continue="sendContinue"
    />
    <div v-else class="grid flex-1 place-items-center text-sm text-muted">This window needs a page address.</div>
  </div>
</template>
