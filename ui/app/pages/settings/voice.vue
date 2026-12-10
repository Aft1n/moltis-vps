<script setup lang="ts">
import { useSettings, type VoiceProvider, type VoicePersonaResponse } from '~/api/settings'
import { useChatStore } from '~/stores/chat'
import { errMsg } from '~/api/shared'
import { isVoiceEnvPinned } from '~/utils/env-pins'
import { useMoltis } from '~/composables/useMoltis'
import { useConnection } from '~/stores/connection'
import { setVoiceActiveId } from '~/utils/voice-chain'
import VoiceRoutingCard from '~/components/settings/voice/VoiceRoutingCard.vue'

const toast = useToast()
const { confirm } = useConfirm()
const chat = useChatStore()
const {
  serverTtsProvider, serverSttProvider, ttsMode, sttMode, ttsEndpoint, sttEndpoint, ttsLocal, sttLocal,
  autoRead, setAutoRead, refresh: refreshCapabilities,
} = useVoiceCapabilities()

/** Host of the configured sidecar/API, for the tiny "via …" hint. */
function endpointHost(endpoint: string | null): string {
  if (!endpoint) return ''
  try { return new URL(endpoint.includes('://') ? endpoint : `http://${endpoint}`).host } catch { return endpoint }
}
const ttsVia = computed(() => endpointHost(ttsEndpoint.value))
const sttVia = computed(() => endpointHost(sttEndpoint.value))
const deviceTts = computed(() => import.meta.client && 'speechSynthesis' in window)
const deviceStt = computed(() => import.meta.client && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window))
const {
  voiceProviders, personas, voxtralReqs, voiceLoading, voiceError, refreshVoice,
  toggleVoiceProvider, saveVoiceKey, saveVoiceSettings, testTts, setTtsProvider,
  createPersona, updatePersona, deletePersona, setActivePersona, gon,
} = useSettings()

const tab = ref<'stt' | 'tts' | 'routing' | 'personas' | 'input'>('stt')

const connection = useConnection()
/** True while the gateway socket is not ready; voice data cannot load before it. */
const connecting = computed(() => connection.status !== 'connected')

onMounted(() => {
  refreshVoice()
  // Visiting settings re-checks engine availability (a provider may have just been configured).
  refreshCapabilities()
})

const { rpc, onReady } = useMoltis()
onReady(() => { void loadVoiceConfig() })
/** Server-active providers (`voice.config.get`); the routing cards badge the matching row. */
const voiceConfig = ref<{ tts?: { provider?: string | null }; stt?: { provider?: string | null } } | null>(null)
async function loadVoiceConfig() {
  try { voiceConfig.value = await rpc('voice.config.get', {}) } catch { voiceConfig.value = null }
}

watch(voiceConfig, (cfg) => {
  setVoiceActiveId('tts', cfg?.tts?.provider)
  setVoiceActiveId('stt', cfg?.stt?.provider)
}, { immediate: true })

watch(tab, (value) => {
  if (value !== 'routing') return
  refreshVoice()
  loadVoiceConfig()
})

const busy = ref<string | null>(null)
const testResults = reactive<Record<string, { text?: string | null; error?: string | null }>>({})

const sttProviders = computed(() => voiceProviders.stt)
const ttsProviders = computed(() => voiceProviders.tts)

// ── Provider config sheet ───────────────────────────────────
const providerOpen = ref(false)
const selected = ref<VoiceProvider | null>(null)
const providerForm = reactive({ apiKey: '', baseUrl: '', voice: '', model: '', languageCode: '' })

function configure(provider: VoiceProvider) {
  selected.value = provider
  Object.assign(providerForm, {
    apiKey: '',
    baseUrl: provider.settings?.baseUrl || '',
    voice: provider.settings?.voiceId || provider.settings?.voice || '',
    model: provider.settings?.model || '',
    languageCode: provider.settings?.languageCode || '',
  })
  providerOpen.value = true
}

const supportsBaseUrl = computed(() => selected.value?.capabilities?.baseUrl === true)
const supportsModel = computed(() => selected.value?.type === 'tts' || selected.value?.capabilities?.customModel === true)
const modelChoices = computed(() => selected.value?.capabilities?.modelChoices || [])

