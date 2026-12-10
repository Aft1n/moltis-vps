<script setup lang="ts">
import { sessionTitle, useSessions } from '~/api/sessions'
import { useChatStore } from '~/stores/chat'
import { useTalkingMode } from '~/composables/useTalkingMode'
import { probeVoiceCapabilities } from '~/composables/useVoiceCapabilities'

definePageMeta({ layout: false })

const route = useRoute()
const query = route.query.session
const key = (typeof query === 'string' && query.trim()) || 'main'
const chat = useChatStore()
const sessions = useSessions()
const router = useRouter()
const tm = useTalkingMode(key)
const history = ref(false)

const chatPath = computed(() => `/c/${encodeURIComponent(key)}`)
const title = computed(() => {
  const entry = sessions.get(key)
  if (entry) return sessionTitle(entry)
  return key === 'main' ? 'Launchpad' : 'Chat'
})
useHead({ title: () => `Talk · ${title.value}` })

onMounted(() => {
  void probeVoiceCapabilities()
  chat.open(key).catch(() => {})
  void tm.enterLive()
})

onBeforeUnmount(() => tm.dispose())

function exitMode() {
  tm.dispose()
  router.push(chatPath.value)
}

function onKey(e: KeyboardEvent) {
  if (history.value) return
  if (e.key === 'Escape') {
    exitMode()
    return
  }
  if (e.key !== ' ' || e.repeat) return
  const el = e.target as HTMLElement | null
  if (el && (el.closest('button') || el.closest('a') || el.closest('input') || el.closest('textarea') || el.closest('select') || el.isContentEditable)) return
  e.preventDefault()
  tm.toggleMic()
}
useEventListener(window, 'keydown', onKey)
</script>

<template>
  <div class="voice-shell relative flex h-dvh flex-col overflow-hidden text-fg">
    <header class="relative z-10 flex shrink-0 items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-1 sm:px-5 sm:pt-4">
      <div class="min-w-0 flex-1">
        <h1 class="truncate text-[15px] font-semibold tracking-tight">{{ title }}</h1>
        <p class="text-[11px] font-medium tracking-[0.08em] text-faint uppercase">Talking mode</p>
      </div>
      <UiIconButton
        :icon="tm.speakerEnabled.value ? 'lucide:volume-2' : 'lucide:volume-x'"
        :label="tm.speakerEnabled.value ? 'Mute agent voice' : 'Unmute agent voice'"
        :active="tm.speakerEnabled.value"
        size="sm"
        @click="tm.toggleSpeaker()"
      />
      <UiIconButton
        :icon="tm.captionsEnabled.value ? 'lucide:eye' : 'lucide:eye-off'"
        :label="tm.captionsEnabled.value ? 'Captions on' : 'Captions off'"
        :active="tm.captionsEnabled.value"
        size="sm"
        @click="tm.toggleCaptions()"
      />
      <UiButton variant="ghost" size="sm" icon="lucide:scroll-text" @click="history = true">History</UiButton>
      <UiIconButton icon="lucide:x" label="Exit live mode" variant="soft" size="md" @click="exitMode" />
    </header>

    <main class="relative z-10 flex min-h-0 flex-1 flex-col">
      <VoiceStage
        :phase="tm.phase.value"
        :orb="tm.orb.value"
        :status-text="tm.statusText.value"
        :status-detail="tm.statusDetail.value"
        :caption="tm.caption.value"
        :unlock-pending="tm.unlockPending.value"
        :recording="tm.recording.value"
        :levels="tm.levels.value"
        :level="tm.level.value"
        :elapsed="tm.elapsed.value"
        @unlock="tm.unlockAudio()"
      />

      <div class="shrink-0 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6">
        <VoiceControls
          :mic="tm.mic.value"
          :live="tm.live.value"
          :muted="tm.muted.value"
          :listening="tm.phase.value === 'listening'"
          @toggle="tm.toggleMic()"
        />
      </div>
    </main>

    <VoiceHistory v-model:open="history" :messages="tm.messages.value" :session-key="key" />
  </div>
</template>

<style scoped>
/* Warm, dark and quiet: the orb is the only bright thing on screen. */
.voice-shell {
  background-color: var(--c-bg);
  background-image:
    radial-gradient(95% 68% at 50% -10%, oklch(from var(--c-peach) calc(l + 0.04) c h / 0.24), transparent 72%),
    radial-gradient(80% 55% at 50% 112%, oklch(from var(--c-periwinkle) l c h / 0.18), transparent 74%),
    linear-gradient(180deg, oklch(from var(--c-bg) calc(l * 0.9) c h), var(--c-bg) 42%, oklch(from var(--c-bg) calc(l * 0.8) c h));
}

@media (min-height: 760px) {
  .voice-shell::before {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: radial-gradient(58% 42% at 50% 46%, oklch(from var(--c-accent) l c h / 0.08), transparent 70%);
  }
}
</style>
