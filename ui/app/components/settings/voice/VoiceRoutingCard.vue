<script setup lang="ts">
import { playAudio, useSettings, type VoiceProvider } from '~/api/settings'
import { useMoltis } from '~/composables/useMoltis'
import { errMsg } from '~/api/shared'
import { isVoiceEnvPinned } from '~/utils/env-pins'
import {
  MAX_SERVER_FALLBACKS, ON_DEVICE, readSttChain, readTtsChain, setVoiceActiveId, toVoiceProvider,
  writeSttChain, writeTtsChain, type VoiceProvider as ChainProvider,
} from '~/utils/voice-chain'

const props = defineProps<{
  kind: 'tts' | 'stt'
  providers: VoiceProvider[]
  activeId?: string | null
  loading?: boolean
  error?: string | null
  /** speechSynthesis (tts) or SpeechRecognition (stt) exists on this device. */
  deviceSupported: boolean
}>()

const { rpc } = useMoltis()
const toast = useToast()
const { refreshVoice } = useSettings()

interface TestResult { ms?: number; kb?: number; error?: string; detail?: string }
const revision = ref(0)
const testing = ref<string | null>(null)
const results = reactive<Record<string, TestResult>>({})
const healthBusy = ref<string | null>(null)

watch(() => props.activeId, (id) => setVoiceActiveId(props.kind, id), { immediate: true })

const pinned = (id: string) => isVoiceEnvPinned(props.kind, id)
const usable = computed<ChainProvider[]>(() => props.providers.flatMap((p) => toVoiceProvider(p) ?? []).filter((p) => p.configured && p.enabled))
const chain = computed<ChainProvider[]>(() => {
  void revision.value
  return props.kind === 'tts'
    ? readTtsChain(props.providers, props.activeId)
    : readSttChain(props.providers, props.activeId)
})
const serverRows = computed(() => chain.value.filter((p) => !p.device))
const deviceRow = computed(() => chain.value.find((p) => p.device) ?? { ...ON_DEVICE })
const windowFull = computed(() => serverRows.value.length >= MAX_SERVER_FALLBACKS + 1)
const overflow = computed(() => usable.value.filter((p) => !serverRows.value.some((r) => r.id === p.id)))
const canRemoveAny = computed(() => overflow.value.length > 0)
const canAdd = computed(() => overflow.value.length > 0 && !(serverRows.value.length >= MAX_SERVER_FALLBACKS + 1 && pinned(serverRows.value[serverRows.value.length - 1]?.id ?? '')))

const activeNormalized = computed(() => {
  const id = props.activeId ?? ''
  if (!id) return ''
  if (props.kind === 'tts') return id === 'openai' ? 'openai-tts' : id === 'google' ? 'google-tts' : id
  return id === 'elevenlabs' ? 'elevenlabs-stt' : id
})
const isActive = (id: string) => !!activeNormalized.value && activeNormalized.value === id

function persist(ids: string[]) {
  if (props.kind === 'tts') writeTtsChain(ids)
  else writeSttChain(ids)
  revision.value++
}

function move(index: number, delta: number) {
  const ids = serverRows.value.map((p) => p.id)
  const to = index + delta
  if (to < 0 || to >= ids.length) return
  ;[ids[index], ids[to]] = [ids[to]!, ids[index]!]
  persist(ids)
  toast.success('Fallback order saved')
}

function remove(id: string) {
  if (pinned(id)) return
  persist(serverRows.value.map((p) => p.id).filter((x) => x !== id))
  delete results[id]
  toast.success('Removed from chain')
}

function add(id: string) {
  if (!canAdd.value) return
  const ids = serverRows.value.map((p) => p.id)
  if (ids.length >= MAX_SERVER_FALLBACKS + 1) ids[ids.length - 1] = id
  else ids.push(id)
  persist(ids)
  toast.success('Added to chain')
}

function kbFromBase64(b64: string) {
  const tail = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return Math.max(1, Math.round((b64.length - tail) * 3 / 4 / 1024))
}

async function testTts(row: ChainProvider) {
  if (testing.value) return
  testing.value = row.id
  results[row.id] = { detail: '…' }
  const started = performance.now()
  try {
    const res = await rpc<{ audio?: string; provider?: string; mimeType?: string; content_type?: string }>(
      'tts.convert', { text: 'This is a test', provider: row.id, format: 'mp3' }, 120_000,
    )
    if (!res?.audio) throw new Error('The server returned no audio.')
    results[row.id] = { ms: Math.round(performance.now() - started), kb: kbFromBase64(res.audio), detail: res.provider || row.id }
    playAudio(res.audio, res.mimeType || res.content_type || 'audio/mpeg')
  } catch (e) {
    results[row.id] = { error: errMsg(e, 'Synthesis failed') }
  } finally {
    testing.value = null
  }
}

async function health(row: ChainProvider) {
  healthBusy.value = row.id
  await refreshVoice()
  const fresh = props.providers.find((p) => p.id === row.id) as (VoiceProvider & { statusMessage?: string }) | undefined
  const detail = fresh?.statusMessage || (fresh?.available ? 'Reachable' : 'Not configured')
  results[row.id] = fresh?.available === true
    ? { detail }
    : { error: detail }
  healthBusy.value = null
}