async function saveProvider() {
  const provider = selected.value
  if (!provider) return
  const opts: { voice?: string; model?: string; languageCode?: string; baseUrl?: string } = {}
  if (provider.type === 'tts' && providerForm.voice.trim()) opts.voice = providerForm.voice.trim()
  if (supportsModel.value && providerForm.model.trim()) opts.model = providerForm.model.trim()
  if (provider.type === 'tts' && providerForm.languageCode.trim()) opts.languageCode = providerForm.languageCode.trim()
  if (supportsBaseUrl.value && providerForm.baseUrl.trim()) opts.baseUrl = providerForm.baseUrl.trim()
  if (!providerForm.apiKey.trim() && !Object.keys(opts).length) { toast.error('Nothing to save', 'Provide an API key or a setting.'); return }
  busy.value = 'provider'
  try {
    if (providerForm.apiKey.trim()) await saveVoiceKey(provider.id, providerForm.apiKey.trim(), opts)
    else await saveVoiceSettings(provider.id, opts)
    providerOpen.value = false
    toast.success(`${provider.name} saved`)
  } catch (e) { toast.error("Couldn't save provider", errMsg(e)) } finally { busy.value = null }
}

/** Provider ids the gateway's `voice.provider.toggle` can actually write (crates/gateway/src/methods/voice.rs:1195). */
const TOGGLEABLE_VOICE_PROVIDERS: Record<string, Record<string, true>> = {
  tts: { elevenlabs: true, 'openai-tts': true, 'google-tts': true, piper: true, coqui: true },
  stt: { whisper: true, groq: true, deepgram: true, google: true, mistral: true, 'elevenlabs-stt': true, 'voxtral-local': true, 'whisper-cli': true, 'sherpa-onnx': true },
}

/** Env vars that pin this provider's on/off and routing (what the gateway re-applies on every load). */
function voiceEnvNames(provider: VoiceProvider): string {
  const prefix = provider.type === 'stt' ? 'MOLTIS_VOICE__STT__' : 'MOLTIS_VOICE__TTS__'
  const names = [`${prefix}PROVIDER`]
  if (provider.id === 'openai-tts') names.push('MOLTIS_VOICE__TTS__OPENAI__API_KEY', 'MOLTIS_VOICE__TTS__OPENAI__BASE_URL', 'MOLTIS_VOICE__TTS__OPENAI__VOICE')
  else if (provider.id === 'whisper-local') names.push('MOLTIS_VOICE__STT__WHISPER_LOCAL__ENDPOINT', 'MOLTIS_VOICE__STT__WHISPER_LOCAL__MODEL')
  else if (provider.id.startsWith('elevenlabs')) names.push('ELEVENLABS_API_KEY')
  else if (provider.id.startsWith('google')) names.push('GOOGLE_API_KEY')
  else if (provider.id === 'groq') names.push('GROQ_API_KEY')
  else if (provider.id === 'deepgram') names.push('DEEPGRAM_API_KEY')
  else if (provider.id === 'mistral') names.push('MISTRAL_API_KEY')
  else if (provider.id === 'whisper') names.push('OPENAI_API_KEY')
  return names.join(', ')
}

/** Server truth: a preferred (env-pinned) provider stays active even when its enabled flag is off. */
const providerIsOn = (provider: VoiceProvider) => provider.enabled === true || provider.preferred === true
const toggleable = (provider: VoiceProvider) => TOGGLEABLE_VOICE_PROVIDERS[provider.type || 'tts']?.[provider.id] === true
const lockedKey = (provider: VoiceProvider) => `${provider.type || 'tts'}:${provider.id}`
const lockedEnv = reactive<Record<string, true>>({})

// The payload carries no env flag, so pins declared in the compose lock on first render — no mutation is attempted.
watch([sttProviders, ttsProviders], (lists) => {
  for (const list of lists) for (const p of list) if (isVoiceEnvPinned(p.type, p.id)) lockedEnv[lockedKey(p)] = true
}, { immediate: true })

async function toggle(provider: VoiceProvider, enabled: boolean) {
  if (lockedEnv[lockedKey(provider)] || !toggleable(provider)) return
  busy.value = provider.id
  try {
    await toggleVoiceProvider(provider.id, enabled, provider.type || 'tts')
    const after = (provider.type === 'stt' ? sttProviders.value : ttsProviders.value).find((p) => p.id === provider.id)
    const effective = after ? providerIsOn(after) : false
    if (effective !== enabled) {
      // The mutation was written but the effective state did not move: an env override wins.
      lockedEnv[lockedKey(provider)] = true
      toast.info('Managed by server env', `${provider.name} stays ${effective ? 'on' : 'off'}. Overridden by: ${voiceEnvNames(provider)}.`)
    } else {
      toast.success(enabled ? `${provider.name} enabled` : `${provider.name} disabled`)
    }
  } catch (e) { toast.error("Couldn't toggle provider", errMsg(e)) } finally { busy.value = null }
}

