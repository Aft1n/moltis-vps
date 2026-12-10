<script setup lang="ts">
import type { VoicePhase } from '~/utils/voice-state'

const props = defineProps<{
  phase: VoicePhase
  orb: 'idle' | 'listening' | 'thinking' | 'speaking' | 'error' | 'sleep'
  statusText: string
  statusDetail?: string
  caption: string
  unlockPending?: boolean
  recording: boolean
  levels: number[]
  level: number
  elapsed: string
}>()
const emit = defineEmits<{ unlock: [] }>()

const narrow = useMediaQuery('(max-width: 639px)')
const short = useMediaQuery('(max-height: 700px)')
const orbSize = computed(() => (short.value ? 148 : narrow.value ? 184 : 232))
</script>

<template>
  <section class="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-3 px-4 py-2">
    <div aria-hidden="true" class="shrink-0">
      <UiOrb :state="orb" :size="orbSize" :level="level" />
    </div>

    <p
      v-if="caption"
      class="max-w-lg text-center text-[15px] leading-snug text-muted line-clamp-2 sm:text-base"
      aria-hidden="true"
    >
      {{ caption }}
    </p>

    <VoiceStatus
      :text="statusText"
      :detail="statusDetail"
      :tone="phase === 'error' ? 'danger' : 'neutral'"
      :busy="phase === 'transcribing' || phase === 'sending'"
    />
    <UiButton v-if="unlockPending" variant="solid" size="sm" icon="lucide:volume-2" @click="emit('unlock')">
      Unlock audio — tap to hear
    </UiButton>
    <p v-if="recording" class="font-mono text-[12px] text-faint tabular-nums" aria-hidden="true">{{ elapsed }}</p>
    <VoiceWave :levels="levels" :mode="phase === 'speaking' ? 'speaking' : phase === 'listening' ? 'live' : 'idle'" />
  </section>
</template>
