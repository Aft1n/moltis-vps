<script setup lang="ts">
// Tap to record, tap again to send; Escape cancels. The parent transcribes + sends the blob (busy = transcribing).
const props = defineProps<{ disabled?: boolean; busy?: boolean }>()
const emit = defineEmits<{
  recorded: [blob: Blob]
  level: [level: number]
  state: [state: 'idle' | 'recording' | 'transcribing']
}>()
const toast = useToast()
const state = ref<'idle' | 'recording' | 'transcribing'>('idle')
const bars = ref<number[]>(Array(18).fill(0.08))
const seconds = ref(0)
let recorder: MediaRecorder | null = null
let stream: MediaStream | null = null
let chunks: Blob[] = []
let cancelled = false
let ctx: AudioContext | null = null
let raf = 0
let started = 0
const supported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

watch(state, (s) => emit('state', s))

function meter(analyser: AnalyserNode) {
  const data = new Uint8Array(analyser.frequencyBinCount)
  const tick = () => {
    analyser.getByteTimeDomainData(data)
    let peak = 0
    for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128)
    const lvl = Math.min(1, peak * 2.2)
    bars.value = [...bars.value.slice(1), Math.max(0.08, lvl)]
    seconds.value = Math.floor((performance.now() - started) / 1000)
    emit('level', lvl)
    raf = requestAnimationFrame(tick)
  }
  tick()
}

async function start() {
  if (!supported || props.disabled) return
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (e) {
    const name = (e as DOMException).name
    toast.error(name === 'NotAllowedError' ? 'Microphone blocked' : 'No microphone found', name === 'NotAllowedError' ? 'Allow microphone access in your browser to talk to me.' : undefined)
    return
  }
  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : ''
  recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  chunks = []
  cancelled = false
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  recorder.onstop = finish
  recorder.start()
  started = performance.now()
  ctx = new AudioContext()
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 512
  ctx.createMediaStreamSource(stream).connect(analyser)
  meter(analyser)
  state.value = 'recording'
}

function teardown() {
  cancelAnimationFrame(raf)
  stream?.getTracks().forEach((t) => t.stop())
  ctx?.close().catch(() => {})
  stream = null
  ctx = null
  bars.value = Array(18).fill(0.08)
  emit('level', 0)
}

function stop(cancel = false) {
  if (state.value !== 'recording' || !recorder) return
  cancelled = cancel
  recorder.stop()
}

async function finish() {
  const type = recorder?.mimeType || 'audio/webm'
  teardown()
  const blob = new Blob(chunks, { type })
  chunks = []
  if (cancelled || blob.size < 2000) {
    state.value = 'idle'
    return
  }
  state.value = 'idle'
  emit('recorded', blob)
}

onKeyStroke('Escape', () => stop(true))
onBeforeUnmount(() => {
  if (recorder?.state === 'recording') {
    cancelled = true
    recorder.stop()
  }
  teardown()
})
defineExpose({ start, stop, state })
</script>

<template>
  <div v-if="supported" class="flex items-center gap-1.5">
    <Transition name="pop">
      <div v-if="state === 'recording'" class="flex h-11 items-center gap-2 rounded-pill bg-danger-soft pr-1 pl-3" role="status" aria-live="polite">
        <span class="size-2 animate-pulse rounded-pill bg-danger" aria-hidden="true" />
        <span class="font-mono text-xs text-danger tabular-nums">{{ Math.floor(seconds / 60) }}:{{ String(seconds % 60).padStart(2, '0') }}</span>
        <span class="flex h-6 items-center gap-[2px]" aria-hidden="true">
          <span v-for="(b, i) in bars" :key="i" class="w-[3px] rounded-pill bg-danger transition-[height] duration-75" :style="{ height: `${Math.round(4 + b * 20)}px` }" />
        </span>
        <UiIconButton icon="lucide:x" label="Cancel recording" size="sm" @click="stop(true)" />
      </div>
    </Transition>
    <UiIconButton
      :icon="state === 'recording' ? 'lucide:arrow-up' : 'lucide:mic'"
      :label="state === 'recording' ? 'Send voice message' : busy ? 'Transcribing' : 'Talk'"
      :variant="state === 'recording' ? 'solid' : 'ghost'"
      :loading="busy"
      :disabled="disabled"
      @click="state === 'recording' ? stop() : start()"
    />
  </div>
</template>