async function testProvider(provider: VoiceProvider) {
  if (provider.type === 'stt') { await testStt(provider); return }
  busy.value = provider.id
  testResults[provider.id] = {}
  try {
    const user = gon.value?.identity?.user_name || 'friend'
    await testTts(`Hello ${user}, this is a voice test.`, provider.id)
  } catch (e) { testResults[provider.id] = { error: errMsg(e) }; toast.error('Voice test failed', errMsg(e)) }
  finally { busy.value = null }
}

async function setPreferred(provider: VoiceProvider) {
  busy.value = `preferred:${provider.id}`
  try { await setTtsProvider(provider.id); toast.success(`${provider.name} is the preferred TTS provider`) }
  catch (e) { toast.error("Couldn't set preferred provider", errMsg(e)) } finally { busy.value = null }
}

// ── STT test via microphone ─────────────────────────────────
const recording = ref<string | null>(null)
let recorder: MediaRecorder | null = null
let chunks: Blob[] = []

async function testStt(provider: VoiceProvider) {
  if (recording.value === provider.id) { recorder?.stop(); return }
  const sessionKey = chat.activeKey
  if (!sessionKey) { toast.error('Open a chat first', 'STT tests upload audio to the active session.'); return }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
    recorder = new MediaRecorder(stream, { mimeType: mime })
    chunks = []
    recorder.ondataavailable = (event: BlobEvent) => { if (event.data.size) chunks.push(event.data) }
    recorder.onstop = async () => {
      for (const track of stream.getTracks()) track.stop()
      recording.value = null
      const blob = new Blob(chunks, { type: recorder?.mimeType || mime })
      testResults[provider.id] = { text: null }
      try {
        const response = await fetch(`/api/sessions/${encodeURIComponent(sessionKey)}/upload?transcribe=true&provider=${encodeURIComponent(provider.id)}`, {
          method: 'POST', headers: { 'Content-Type': blob.type }, body: blob,
        })
        const data = await response.json().catch(() => ({}))
        if (response.ok && data?.transcription?.text) testResults[provider.id] = { text: data.transcription.text }
        else testResults[provider.id] = { error: data?.transcriptionError || data?.error || `STT failed (${response.status})` }
      } catch (e) { testResults[provider.id] = { error: errMsg(e) } }
    }
    recorder.start()
    recording.value = provider.id
  } catch (e) { toast.error('Microphone unavailable', errMsg(e)) }
}

// ── Personas ────────────────────────────────────────────────
const personaOpen = ref(false)
const personaNew = ref(false)
const personaForm = reactive({ id: '', label: '', description: '', profile: '', style: '', accent: '', pacing: '', openaiVoice: '', openaiModel: 'gpt-4o-mini-tts', elevenVoice: '' })

function newPersona() {
  personaNew.value = true
  Object.assign(personaForm, { id: '', label: '', description: '', profile: '', style: '', accent: '', pacing: '', openaiVoice: '', openaiModel: 'gpt-4o-mini-tts', elevenVoice: '' })
  personaOpen.value = true
}
function editPersona(item: VoicePersonaResponse) {
  personaNew.value = false
  const p = item.persona
  const openai = p.provider_bindings.find((b) => b.provider === 'openai')
  const eleven = p.provider_bindings.find((b) => b.provider === 'elevenlabs')
  Object.assign(personaForm, {
    id: p.id, label: p.label, description: p.description || '',
    profile: p.prompt.profile || '', style: p.prompt.style || '', accent: p.prompt.accent || '', pacing: p.prompt.pacing || '',
    openaiVoice: openai?.voice_id || '', openaiModel: openai?.model || 'gpt-4o-mini-tts', elevenVoice: eleven?.voice_id || '',
  })
  personaOpen.value = true
}