const footer = 'Order and failover run in the UI; Moltis has no server voice routing. Each provider is called with its id.'
</script>

<template>
  <UiSection :title="kind === 'tts' ? 'Speech output' : 'Speech input'" :description="kind === 'tts' ? 'Primary voice first, then server fallbacks, then this device.' : 'Primary transcriber first, then server fallbacks, then this device.'">
    <UiCard :padded="false">
      <div v-if="loading && !providers.length" class="flex flex-col gap-3 p-4"><UiSkeleton class="h-14" /><UiSkeleton class="h-14" /></div>
      <UiEmpty v-else-if="error" compact icon="lucide:cloud-off" :title="`Couldn't load ${kind === 'tts' ? 'speech output' : 'speech input'}`" :text="error" />
      <div v-else class="divide-y divide-line">
        <UiEmpty v-if="!serverRows.length" compact icon="lucide:volume-x" title="No voice providers configured" text="Configure one in the provider list above; the device row still works where the browser supports it." />
        <div v-for="(row, index) in serverRows" :key="row.id" class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          <span :class="['grid size-7 shrink-0 place-items-center rounded-lg text-[12px] font-semibold tabular-nums', index === 0 ? 'bg-accent-soft text-accent' : 'bg-surface-3 text-muted']">{{ index + 1 }}</span>
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-1.5 text-[15px] font-medium text-fg">
              <span class="truncate">{{ row.label }}</span>
              <UiBadge v-if="index === 0" tone="accent">Primary</UiBadge>
              <UiBadge v-if="isActive(row.id)" tone="success" icon="lucide:radio">Active on server</UiBadge>
              <UiBadge tone="neutral">{{ row.local ? 'Local' : 'Cloud' }}</UiBadge>
              <UiBadge v-if="pinned(row.id)" tone="warning" icon="lucide:lock">Managed by server env</UiBadge>
            </p>
            <p class="mt-0.5 truncate font-mono text-[11px] text-faint">{{ row.id }}</p>
            <p v-if="results[row.id]?.error" class="mt-1 text-[12px] text-danger">{{ results[row.id]?.error }}</p>
            <p v-else-if="results[row.id]?.ms" class="mt-1 text-[12px] text-muted">{{ results[row.id]?.ms }} ms · {{ results[row.id]?.kb }} KB · {{ results[row.id]?.detail }}</p>
            <p v-else-if="results[row.id]?.detail && kind === 'stt'" class="mt-1 text-[12px] text-muted">{{ results[row.id]?.detail }}</p>
          </div>
          <div class="flex w-full shrink-0 flex-wrap items-center justify-end gap-1 sm:w-auto">
            <UiIconButton icon="lucide:arrow-up" :label="`Move ${row.label} up`" size="sm" :disabled="index === 0" @click="move(index, -1)" />
            <UiIconButton icon="lucide:arrow-down" :label="`Move ${row.label} down`" size="sm" :disabled="index === serverRows.length - 1" @click="move(index, 1)" />
            <UiButton v-if="kind === 'tts'" size="sm" icon="lucide:play" :loading="testing === row.id" @click="testTts(row)">Test</UiButton>
            <UiButton v-else size="sm" icon="lucide:activity" :loading="healthBusy === row.id" @click="health(row)">Health</UiButton>
            <UiIconButton v-if="canRemoveAny && !pinned(row.id)" icon="lucide:x" :label="`Remove ${row.label} from chain`" size="sm" variant="danger" @click="remove(row.id)" />
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          <span class="grid size-7 shrink-0 place-items-center rounded-lg bg-surface-3 text-faint" aria-hidden="true"><Icon name="lucide:lock" class="size-3.5" /></span>
          <div class="min-w-0 flex-1">
            <p class="text-[15px] font-medium text-fg">{{ kind === 'tts' ? 'On-device speech' : 'On-device dictation' }}</p>
            <p class="text-[12px] text-faint">Used only if every server provider fails.</p>
            <p v-if="!deviceSupported" class="mt-1 text-[12px] text-danger">Not available on this device.</p>
          </div>
          <UiBadge :tone="deviceSupported ? 'neutral' : 'danger'">{{ deviceSupported ? 'Fallback' : 'Unsupported' }}</UiBadge>
        </div>
      </div>

      <div v-if="overflow.length" class="border-t border-line px-4 py-3">
        <p class="text-[11px] font-semibold tracking-wide text-faint uppercase">Available, not in chain</p>
        <div class="mt-2 flex flex-wrap items-center gap-2">
          <span v-for="p in overflow" :key="p.id" class="inline-flex items-center gap-1.5 rounded-pill border border-line bg-surface-2 px-2.5 py-1 text-[12px] text-fg">
            {{ p.label }}
            <UiBadge v-if="pinned(p.id)" tone="warning" icon="lucide:lock">env</UiBadge>
            <button type="button" class="press font-medium text-accent disabled:opacity-40" :disabled="!canAdd" :title="canAdd ? `Add ${p.label} to the chain` : 'Chain is full: move an env-pinned provider first'" @click="add(p.id)">Add to chain</button>
          </span>
        </div>
      </div>

      <p class="border-t border-line px-4 py-3 text-[12px] leading-snug text-faint">{{ footer }}</p>
    </UiCard>
  </UiSection>
</template>
