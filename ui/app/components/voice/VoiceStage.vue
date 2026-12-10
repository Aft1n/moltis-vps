<script setup lang="ts">
import type { ChatMessage } from '~/api/chat'
import type { VoicePhase } from '~/utils/voice-state'

const props = defineProps<{
  phase: VoicePhase
  orb: 'idle' | 'listening' | 'thinking' | 'speaking' | 'error'
  statusText: string
  statusDetail?: string
  levels: number[]
  level: number
  elapsed: string
  interim: string
  speakingText: string
  lastAssistant?: ChatMessage
  lastUser?: ChatMessage
}>()
const emit = defineEmits<{ history: [] }>()

const narrow = useMediaQuery('(max-width: 639px)')
const short = useMediaQuery('(max-height: 700px)')
const orbSize = computed(() => (short.value ? 148 : narrow.value ? 184 : 232))
const assistantPreview = computed(() => plainSpeech(props.lastAssistant?.text || ''))
const userPreview = computed(() => (props.lastUser?.text || '').trim())
</script>

<template>
  <section class="flex min-h-0 w-full flex-1 flex-col items-center">
    <div v-if="assistantPreview || userPreview" class="w-full max-w-md shrink-0 px-4 pt-1">
      <div class="flex flex-col gap-2">
        <button
          v-if="assistantPreview"
          type="button"
          class="press max-w-[92%] self-start rounded-2xl border border-line bg-surface/70 px-3.5 py-2.5 text-left backdrop-blur"
          :aria-label="`Last reply: ${assistantPreview}. Open full history`"
          @click="emit('history')"
        >
          <span class="block text-[11px] font-medium tracking-wide text-faint uppercase">Last reply</span>
          <span class="mt-0.5 line-clamp-2 block text-[13.5px] leading-snug text-fg/90">{{ assistantPreview }}</span>
        </button>
        <button
          v-if="userPreview"
          type="button"
          class="press max-w-[92%] self-end rounded-2xl border border-accent/20 bg-accent-soft px-3.5 py-2.5 text-right"
          :aria-label="`Last thing you said: ${userPreview}. Open full history`"
          @click="emit('history')"
        >
          <span class="block text-[11px] font-medium tracking-wide text-accent/80 uppercase">You</span>
          <span class="mt-0.5 line-clamp-2 block text-[13.5px] leading-snug text-fg/90">{{ userPreview }}</span>
        </button>
      </div>
    </div>

    <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 py-2">
      <p v-if="interim" class="max-w-md px-4 text-center text-[15px] leading-snug text-muted line-clamp-3 sm:text-base">{{ interim }}</p>
      <div aria-hidden="true" class="shrink-0">
        <UiOrb :state="orb" :size="orbSize" :level="level" />
      </div>
      <VoiceStatus :text="statusText" :detail="statusDetail" :tone="phase === 'error' ? 'danger' : 'neutral'" :busy="phase === 'transcribing' || phase === 'sending'" />
      <p v-if="phase === 'listening'" class="font-mono text-[12px] text-faint tabular-nums" aria-hidden="true">{{ elapsed }}</p>
      <p v-if="phase === 'speaking' && speakingText" class="max-w-lg px-6 text-center text-[14.5px] leading-snug text-muted line-clamp-3">{{ speakingText }}</p>
      <VoiceWave :levels="levels" :mode="phase === 'speaking' ? 'speaking' : phase === 'listening' ? 'live' : 'idle'" />
    </div>
  </section>
</template>