async function savePersona() {
  if (personaNew.value && (!personaForm.id.trim() || !personaForm.label.trim())) { toast.error('ID and name are required'); return }
  const prompt: Record<string, string> = {}
  for (const key of ['profile', 'style', 'accent', 'pacing'] as const) {
    const value = personaForm[key].trim()
    if (value) prompt[key] = value
  }
  const bindings = []
  if (personaForm.openaiVoice.trim() || personaForm.openaiModel.trim()) bindings.push({ provider: 'openai', voice_id: personaForm.openaiVoice.trim() || undefined, model: personaForm.openaiModel.trim() || undefined })
  if (personaForm.elevenVoice.trim()) bindings.push({ provider: 'elevenlabs', voice_id: personaForm.elevenVoice.trim() })
  busy.value = 'persona'
  try {
    if (personaNew.value) await createPersona({ id: personaForm.id.trim(), label: personaForm.label.trim(), description: personaForm.description.trim() || undefined, prompt, providerBindings: bindings })
    else await updatePersona(personaForm.id, { label: personaForm.label.trim(), description: personaForm.description.trim() || undefined, prompt, providerBindings: bindings })
    personaOpen.value = false
    toast.success('Persona saved')
  } catch (e) { toast.error("Couldn't save persona", errMsg(e)) } finally { busy.value = null }
}

async function testPersona(id: string, label: string) {
  busy.value = `persona:${id}`
  try { await testTts(`Hello, I'm ${label}. This is how I sound.`, undefined, id) }
  catch (e) { toast.error('Persona test failed', errMsg(e)) } finally { busy.value = null }
}
async function removePersona(id: string, label: string) {
  if (!await confirm({ title: `Delete “${label}”?`, text: 'This voice persona is removed permanently.', confirmLabel: 'Delete', danger: true })) return
  try { await deletePersona(id); toast.success('Persona deleted') } catch (e) { toast.error("Couldn't delete persona", errMsg(e)) }
}
async function activatePersona(id: string | null) {
  try { await setActivePersona(id); toast.success(id ? 'Persona activated' : 'Persona deactivated') }
  catch (e) { toast.error("Couldn't update persona", errMsg(e)) }
}

// ── Input settings ──────────────────────────────────────────
const pttKey = ref(localStorage.getItem('moltis_ptt_key') || 'Space')
const listening = ref(false)
const storedVad = localStorage.getItem('moltis_vad_sensitivity')
const vad = ref(storedVad === null ? 50 : Number(storedVad))
watch(vad, (value) => localStorage.setItem('moltis_vad_sensitivity', String(value)))
watch(pttKey, (value) => localStorage.setItem('moltis_ptt_key', value))

