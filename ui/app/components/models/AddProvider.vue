<script setup lang="ts">
// Add-provider flow: API key, OAuth, local model, or a custom OpenAI-compatible endpoint.
import { errMsg } from '~/api/shared'
import {
  OPENAI_COMPATIBLE_PROVIDERS, providerBaseUrlError, stripModelNamespace, useModels,
  type HfSearchResult, type LocalModelInfo, type ModelInfo, type ProviderInfo, type SystemInfo, type ValidatedModel,
} from '~/api/models'

const open = defineModel<boolean>('open', { default: false })
const toast = useToast()
const { providers, models, validation, localDownloads, local, validateKey, saveKey, savePreferred, saveModel, addCustom, oauthStart, oauthComplete, waitForOAuth, testModel, refresh } = useModels()

const step = ref<'pick' | 'key' | 'models' | 'oauth' | 'local' | 'custom'>('pick')
const selected = ref<ProviderInfo | null>(null)
const busy = ref(false)
const error = ref('')

const apiKey = ref('')
const baseUrl = ref('')
const modelId = ref('')
const resultModels = ref<ValidatedModel[]>([])
const picked = ref<string[]>([])
const modelSearch = ref('')
const saveCtx = ref<{ mode: 'key' | 'preferred' | 'none'; provider: string }>({ mode: 'none', provider: '' })

const authUrl = ref('')
const verificationUrl = ref('')
const userCode = ref('')
const callback = ref('')
const awaiting = ref(false)
let oauthWait = 0

const sysInfo = ref<SystemInfo | null>(null)
const recModels = ref<LocalModelInfo[]>([])
const localLoading = ref(false)
const backend = ref('')
const hfQuery = ref('')
const hfResults = ref<HfSearchResult[]>([])
const hfBusy = ref(false)
const hfRepo = ref('')
const hfFilename = ref('')
const downloadId = ref<string | null>(null)

const sortedProviders = computed(() => [...providers.value].sort((a, b) => {
  const ao = Number.isFinite(a.uiOrder) ? (a.uiOrder as number) : Number.MAX_SAFE_INTEGER
  const bo = Number.isFinite(b.uiOrder) ? (b.uiOrder as number) : Number.MAX_SAFE_INTEGER
  return ao === bo ? a.displayName.localeCompare(b.displayName) : ao - bo
}))
const needsModel = computed(() => !!selected.value?.requiresModel || selected.value?.name === 'venice')
const showEndpoint = computed(() => !!selected.value && OPENAI_COMPATIBLE_PROVIDERS.includes(selected.value.name))
const modelOptions = computed(() => resultModels.value.map((m) => ({ id: m.id, label: m.displayName || m.id })))
const filteredModels = computed(() => {
  const q = modelSearch.value.trim().toLowerCase()
  if (!q) return modelOptions.value
  return modelOptions.value.filter((m) => m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q))
})
const activeBackend = computed(() => backend.value || sysInfo.value?.recommendedBackend || 'GGUF')
const download = computed(() => (downloadId.value ? localDownloads[downloadId.value] : undefined))

function stopWaiting() {
  oauthWait++
  awaiting.value = false
}

function reset() {
  oauthWait++
  step.value = 'pick'
  selected.value = null
  error.value = ''
  apiKey.value = ''
  baseUrl.value = ''
  modelId.value = ''
  resultModels.value = []
  picked.value = []
  modelSearch.value = ''
  saveCtx.value = { mode: 'none', provider: '' }
  authUrl.value = ''
  verificationUrl.value = ''
  userCode.value = ''
  callback.value = ''
  awaiting.value = false
  sysInfo.value = null
  recModels.value = []
  hfQuery.value = ''
  hfResults.value = []
  hfRepo.value = ''
  hfFilename.value = ''
  downloadId.value = null
}
watch(open, (v) => { if (v) reset(); else stopWaiting() })

function choose(p: ProviderInfo) {
  selected.value = p
  error.value = ''
  if (p.authType === 'oauth') { step.value = 'oauth'; void startOAuth() }
  else if (p.authType === 'local') { step.value = 'local'; void loadLocal() }
  else { step.value = 'key'; if (p.defaultBaseUrl) baseUrl.value = '' }
}

function togglePick(id: string) {
  picked.value = picked.value.includes(id) ? picked.value.filter((x) => x !== id) : [...picked.value, id]
}

