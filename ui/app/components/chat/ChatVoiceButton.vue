<script setup lang="ts">
// Tap to talk. `server` uploads audio for transcription; `device` streams browser dictation into
// the composer; `none` explains that voice typing is unavailable instead of silently hiding.
const props = withDefaults(defineProps<{
  disabled?: boolean
  busy?: boolean
  mode?: 'server' | 'device' | 'none'
}>(), { mode: 'server' })
const emit = defineEmits<{
  recorded: [blob: Blob]
  level: [level: number]
  state: [state: 'idle' | 'recording' | 'transcribing']
  dictation: [text: string]
  dictationStart: []
}>()
import { dictationSupported, microphonePermission, startDictation } from '~/utils/speech'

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
let wave = 0
let started = 0
let dictation: { stop: () => void } | null = null
const dictating = ref(false)

const canRecord = computed(() => typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined')
watch(state, (s) => emit('state', s))
// A capability probe may flip the mode mid-dictation; stop rather than hide the running session.
watch(() => props.mode, (mode) => { if (mode !== 'device' && dictation) stopDictation() })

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
  if (!canRecord.value || props.disabled) return
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (e) {
    const name = (e as DOMException).name
    toast.error(name === 'NotAllowedError' ? 'Microphone blocked' : 'No microphone found', name === 'NotAllowedError' ? 'Allow microphone access in your browser to talk to me.' : undefined)
    return
  }
  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : ''
  recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 24_000 } : undefined)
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

/** Browser dictation: text streams into the composer, nothing is uploaded. */
async function dictate() {
  if (props.disabled) return
  if (dictation) { stopDictation(); return }
  if (!dictationSupported()) {
    toast.error("Voice typing isn't available on this browser", 'Try Chrome, Edge or Safari, served over HTTPS.')
    return
  }
  if (state.value === 'recording') return // a server recording is in flight; never swap engines mid-capture
  const permission = await microphonePermission()
  if (permission === 'denied') {
    toast.error('Microphone blocked', 'Allow microphone access for this site in your browser settings.')
    return
  }
  try {
    dictation = startDictation({
      onText: (text) => { bars.value = [...bars.value.slice(1), 0.08 + Math.abs(Math.sin((wave += 1) / 6)) * 0.75]; emit('dictation', text) },
      onEnd: (text, error) => {
        dictation = null
        dictating.value = false
        if (error === 'not-allowed' || error === 'service-not-allowed') toast.error('Microphone blocked', 'Allow microphone access for this site in your browser settings.')
        else if (error === 'audio-capture') toast.error('No microphone found')
        state.value = 'idle'
        bars.value = Array(18).fill(0.08)
        emit('level', 0)
        if (text) emit('dictation', text)
      },
    })
    started = performance.now()
    seconds.value = 0
    dictating.value = true
    emit('dictationStart')
    state.value = 'recording'
  } catch (e) {
    dictation = null
    toast.error("Voice typing isn't available on this browser", (e as Error).message)
  }
}

function stopDictation() {
  dictation?.stop()
  dictation = null
  dictating.value = false
  state.value = 'idle'
  bars.value = Array(18).fill(0.08)
  emit('level', 0)
}

function explainUnavailable() { toast.error("Voice typing isn't available on this browser", 'Try Chrome, Edge or Safari, served over HTTPS.') }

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

onKeyStroke('Escape', () => (dictation ? stopDictation() : stop(true)))
onBeforeUnmount(() => {
  if (recorder?.state === 'recording') {
    cancelled = true
    recorder.stop()
  }
  dictation?.stop()
  dictation = null
  dictating.value = false
  teardown()
})
defineExpose({ start, stop, state, dictate })
</script>

<template>
  <div :class="['flex items-center justify-end gap-1.5', state === 'recording' ? 'min-w-0 flex-1' : 'shrink-0']">
    <Transition name="pop">
      <div v-if="state === 'recording'" class="flex h-11 min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-pill bg-danger-soft pr-1 pl-3" role="status" aria-live="polite">
        <span class="size-2 shrink-0 animate-pulse rounded-pill bg-danger" aria-hidden="true" />
        <span class="shrink-0 font-mono text-xs text-danger tabular-nums">{{ Math.floor(seconds / 60) }}:{{ String(seconds % 60).padStart(2, '0') }}</span>
        <!-- waveform is decoration: it yields first, the timer and Cancel never do -->
        <span class="flex h-6 min-w-0 items-center gap-[2px] max-sm:hidden" aria-hidden="true">
          <span v-for="(b, i) in bars" :key="i" class="w-[3px] shrink-0 rounded-pill bg-danger transition-[height] duration-75" :style="{ height: `${Math.round(4 + b * 20)}px` }" />
        </span>
        <UiIconButton icon="lucide:x" label="Cancel" size="md" class="ml-auto shrink-0" @click="dictating ? stopDictation() : stop(true)" />
      </div>
    </Transition>
    <UiIconButton
      v-if="mode === 'none'"
      icon="lucide:mic-off"
      label="Voice typing isn't available on this browser"
      :variant="'ghost'"
      :disabled="disabled"
      @click="explainUnavailable"
    />
    <UiIconButton
      v-else-if="mode === 'device'"
      :icon="state === 'recording' ? 'lucide:square' : 'lucide:sparkles'"
      :label="state === 'recording' ? 'Stop dictating' : 'Dictate with your voice'"
      :variant="state === 'recording' ? 'solid' : 'ghost'"
      :disabled="disabled"
      @click="dictate"
    />
    <UiIconButton
      v-else-if="canRecord"
      :icon="(state === 'recording' && !dictating) ? 'lucide:arrow-up' : 'lucide:mic'"
      :label="dictating ? 'Stop dictating' : state === 'recording' ? 'Send voice message' : busy ? 'Transcribing' : 'Talk'"
      :variant="state === 'recording' ? 'solid' : 'ghost'"
      :loading="busy && !dictating"
      :disabled="disabled"
      @click="dictating ? stopDictation() : state === 'recording' ? stop() : start()"
    />
    <UiIconButton
      v-else
      icon="lucide:mic-off"
      label="Voice typing isn't available on this browser"
      :disabled="disabled"
      @click="explainUnavailable"
    />
  </div>
</template>