function captureKey() {
  if (listening.value) return
  listening.value = true
  const handler = (event: KeyboardEvent) => {
    event.preventDefault()
    event.stopPropagation()
    pttKey.value = event.key
    listening.value = false
    window.removeEventListener('keydown', handler, true)
  }
  window.addEventListener('keydown', handler, true)
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <UiSection title="Voice engines" description="What speaks for you, and what turns your speech into text.">
      <div class="grid gap-3 sm:grid-cols-2">
        <UiCard>
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-[15px] font-medium text-fg">Text to speech</p>
              <p class="mt-0.5 text-[13px] text-muted">
                {{ ttsMode === 'server' ? `Server · ${serverTtsProvider || 'voice'}` : ttsMode === 'device' ? 'This device (system voice)' : 'Not available' }}
              </p>
              <p v-if="ttsMode === 'server'" class="mt-0.5 text-[12px] text-muted">
                {{ ttsVia ? `via ${ttsVia} (${ttsLocal ? 'local' : 'external'})` : ttsLocal ? 'on your Moltis server' : 'external provider key' }}
              </p>
              <p class="mt-1 text-[13px] text-faint">
                {{ ttsMode === 'server' ? 'Replies are spoken by the server’s voice.' : ttsMode === 'device' ? 'Uses the voice built into your phone or browser. Nothing extra to set up.' : 'This browser has no built-in voice, and no server voice is set up.' }}
              </p>
              <p v-if="ttsMode === 'server'" class="mt-1 text-[12px] text-faint">
                {{ ttsLocal ? 'Runs on your Moltis server — no API key needed.' : 'Uses an external provider key.' }}
              </p>
              <p class="mt-1 text-[12px] text-faint">On-device fallback: {{ deviceTts ? 'available' : 'not supported' }}</p>
            </div>
            <UiBadge :tone="ttsMode === 'none' ? 'neutral' : ttsMode === 'server' ? 'warning' : 'success'" dot>{{ ttsMode === 'none' ? 'Off' : ttsMode === 'server' ? 'Configured' : 'Ready' }}</UiBadge>
          </div>
        </UiCard>
        <UiCard>
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-[15px] font-medium text-fg">Speech to text</p>
              <p class="mt-0.5 text-[13px] text-muted">
                {{ sttMode === 'server' ? `Server · ${serverSttProvider || 'speech to text'}` : sttMode === 'device' ? 'This device (browser dictation)' : 'Not available' }}
              </p>
              <p v-if="sttMode === 'server'" class="mt-0.5 text-[12px] text-muted">
                {{ sttVia ? `via ${sttVia} (${sttLocal ? 'local' : 'external'})` : sttLocal ? 'on your Moltis server' : 'external provider key' }}
              </p>
              <p class="mt-1 text-[13px] text-faint">
                {{ sttMode === 'server' ? 'Your recordings are turned into text by the server.' : sttMode === 'device' ? 'Dictation types what you say. Audio stays on this device.' : 'Voice typing isn’t available in this browser.' }}
              </p>
              <p v-if="sttMode === 'server'" class="mt-1 text-[12px] text-faint">
                {{ sttLocal ? 'Runs on your Moltis server — no API key needed.' : 'Uses an external provider key.' }}
              </p>
              <p class="mt-1 text-[12px] text-faint">On-device fallback: {{ deviceStt ? 'available' : 'not supported' }}</p>
            </div>
            <UiBadge :tone="sttMode === 'none' ? 'neutral' : sttMode === 'server' ? 'warning' : 'success'" dot>{{ sttMode === 'none' ? 'Off' : sttMode === 'server' ? 'Configured' : 'Ready' }}</UiBadge>
          </div>
        </UiCard>
      </div>
      <UiCard>
        <UiSwitch
          :model-value="autoRead"
          :disabled="ttsMode === 'none'"
          label="Auto read replies"
          description="Speak each new reply aloud as it arrives."
          @update:model-value="setAutoRead"
        />
      </UiCard>
    </UiSection>

    <UiTabs v-model="tab" :tabs="[
      { value: 'stt', label: 'Speech to text' },
      { value: 'tts', label: 'Text to speech' },
      { value: 'routing', label: 'Routing', icon: 'lucide:route' },
      { value: 'personas', label: 'Personas', count: personas.length },
      { value: 'input', label: 'Input settings' },
    ]" />

    <div v-if="(voiceLoading || connecting) && !sttProviders.length && !ttsProviders.length" class="flex flex-col gap-3">
      <UiSkeleton class="h-20" />
      <UiSkeleton class="h-20" />
      <p v-if="connecting" class="px-1 text-[13px] text-faint">Connecting to the gateway…</p>
    </div>
    <UiEmpty v-else-if="voiceError" icon="lucide:cloud-off" title="Couldn't load voice settings" :text="voiceError">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshVoice()">Try again</UiButton></template>
    </UiEmpty>

    <template v-else>
      <template v-if="tab === 'routing'">
        <VoiceRoutingCard
          kind="tts"
          :providers="ttsProviders"
          :active-id="voiceConfig?.tts?.provider ?? null"
          :loading="voiceLoading || connecting"
          :error="voiceError"
          :device-supported="deviceTts"
        />
        <VoiceRoutingCard
          kind="stt"
          :providers="sttProviders"
          :active-id="voiceConfig?.stt?.provider ?? null"
          :loading="voiceLoading || connecting"
          :error="voiceError"
          :device-supported="deviceStt"
        />
      </template>

      <UiSection v-if="tab === 'stt'" title="Speech to text" description="Use the microphone button in chat to record and transcribe voice input.">
        <UiCard v-if="gon?.stt_enabled === false" class="mb-3 border-warning/40 bg-warning-soft/20">
          <p class="text-[13px] text-muted">Speech-to-text is disabled in your config (<code class="font-mono">voice.stt.enabled = false</code>). Providers are shown for reference.</p>
        </UiCard>
        <UiCard :padded="false">
          <UiEmpty v-if="!sttProviders.length" icon="lucide:mic-off" title="No STT providers" text="The server didn't report any speech-to-text providers." />
          <div v-else class="divide-y divide-line">
            <div v-for="provider in sttProviders" :key="provider.id" class="flex flex-col gap-2 px-4 py-3">
              <div class="flex flex-wrap items-center gap-2">
                <div class="min-w-0 flex-1">
                  <p class="text-[15px] font-medium text-fg">{{ provider.name }}</p>
                  <p class="text-[13px] text-muted">{{ provider.description || provider.settingsSummary || provider.hint || provider.category }}</p>
                </div>
                <UiBadge :tone="provider.available ? 'success' : 'neutral'" dot>{{ provider.available ? 'Ready' : 'Not configured' }}</UiBadge>
                <UiBadge v-if="lockedEnv[lockedKey(provider)]" tone="warning" icon="lucide:lock">Managed by server env</UiBadge>
                <UiBadge v-else-if="!toggleable(provider)" tone="neutral" icon="lucide:lock">Read-only</UiBadge>
                <UiTooltip v-if="lockedEnv[lockedKey(provider)]" :text="`Managed by server env: ${voiceEnvNames(provider)}`">
                  <UiSwitch :model-value="providerIsOn(provider)" disabled />
                </UiTooltip>
                <UiSwitch
                  v-else
                  :model-value="providerIsOn(provider)"
                  :disabled="busy === provider.id || !toggleable(provider)"
                  @update:model-value="(v: boolean) => toggle(provider, v)"
                />
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <UiButton size="sm" icon="lucide:settings-2" @click="configure(provider)">Configure</UiButton>
                <UiButton size="sm" icon="lucide:mic" :disabled="!provider.available" :loading="busy === provider.id" @click="testProvider(provider)">
                  {{ recording === provider.id ? 'Stop recording' : 'Record test' }}
                </UiButton>
                <span class="truncate text-[13px]" :class="testResults[provider.id]?.error ? 'text-danger' : 'text-muted'">
                  {{ testResults[provider.id]?.error || (testResults[provider.id]?.text ? `“${testResults[provider.id]?.text}”` : '') }}
                </span>
              </div>
              <p v-if="lockedEnv[lockedKey(provider)]" class="text-[12px] leading-snug text-faint">
                Pinned on the server by <code class="font-mono">{{ voiceEnvNames(provider) }}</code>. The switch follows the effective state.
              </p>
              <p v-else-if="!toggleable(provider)" class="text-[12px] leading-snug text-faint">
                The gateway has no enable switch for this provider; set it in the config file instead.
              </p>
            </div>
          </div>
        </UiCard>
      </UiSection>

      <UiSection v-if="tab === 'tts'" title="Text to speech" description="Configure providers and test how replies sound.">
        <UiCard v-if="gon?.tts_enabled === false" class="mb-3 border-warning/40 bg-warning-soft/20">
          <p class="text-[13px] text-muted">Text-to-speech is disabled in your config (<code class="font-mono">voice.tts.enabled = false</code>).</p>
        </UiCard>
        <UiCard :padded="false">
          <UiEmpty v-if="!ttsProviders.length" icon="lucide:volume-x" title="No TTS providers" text="The server didn't report any text-to-speech providers." />
          <div v-else class="divide-y divide-line">
            <div v-for="provider in ttsProviders" :key="provider.id" class="flex flex-col gap-2 px-4 py-3">
              <div class="flex flex-wrap items-center gap-2">
                <div class="min-w-0 flex-1">
                  <p class="text-[15px] font-medium text-fg">{{ provider.name }} <UiBadge v-if="provider.preferred" tone="accent">Preferred</UiBadge></p>
                  <p class="text-[13px] text-muted">{{ provider.description || provider.settingsSummary || provider.hint || provider.category }}</p>
                </div>
                <UiBadge :tone="provider.available ? 'success' : 'neutral'" dot>{{ provider.available ? 'Ready' : 'Not configured' }}</UiBadge>
                <UiBadge v-if="lockedEnv[lockedKey(provider)]" tone="warning" icon="lucide:lock">Managed by server env</UiBadge>
                <UiBadge v-else-if="!toggleable(provider)" tone="neutral" icon="lucide:lock">Read-only</UiBadge>
                <UiTooltip v-if="lockedEnv[lockedKey(provider)]" :text="`Managed by server env: ${voiceEnvNames(provider)}`">
                  <UiSwitch :model-value="providerIsOn(provider)" disabled />
                </UiTooltip>
                <UiSwitch
                  v-else
                  :model-value="providerIsOn(provider)"
                  :disabled="busy === provider.id || !toggleable(provider)"
                  @update:model-value="(v: boolean) => toggle(provider, v)"
                />
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <UiButton size="sm" icon="lucide:settings-2" @click="configure(provider)">Configure</UiButton>
                <UiButton size="sm" icon="lucide:play" :disabled="!provider.available" :loading="busy === provider.id" @click="testProvider(provider)">Test voice</UiButton>
                <UiButton v-if="!provider.preferred" size="sm" :loading="busy === `preferred:${provider.id}`" @click="setPreferred(provider)">Make preferred</UiButton>
                <span class="text-[13px] text-danger">{{ testResults[provider.id]?.error }}</span>
              </div>
              <p v-if="lockedEnv[lockedKey(provider)]" class="text-[12px] leading-snug text-faint">
                Pinned on the server by <code class="font-mono">{{ voiceEnvNames(provider) }}</code>. The switch follows the effective state.
              </p>
              <p v-else-if="!toggleable(provider)" class="text-[12px] leading-snug text-faint">
                The gateway has no enable switch for this provider; set it in the config file instead.
              </p>
            </div>
          </div>
        </UiCard>
      </UiSection>

      <UiSection v-if="tab === 'personas'" title="Voice personas" description="Named voice identities with a stable character and provider bindings.">
        <template #actions><UiButton size="sm" icon="lucide:plus" @click="newPersona">New persona</UiButton></template>
        <UiCard :padded="false">
          <UiEmpty v-if="!personas.length" icon="lucide:drama" title="No personas yet" text="Create one to give spoken replies a consistent character.">
            <template #action><UiButton icon="lucide:plus" @click="newPersona">Create persona</UiButton></template>
          </UiEmpty>
          <div v-else class="divide-y divide-line">
            <div v-for="item in personas" :key="item.persona.id" class="flex flex-col gap-2 px-4 py-3">
              <div class="flex flex-wrap items-center gap-2">
                <div class="min-w-0 flex-1">
                  <p class="flex flex-wrap items-center gap-2 text-[15px] font-medium text-fg">
                    {{ item.persona.label }}
                    <UiBadge v-if="item.isActive" tone="accent" dot>Active</UiBadge>
                    <UiBadge v-for="b in item.persona.provider_bindings" :key="b.provider" tone="neutral">{{ b.provider }}{{ b.voice_id ? `: ${b.voice_id}` : '' }}</UiBadge>
                  </p>
                  <p v-if="item.persona.description" class="text-[13px] text-muted">{{ item.persona.description }}</p>
                  <p v-if="item.persona.prompt.profile" class="truncate text-[12px] italic text-faint">{{ item.persona.prompt.profile }}</p>
                </div>
              </div>
              <div class="flex flex-wrap gap-2">
                <UiButton size="sm" icon="lucide:play" :loading="busy === `persona:${item.persona.id}`" @click="testPersona(item.persona.id, item.persona.label)">Test</UiButton>
                <UiButton size="sm" icon="lucide:pencil" @click="editPersona(item)">Edit</UiButton>
                <UiButton size="sm" :loading="busy === 'persona'" @click="activatePersona(item.isActive ? null : item.persona.id)">{{ item.isActive ? 'Deactivate' : 'Activate' }}</UiButton>
                <UiButton size="sm" variant="danger" @click="removePersona(item.persona.id, item.persona.label)">Delete</UiButton>
              </div>
            </div>
          </div>
        </UiCard>
      </UiSection>

      <UiSection v-if="tab === 'input'" title="Input settings" description="Push-to-talk key and voice-activity detection sensitivity.">
        <UiCard>
          <div class="flex max-w-md flex-col gap-4">
            <UiField label="Push-to-talk key" hint="Press any key while capturing.">
              <UiButton :icon="listening ? 'lucide:keyboard' : 'lucide:key-round'" @click="captureKey">{{ listening ? 'Press any key…' : pttKey }}</UiButton>
            </UiField>
            <UiField label="VAD sensitivity" hint="0 = only loud speech starts recording; 100 = very sensitive.">
              <UiSlider v-model="vad" :min="0" :max="100" :step="1" show-value />
            </UiField>
            <p class="text-[13px] text-faint">Stored on this device for the chat composer.</p>
          </div>
        </UiCard>
        <UiCard v-if="voxtralReqs" class="mt-3">
          <p class="text-sm font-medium text-fg">Local Voxtral requirements</p>
          <p class="mt-1 text-[13px]" :class="voxtralReqs.compatible ? 'text-success' : 'text-warning'">
            {{ voxtralReqs.compatible ? 'This machine meets the requirements.' : 'This machine does not meet the requirements.' }}
          </p>
          <p v-for="(reason, i) in voxtralReqs.reasons" :key="i" class="text-[13px] text-muted">• {{ reason }}</p>
        </UiCard>
      </UiSection>
    </template>

    <UiSheet v-model:open="providerOpen" :title="selected ? `Configure ${selected.name}` : 'Configure provider'" description="API key, base URL, voice and model settings.">
      <form id="provider-form" class="flex flex-col gap-4" @submit.prevent="saveProvider">
        <UiField label="API key" :hint="selected?.keyUrl ? `Get one at ${selected.keyUrl}` : 'Leave blank to keep the current key'">
          <UiInput v-model="providerForm.apiKey" type="password" :placeholder="selected?.keyPlaceholder || 'Leave blank to keep existing key'" />
        </UiField>
        <UiField v-if="supportsBaseUrl" label="Base URL" hint="For a local or OpenAI-compatible endpoint.">
          <UiInput v-model="providerForm.baseUrl" placeholder="http://localhost:8000/v1" />
        </UiField>
        <UiField v-if="selected?.type === 'tts'" label="Voice" hint="Voice id or name.">
          <UiInput v-model="providerForm.voice" placeholder="alloy / 21m00Tcm4TlvDq8ikWAM" />
        </UiField>
        <UiField v-if="supportsModel" label="Model" hint="Optional model override.">
          <UiSelect v-if="modelChoices.length" v-model="providerForm.model" :options="modelChoices.map((m) => ({ value: m, label: m }))" placeholder="Choose a model" />
          <UiInput v-else v-model="providerForm.model" placeholder="Model id" />
        </UiField>
        <UiField v-if="selected?.type === 'tts'" label="Language" hint="Optional language code.">
          <UiInput v-model="providerForm.languageCode" placeholder="en" />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="providerOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="provider-form" :loading="busy === 'provider'">Save</UiButton>
      </template>
    </UiSheet>

    <UiSheet v-model:open="personaOpen" :title="personaNew ? 'New voice persona' : 'Edit voice persona'" description="Character, delivery instructions and provider voice bindings.">
      <form id="persona-form" class="flex flex-col gap-4" @submit.prevent="savePersona">
        <UiField v-if="personaNew" label="ID" required hint="Lowercase, no spaces."><UiInput v-model="personaForm.id" placeholder="alfred" /></UiField>
        <UiField label="Display name" required><UiInput v-model="personaForm.label" placeholder="Alfred the Butler" /></UiField>
        <UiField label="Description"><UiInput v-model="personaForm.description" placeholder="A wise British butler with dry wit" /></UiField>
        <UiField label="Character profile"><UiInput v-model="personaForm.profile" placeholder="A wise British butler, dry wit, formal" /></UiField>
        <UiField label="Delivery style"><UiInput v-model="personaForm.style" placeholder="Measured, deliberate, slightly amused" /></UiField>
        <UiField label="Accent"><UiInput v-model="personaForm.accent" placeholder="Received Pronunciation" /></UiField>
        <UiField label="Pacing"><UiInput v-model="personaForm.pacing" placeholder="Unhurried, with dramatic pauses" /></UiField>
        <div class="rounded-2xl border border-line bg-surface-2/60 p-3">
          <p class="text-[13px] font-medium text-fg">OpenAI TTS</p>
          <div class="mt-2 flex flex-col gap-3">
            <UiField label="Voice"><UiInput v-model="personaForm.openaiVoice" placeholder="alloy" /></UiField>
            <UiField label="Model"><UiInput v-model="personaForm.openaiModel" placeholder="gpt-4o-mini-tts" /></UiField>
          </div>
        </div>
        <div class="rounded-2xl border border-line bg-surface-2/60 p-3">
          <p class="text-[13px] font-medium text-fg">ElevenLabs</p>
          <UiField class="mt-2" label="Voice ID"><UiInput v-model="personaForm.elevenVoice" placeholder="21m00Tcm4TlvDq8ikWAM" /></UiField>
        </div>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="personaOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="persona-form" :loading="busy === 'persona'">{{ personaNew ? 'Create' : 'Save' }}</UiButton>
      </template>
    </UiSheet>
  </div>
</template>