function goModels(models: ValidatedModel[], mode: 'key' | 'preferred' | 'none', provider: string) {
  resultModels.value = models
  picked.value = []
  modelSearch.value = ''
  saveCtx.value = { mode, provider }
  step.value = 'models'
}

/* ── API key ─────────────────────────────────────────────── */
async function submitKey() {
  const p = selected.value
  if (!p) return
  error.value = ''
  const key = apiKey.value.trim()
  if (!key && !p.keyOptional) { error.value = 'API key is required.'; return }
  if (needsModel.value && !modelId.value.trim()) { error.value = 'Model ID is required.'; return }
  const endpointError = providerBaseUrlError(baseUrl.value)
  if (endpointError) { error.value = endpointError; return }
  busy.value = true
  try {
    const keyVal = key || p.name
    const result = await validateKey({ provider: p.name, apiKey: keyVal, baseUrl: baseUrl.value || null, model: modelId.value.trim() || null })
    if (!result.valid) { error.value = result.error || 'Failed to connect. Please check your credentials.'; return }
    if (needsModel.value) {
      await saveKey({ provider: p.name, apiKey: keyVal, baseUrl: baseUrl.value || null, model: modelId.value.trim() || null })
      done(`${p.displayName} is ready.`)
      return
    }
    if (result.models?.length) { goModels(result.models, 'key', p.name); return }
    error.value = 'No models discovered. Please specify a model ID.'
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

/* ── Custom OpenAI-compatible ────────────────────────────── */
async function submitCustom() {
  error.value = ''
  if (!baseUrl.value.trim()) { error.value = 'Endpoint URL is required.'; return }
  if (!apiKey.value.trim()) { error.value = 'API key is required.'; return }
  const endpointError = providerBaseUrlError(baseUrl.value)
  if (endpointError) { error.value = endpointError; return }
  busy.value = true
  try {
    const res = await addCustom({ baseUrl: baseUrl.value.trim(), apiKey: apiKey.value.trim(), model: modelId.value.trim() || null })
    const name = res?.providerName || 'custom'
    const val = await validateKey({ provider: name, apiKey: apiKey.value.trim(), baseUrl: baseUrl.value.trim(), model: modelId.value.trim() || null })
    if (val.models?.length) { goModels(val.models, 'none', name); return }
    if (modelId.value.trim()) {
      await saveModel(name, stripModelNamespace(modelId.value.trim()))
      done(`${res?.displayName || name} is ready.`)
      return
    }
    error.value = val.error || 'No models discovered. Please specify a model ID.'
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

/* ── Model selection after auth ──────────────────────────── */
function normalizeUrl(u: string): string {
  try {
    const x = new URL(u)
    return `${x.host}${x.pathname.replace(/\/+$/, '')}`.toLowerCase()
  } catch {
    return u.replace(/\/+$/, '').toLowerCase()
  }
}
/** Native behaviour: a non-default OpenAI endpoint becomes a `custom-*` provider. */
function customOpenAiEndpoint(): boolean {
  const p = selected.value
  if (!p || p.name !== 'openai' || !baseUrl.value.trim()) return false
  return normalizeUrl(baseUrl.value.trim()) !== normalizeUrl(p.defaultBaseUrl || 'https://api.openai.com/v1')
}

async function submitModels() {
  const ctx = saveCtx.value
  if (ctx.mode !== 'none' && !picked.value.length) { error.value = 'Select at least one model to continue.'; return }
  busy.value = true
  try {
    if (ctx.mode === 'key') {
      let saveProvider = ctx.provider
      let ids = picked.value
      let testId = picked.value[0]!
      if (customOpenAiEndpoint()) {
        ids = picked.value.map(stripModelNamespace)
        const res = await addCustom({ baseUrl: baseUrl.value.trim(), apiKey: apiKey.value.trim(), model: ids[0] })
        saveProvider = res?.providerName || 'custom'
        testId = `${saveProvider}::${ids[0]}`
      } else {
        await saveKey({ provider: ctx.provider, apiKey: apiKey.value.trim() || selected.value?.name || '', baseUrl: baseUrl.value || null, model: null })
      }
      const t = await testModel(testId)
      if (!t.ok && !/timed out|model service/i.test(t.error || '')) {
        error.value = t.error || 'Model test failed. Try another model.'
        return
      }
      await savePreferred(saveProvider, ids)
    } else if (ctx.mode === 'preferred') {
      await savePreferred(ctx.provider, picked.value)
    }
    done('Saved.')
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

/* ── OAuth ───────────────────────────────────────────────── */
async function startOAuth() {
  const p = selected.value
  if (!p) return
  error.value = ''
  busy.value = true
  try {
    const res = await oauthStart(p.name)
    if (res.status === 'already') { await finishOAuth(`${p.displayName} was already connected.`); return }
    if (res.status === 'browser' && res.authUrl) {
      authUrl.value = res.authUrl
      window.open(res.authUrl, '_blank', 'noopener')
      awaiting.value = true
      busy.value = false
      const token = ++oauthWait
      const ok = await waitForOAuth(p.name)
      if (token !== oauthWait) return
      if (ok) await finishOAuth(`${p.displayName} connected.`)
      else { awaiting.value = false; error.value = 'OAuth timed out. Please try again.' }
      return
    }
    if (res.status === 'device' && res.verificationUrl && res.userCode) {
      verificationUrl.value = res.verificationUrl
      userCode.value = res.userCode
      awaiting.value = true
      busy.value = false
      const token = ++oauthWait
      const ok = await waitForOAuth(p.name)
      if (token !== oauthWait) return
      if (ok) await finishOAuth(`${p.displayName} connected.`)
      else { awaiting.value = false; error.value = 'OAuth timed out. Please try again.' }
      return
    }
    error.value = res.error || 'Failed to start OAuth.'
  } finally {
    busy.value = false
  }
}

async function submitCallback() {
  const p = selected.value
  if (!p) return
  if (!callback.value.trim()) { error.value = 'Paste the callback URL (or code#state) to continue.'; return }
  oauthWait++
  awaiting.value = false
  busy.value = true
  try {
    await oauthComplete(p.name, callback.value.trim())
    await finishOAuth(`${p.displayName} connected.`)
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

async function finishOAuth(message: string) {
  const p = selected.value
  if (!p) return
  awaiting.value = false
  await refresh()
  const needle = p.name.replace(/-/g, '').toLowerCase()
  const found: ValidatedModel[] = models.value
    .filter((m: ModelInfo) => (m.provider || '').replace(/-/g, '').toLowerCase().includes(needle))
    .map((m) => ({ id: m.id, displayName: m.displayName || m.id, provider: m.provider, supportsTools: m.supportsTools }))
  if (found.length) {
    saveCtx.value = { mode: 'none', provider: p.name }
    resultModels.value = found
    step.value = 'models'
    return
  }
  done(message)
}

/* ── Local models ────────────────────────────────────────── */
async function loadLocal() {
  localLoading.value = true
  error.value = ''
  try {
    const [si, list] = await Promise.all([local.systemInfo(), local.models()])
    sysInfo.value = si
    recModels.value = list
    backend.value = si?.recommendedBackend || ''
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    localLoading.value = false
  }
}

async function configureModel(id: string) {
  error.value = ''
  downloadId.value = id
  try { await local.configure(id, activeBackend.value) }
  catch (e) { downloadId.value = null; error.value = errMsg(e) }
}

async function searchHf() {
  if (!hfQuery.value.trim()) return
  hfBusy.value = true
  hfResults.value = []
  try { hfResults.value = await local.searchHf(hfQuery.value.trim(), activeBackend.value) }
  catch (e) { error.value = errMsg(e) }
  finally { hfBusy.value = false }
}

function useSearchResult(r: HfSearchResult) {
  hfRepo.value = r.id
}

async function configureCustom() {
  if (!hfRepo.value.trim()) { error.value = 'Enter a HuggingFace repo, or search above.'; return }
  if (activeBackend.value === 'GGUF' && !hfFilename.value.trim()) { error.value = 'A GGUF filename is required.'; return }
  error.value = ''
  busy.value = true
  try {
    const res = await local.configureCustom({
      hfRepo: hfRepo.value.trim(),
      backend: activeBackend.value,
      ...(activeBackend.value === 'GGUF' ? { hfFilename: hfFilename.value.trim() } : {}),
    })
    downloadId.value = res?.modelId || hfRepo.value
    toast.success('Downloading', hfRepo.value.trim())
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

function done(message: string) {
  toast.success(message)
  open.value = false
}

const bytesMb = (n?: number) => (n == null ? null : (n / (1024 * 1024)).toFixed(1))
</script>

<template>
  <UiSheet v-model:open="open" title="Add a model provider" description="Bring your own key, sign in, or run a model locally." width="34rem">
    <div class="flex flex-col gap-4">
      <!-- Pick provider -->
      <template v-if="step === 'pick'">
        <div class="flex flex-col gap-1.5">
          <button
            v-for="p in sortedProviders"
            :key="p.name"
            type="button"
            class="press flex min-h-14 w-full items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-left hover:bg-surface-2"
            @click="choose(p)"
          >
            <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted ring-1 ring-line">
              <Icon :name="p.authType === 'oauth' ? 'lucide:key-round' : p.authType === 'local' ? 'lucide:hard-drive' : 'lucide:cloud'" class="size-5" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[15px] font-medium text-fg">{{ p.displayName }}</span>
              <span class="mt-0.5 flex flex-wrap gap-1 text-xs text-muted">
                <UiBadge tone="neutral">{{ p.authType === 'oauth' ? 'OAuth' : p.authType === 'local' ? 'Local' : 'API key' }}</UiBadge>
                <UiBadge v-if="p.configured" tone="success" dot>configured</UiBadge>
                <UiBadge v-if="p.isCustom" tone="accent">Custom</UiBadge>
              </span>
            </span>
            <Icon name="lucide:chevron-right" class="size-4 shrink-0 text-faint" aria-hidden="true" />
          </button>
        </div>
        <div class="border-t border-line pt-3">
          <button type="button" class="press flex min-h-14 w-full items-center gap-3 rounded-2xl border border-dashed border-line-strong px-3.5 py-2.5 text-left hover:bg-surface-2" @click="step = 'custom'; error = ''">
            <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon name="lucide:plug" class="size-5" aria-hidden="true" /></span>
            <span class="min-w-0 flex-1">
              <span class="block text-[15px] font-medium text-fg">OpenAI compatible</span>
              <span class="mt-0.5 block text-[13px] text-muted">Any endpoint with a base URL and key</span>
            </span>
            <Icon name="lucide:chevron-right" class="size-4 shrink-0 text-faint" aria-hidden="true" />
          </button>
        </div>
      </template>

      <!-- API key -->
      <template v-else-if="step === 'key' && selected">
        <p class="text-sm text-muted">Enter your credentials for {{ selected?.displayName }}. We check them before saving.</p>
        <UiField label="API key" :hint="selected?.keyOptional ? 'Optional for this provider' : 'Starts with sk-…'" required>
          <UiInput v-model="apiKey" type="password" icon="lucide:key-round" :placeholder="selected?.keyOptional ? '(optional)' : 'sk-…'" autofocus />
        </UiField>
        <UiField v-if="showEndpoint" label="Endpoint" hint="Leave empty to use the default endpoint">
          <UiInput v-model="baseUrl" placeholder="https://api.example.com/v1" />
        </UiField>
        <UiField v-if="needsModel" label="Model ID" required>
          <UiInput v-model="modelId" placeholder="model-id" />
        </UiField>
        <div v-if="validation.running" class="flex flex-col gap-1.5">
          <UiProgress :value="validation.value" />
          <p class="text-[13px] text-muted">{{ validation.message }}</p>
        </div>
        <p v-if="error" role="alert" class="text-[13px] text-danger">{{ error }}</p>
        <div class="flex gap-2">
          <UiButton variant="ghost" @click="step = 'pick'; error = ''">Back</UiButton>
          <UiButton variant="solid" :loading="busy" icon="lucide:plug" @click="submitKey">Save</UiButton>
        </div>
      </template>

      <!-- Custom endpoint -->
      <template v-else-if="step === 'custom'">
        <UiField label="Endpoint URL" hint="The API base, not a completion path" required>
          <UiInput v-model="baseUrl" placeholder="https://api.example.com/v1" autofocus />
        </UiField>
        <UiField label="API key" required>
          <UiInput v-model="apiKey" type="password" icon="lucide:key-round" placeholder="sk-…" />
        </UiField>
        <UiField label="Model ID" hint="Leave blank to discover models automatically">
          <UiInput v-model="modelId" placeholder="my-model" />
        </UiField>
        <div v-if="validation.running" class="flex flex-col gap-1.5">
          <UiProgress :value="validation.value" />
          <p class="text-[13px] text-muted">{{ validation.message }}</p>
        </div>
        <p v-if="error" role="alert" class="text-[13px] text-danger">{{ error }}</p>
        <div class="flex gap-2">
          <UiButton variant="ghost" @click="step = 'pick'; error = ''">Back</UiButton>
          <UiButton variant="solid" :loading="busy" icon="lucide:plus" @click="submitCustom">Add provider</UiButton>
        </div>
      </template>

      <!-- Model selection -->
      <template v-else-if="step === 'models'">
        <p class="text-sm text-muted">{{ saveCtx.mode === 'none' ? 'Pick the models you want pinned to the top of the picker.' : 'Select the models to enable for this provider.' }}</p>
        <UiInput v-if="resultModels.length > 5" v-model="modelSearch" placeholder="Search models…" icon="lucide:search" clearable />
        <div class="scroll-y flex max-h-72 flex-col gap-1.5">
          <UiCheckbox
            v-for="m in filteredModels"
            :key="m.id"
            :model-value="picked.includes(m.id)"
            :label="m.label"
            :description="m.id"
            @update:model-value="togglePick(m.id)"
          />
          <p v-if="!filteredModels.length" class="py-3 text-center text-[13px] text-muted">No models match your search.</p>
        </div>
        <p class="text-[13px] text-muted">{{ picked.length }} selected</p>
        <div v-if="validation.running" class="flex flex-col gap-1.5">
          <UiProgress :value="validation.value" />
          <p class="text-[13px] text-muted">{{ validation.message }}</p>
        </div>
        <p v-if="error" role="alert" class="text-[13px] text-danger">{{ error }}</p>
        <div class="flex gap-2">
          <UiButton variant="ghost" @click="step = 'pick'; error = ''">Back</UiButton>
          <UiButton variant="solid" :loading="busy" icon="lucide:check" @click="submitModels">
            {{ saveCtx.mode === 'none' ? 'Done' : 'Save' }}
          </UiButton>
        </div>
      </template>

      <!-- OAuth -->
      <template v-else-if="step === 'oauth' && selected">
        <p class="text-sm text-muted">Sign in to {{ selected?.displayName }} in your browser. This window will notice when you're done.</p>
        <div v-if="awaiting" class="flex flex-col gap-1 rounded-xl border border-line bg-surface-2 px-3.5 py-3">
          <span class="flex items-center gap-2 text-[13px] text-muted"><UiSpinner :size="16" /> Waiting for sign-in…</span>
          <a v-if="authUrl" :href="authUrl" target="_blank" rel="noopener noreferrer" class="text-[13px] font-medium text-accent underline">
            Open the sign-in page
          </a>
        </div>
        <div v-if="verificationUrl" class="rounded-xl border border-line bg-surface-2 px-3.5 py-3 text-[13px] text-muted">
          Go to
          <a :href="verificationUrl" target="_blank" rel="noopener noreferrer" class="font-medium text-accent underline">{{ verificationUrl }}</a>
          and enter code <strong class="font-mono text-fg">{{ userCode }}</strong>
        </div>
        <div class="border-t border-line pt-3">
          <p class="mb-1.5 text-[13px] text-muted">If the browser callback didn't work, paste the redirect URL (or code#state).</p>
          <div class="flex gap-2">
            <UiInput v-model="callback" placeholder="http://localhost:1455/auth/callback?code=…" class="flex-1" />
            <UiButton :loading="busy" @click="submitCallback">Submit</UiButton>
          </div>
        </div>
        <p v-if="error" role="alert" class="text-[13px] text-danger">{{ error }}</p>
        <div class="flex gap-2">
          <UiButton variant="ghost" @click="step = 'pick'; error = ''">Back</UiButton>
          <UiButton v-if="!awaiting" variant="solid" :loading="busy" icon="lucide:log-in" @click="startOAuth">Connect</UiButton>
          <UiButton v-else variant="ghost" icon="lucide:x" @click="stopWaiting">Stop waiting</UiButton>
        </div>
      </template>

      <!-- Local -->
      <template v-else-if="step === 'local'">
        <div v-if="localLoading" class="flex justify-center py-8"><UiSpinner :size="20" /></div>
        <template v-else-if="sysInfo">
          <div class="flex flex-wrap gap-2 text-[13px] text-muted">
            <UiBadge tone="neutral">{{ sysInfo.totalRamGb }}GB RAM</UiBadge>
            <UiBadge tone="neutral">{{ sysInfo.memoryTier }}</UiBadge>
            <UiBadge v-if="sysInfo.hasGpu" tone="success" dot>GPU</UiBadge>
            <UiBadge v-if="sysInfo.isAppleSilicon" tone="accent">Apple silicon</UiBadge>
          </div>
          <UiField v-if="sysInfo.availableBackends.length > 1" label="Inference backend">
            <UiSelect v-model="backend" :options="sysInfo.availableBackends.map((b) => ({ value: b.id, label: b.name, hint: b.available ? undefined : 'not installed', disabled: !b.available }))" />
          </UiField>
          <p v-else-if="sysInfo.backendNote" class="text-[13px] text-muted">Backend: {{ sysInfo.backendNote }}</p>

          <div class="flex flex-col gap-1.5">
            <p class="text-[13px] font-medium text-fg">Recommended models</p>
            <div
              v-for="m in recModels.filter((x) => x.backend === activeBackend)"
              :key="m.id"
              class="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2.5"
            >
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="truncate text-[14px] font-medium text-fg">{{ m.displayName }}</span>
                  <UiBadge tone="neutral">{{ m.minRamGb }}GB</UiBadge>
                  <UiBadge v-if="m.suggested" tone="success">Recommended</UiBadge>
                  <UiBadge v-if="m.minRamGb > sysInfo.totalRamGb" tone="warning">Needs more RAM</UiBadge>
                </div>
                <p class="mt-0.5 text-xs text-faint">Context {{ Math.round(m.contextWindow / 1000) }}k tokens</p>
              </div>
              <UiButton size="sm" :disabled="m.minRamGb > sysInfo.totalRamGb" @click="configureModel(m.id)">Use</UiButton>
            </div>
            <p v-if="!recModels.some((x) => x.backend === activeBackend)" class="py-2 text-[13px] text-muted">No recommended models for this backend.</p>
          </div>

          <div class="flex flex-col gap-2 border-t border-line pt-3">
            <p class="text-[13px] font-medium text-fg">Search HuggingFace</p>
            <div class="flex gap-2">
              <UiInput v-model="hfQuery" placeholder="Search models…" icon="lucide:search" class="flex-1" @keydown.enter="searchHf" />
              <UiButton :loading="hfBusy" @click="searchHf">Search</UiButton>
            </div>
            <button
              v-for="r in hfResults.slice(0, 6)"
              :key="r.id"
              type="button"
              class="press flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-left hover:bg-surface-2"
              @click="useSearchResult(r)"
            >
              <span class="min-w-0">
                <span class="block truncate text-[14px] text-fg">{{ r.displayName }}</span>
                <span class="block truncate text-xs text-faint">{{ r.id }}</span>
              </span>
              <span class="shrink-0 text-xs text-muted">{{ r.backend }}{{ r.downloads ? ` · ↓${r.downloads}` : '' }}</span>
            </button>
            <p v-if="hfResults.length" class="text-xs text-faint">Tap a result to download it.</p>
            <UiField label="HuggingFace repo" hint="Or paste a repo id directly">
              <UiInput v-model="hfRepo" :placeholder="activeBackend === 'MLX' ? 'mlx-community/Model-Name' : 'TheBloke/Model-GGUF'" />
            </UiField>
            <UiField v-if="activeBackend === 'GGUF'" label="GGUF filename" required>
              <UiInput v-model="hfFilename" placeholder="model-q4_k_m.gguf" />
            </UiField>
            <UiButton :loading="busy" icon="lucide:download" @click="configureCustom">Download this model</UiButton>
          </div>

          <div v-if="download" class="flex flex-col gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-3">
            <p class="text-[13px]" :class="download.error ? 'text-danger' : 'text-fg'">
              {{ download.error || (download.complete ? 'Downloaded successfully.' : 'Downloading…') }}
            </p>
            <UiProgress v-if="!download.error && !download.complete" :value="download.progress || 0" />
            <p v-if="!download.error && !download.complete && download.downloaded != null" class="text-xs text-muted">
              {{ bytesMb(download.downloaded) }} MB<template v-if="download.total"> / {{ bytesMb(download.total) }} MB</template>
            </p>
          </div>
        </template>
        <p v-if="error" role="alert" class="text-[13px] text-danger">{{ error }}</p>
        <div class="flex gap-2">
          <UiButton variant="ghost" @click="step = 'pick'; error = ''">Back</UiButton>
          <UiButton variant="ghost" @click="open = false">Close</UiButton>
        </div>
      </template>
    </div>
  </UiSheet>
</template>
