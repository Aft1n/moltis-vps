<script setup lang="ts">
import { errMsg } from '~/api/shared'
import { modelLabel, parseModelId, useModels, type ModelInfo, type ProviderGroup } from '~/api/models'
import { ENV_PINNED_LLM_PROVIDERS } from '~/utils/env-pins'
import ProviderChain from '~/components/models/ProviderChain.vue'

const toast = useToast()
const { confirm } = useConfirm()
const {
  groups, loading, error, detect, refreshAll,
  enableModel, disableModel, testModel, detectModels, cancelDetect,
  removeProvider, savePreferred, saveModel, local,
} = useModels()

const addOpen = ref(false)
const testing = ref<string | null>(null)
const expanded = ref<Record<string, boolean>>({})
const preferredGroup = ref<ProviderGroup | null>(null)
const preferredOpen = computed({ get: () => !!preferredGroup.value, set: (v) => { if (!v) preferredGroup.value = null } })
const prefSelected = ref<string[]>([])
const prefDefault = ref('')
const prefSearch = ref('')
const savingPref = ref(false)
/** Providers a failed removal proved to be supplied by container env (MOLTIS_PROVIDERS__*). */
const envLocked = reactive<Record<string, true>>({ ...ENV_PINNED_LLM_PROVIDERS })

onMounted(() => { void refreshAll() })

const detectPercent = computed(() => {
  const p = detect.progress
  return p && p.total > 0 ? Math.round((p.checked / p.total) * 100) : 0
})
const totalModels = computed(() => groups.value.reduce((n, g) => n + g.models.length, 0))

function shownModels(g: ProviderGroup): ModelInfo[] {
  return expanded.value[g.provider] || g.models.length <= 3 ? g.models : g.models.slice(0, 3)
}

async function runDetect() {
  try { await detectModels() } catch (e) { toast.error("Couldn't detect models", errMsg(e)) }
}
async function testOne(m: ModelInfo) {
  testing.value = m.id
  try {
    const res = await testModel(m.id)
    if (res.ok) toast.success('That model answered', modelLabel(m))
    else toast.error('That model did not answer', res.error)
  } catch (e) {
    toast.error("Couldn't test the model", errMsg(e))
  } finally {
    testing.value = null
  }
}
async function testProvider(g: ProviderGroup) {
  if (!g.models.length) { toast.info('No models to test yet', 'Add models first.'); return }
  await testOne(g.models[0]!)
}
async function toggleModel(m: ModelInfo) {
  try {
    if (m.disabled) { await enableModel(m.id); toast.success('Model enabled') }
    else { await disableModel(m.id); toast.success('Model disabled') }
  } catch (e) {
    toast.error("Couldn't change the model", errMsg(e))
  }
}
async function removeModel(m: ModelInfo) {
  if (!await confirm({ title: `Remove ${modelLabel(m)}?`, text: 'The downloaded model will be deleted from this machine.', confirmLabel: 'Remove', danger: true })) return
  try { await local.remove(m.id); toast.success('Removed') }
  catch (e) { toast.error("Couldn't remove it", errMsg(e)) }
}
async function deleteProvider(g: ProviderGroup) {
  if (envLocked[g.provider]) {
    toast.info('Managed by server env', `Remove MOLTIS_PROVIDERS__${g.provider.toUpperCase()}__* in Coolify to retire it.`)
    return
  }
  if (!await confirm({ title: `Remove ${g.displayName}?`, text: 'Its key or connection will be deleted. Models already downloaded stay on disk.', confirmLabel: 'Remove', danger: true })) return
  try {
    await removeProvider(g.provider)
    // Removing the stored key did not retire the provider: an env override re-registers it on the next load.
    if (groups.value.some((x) => x.provider === g.provider)) {
      envLocked[g.provider] = true
      toast.info('Managed by server env', `${g.displayName} came back after removal. Its key, URL and models are supplied by MOLTIS_PROVIDERS__${g.provider.toUpperCase()}__* — edit those in Coolify instead.`)
    } else toast.success('Provider removed')
  } catch (e) { toast.error("Couldn't remove the provider", errMsg(e)) }
}

function openPreferred(g: ProviderGroup) {
  preferredGroup.value = g
  prefSelected.value = g.models.filter((m) => m.preferred).map((m) => m.id)
  prefDefault.value = g.models.find((m) => m.id === g.selectedModel || parseModelId(m.id).name === g.selectedModel)?.id || ''
  prefSearch.value = ''
}
function togglePref(id: string) {
  prefSelected.value = prefSelected.value.includes(id)
    ? prefSelected.value.filter((x) => x !== id)
    : [...prefSelected.value, id]
}
const prefModels = computed(() => {
  const g = preferredGroup.value
  if (!g) return []
  const q = prefSearch.value.trim().toLowerCase()
  return q ? g.models.filter((m) => modelLabel(m).toLowerCase().includes(q) || m.id.toLowerCase().includes(q)) : g.models
})
async function savePreferences() {
  const g = preferredGroup.value
  if (!g) return
  savingPref.value = true
  try {
    await savePreferred(g.provider, prefSelected.value)
    if (prefDefault.value) await saveModel(g.provider, parseModelId(prefDefault.value).name)
    toast.success('Preferences saved')
    preferredGroup.value = null
  } catch (e) {
    toast.error("Couldn't save preferences", errMsg(e))
  } finally {
    savingPref.value = false
  }
}

</script>

<template>
  <UiPage title="Models" subtitle="The brains behind your assistant: provider keys and the models you can pick." icon="lucide:cpu">
    <template #actions>
      <UiButton icon="lucide:radar" :loading="detect.running" @click="runDetect">Detect models</UiButton>
      <UiButton variant="solid" icon="lucide:plus" @click="addOpen = true">Add provider</UiButton>
    </template>

    <!-- Detection progress -->
    <UiCard v-if="detect.running" class="animate-fade-up flex flex-col gap-2">
      <div class="flex items-center gap-3">
        <UiProgress :value="detectPercent" class="flex-1" />
        <UiButton size="sm" variant="danger" icon="lucide:square" @click="cancelDetect">Stop</UiButton>
      </div>
      <p class="text-[13px] text-muted">
        Checking {{ detect.progress?.checked || 0 }} of {{ detect.progress?.total || 0 }} models…
        <span v-if="detect.progress">· {{ detect.progress.supported }} supported</span>
      </p>
    </UiCard>
    <UiCard v-else-if="detect.error" class="animate-fade-up border-danger/40">
      <p class="text-[13px] text-danger">{{ detect.error }}</p>
    </UiCard>
    <p v-else-if="detect.summary" class="animate-fade-up px-1 text-[13px] text-muted">
      {{ detect.summary?.supported || 0 }} of {{ detect.summary?.total || 0 }} models responded ·
      {{ detect.summary?.unsupported || 0 }} unsupported · {{ detect.summary?.errors || 0 }} errors
    </p>

    <div v-if="loading && !groups.length" class="flex flex-col gap-3">
      <UiSkeleton v-for="i in 3" :key="i" class="h-40" />
    </div>
    <UiEmpty v-else-if="error && !groups.length" icon="lucide:cloud-off" title="Couldn't load models" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshAll()">Try again</UiButton></template>
    </UiEmpty>
    <UiEmpty
      v-else-if="!groups.length"
      icon="lucide:cpu"
      title="No models yet"
      text="Connect a provider with an API key, sign in with OAuth, or run a model on this machine."
    >
      <template #action><UiButton variant="solid" icon="lucide:plus" @click="addOpen = true">Add provider</UiButton></template>
    </UiEmpty>

    <UiSection v-else title="Providers" :description="`${groups.length} provider${groups.length === 1 ? '' : 's'} · ${totalModels} models`">
      <template #actions><UiIconButton icon="lucide:refresh-cw" label="Refresh" size="sm" @click="refreshAll()" /></template>

      <UiCard v-for="g in groups" :key="g.provider" class="animate-fade-up flex flex-col gap-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="truncate text-base font-semibold text-fg">{{ g.displayName }}</h3>
              <UiBadge tone="neutral">{{ g.authType === 'oauth' ? 'OAuth' : g.authType === 'local' ? 'Local' : 'API key' }}</UiBadge>
              <UiBadge v-if="g.models.some((m) => m.preferred)" tone="accent" icon="lucide:star">pinned</UiBadge>
              <UiBadge v-if="envLocked[g.provider]" tone="warning" icon="lucide:lock">Managed by server env</UiBadge>
            </div>
            <p class="mt-0.5 text-[13px] text-muted">{{ g.models.filter((m) => !m.disabled).length }} model{{ g.models.filter((m) => !m.disabled).length === 1 ? '' : 's' }} ready</p>
            <p v-if="envLocked[g.provider]" class="mt-1 text-[12px] leading-snug text-faint">
              Key, base URL and models come from <code class="font-mono">MOLTIS_PROVIDERS__{{ g.provider.toUpperCase() }}__*</code>; it cannot be removed here.
            </p>
          </div>
          <div class="flex shrink-0 flex-wrap items-center gap-1.5">
            <UiButton v-if="g.models.length" size="sm" icon="lucide:flask-conical" :loading="testing === g.models[0]?.id" @click="testProvider(g)">Test</UiButton>
            <UiButton v-if="g.models.length" size="sm" icon="lucide:star" @click="openPreferred(g)">Preferred</UiButton>
            <UiButton size="sm" variant="danger" icon="lucide:trash-2" :disabled="envLocked[g.provider]" @click="deleteProvider(g)">Remove</UiButton>
          </div>
        </div>

        <div v-if="!g.models.length" class="rounded-xl border border-dashed border-line px-3 py-3 text-[13px] text-muted">
          No active models yet. Detect models, or add one from the provider's own catalog.
        </div>
        <div v-else class="flex flex-col divide-y divide-line">
          <div v-for="m in shownModels(g)" :key="m.id" class="flex items-start justify-between gap-3 py-2.5">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="min-w-0 truncate text-[14px] font-medium text-fg">{{ modelLabel(m) }}</span>
                <UiBadge v-if="m.preferred" tone="accent" icon="lucide:star">preferred</UiBadge>
                <UiBadge v-if="m.supportsVision" tone="info" icon="lucide:eye">Vision</UiBadge>
                <UiBadge v-if="m.supportsTools" tone="success" icon="lucide:wrench">Tools</UiBadge>
                <UiBadge v-else tone="warning" icon="lucide:message-circle">Chat only</UiBadge>
                <UiBadge v-if="m.supportsReasoning" tone="accent" icon="lucide:brain">Reasoning</UiBadge>
                <UiBadge v-if="m.unsupported" tone="warning" icon="lucide:triangle-alert">Unsupported</UiBadge>
                <UiBadge v-if="m.disabled" tone="neutral">Disabled</UiBadge>
              </div>
              <p class="mt-0.5 truncate font-mono text-xs text-faint">{{ m.id }}</p>
              <p v-if="m.unsupported && m.unsupportedReason" class="mt-0.5 text-[13px] text-danger">{{ m.unsupportedReason }}</p>
            </div>
            <UiMenu :items="[
              { label: 'Test', icon: 'lucide:flask-conical', onSelect: () => testOne(m) },
              { label: m.disabled ? 'Enable' : 'Disable', icon: m.disabled ? 'lucide:play' : 'lucide:pause', onSelect: () => toggleModel(m) },
              ...((g.authType === 'local' || g.provider === 'local-llm') ? [{ label: 'Remove download', icon: 'lucide:trash-2', danger: true, onSelect: () => removeModel(m) }] : []),
            ]" />
          </div>
          <button
            v-if="g.models.length > 3"
            type="button"
            class="press py-2 text-left text-[13px] font-medium text-accent hover:underline"
            @click="expanded[g.provider] = !expanded[g.provider]"
          >
            {{ expanded[g.provider] ? 'Show fewer' : `Show ${Math.max(0, g.models.length - 3)} more` }}
          </button>
        </div>
      </UiCard>
    </UiSection>

    <ProviderChain />

    <ModelsAddProvider v-model:open="addOpen" />

    <!-- Preferred / default model sheet -->
    <UiSheet
      v-model:open="preferredOpen"
      :title="preferredGroup ? `${preferredGroup.displayName} models` : 'Models'"
      description="Pinned models appear first in the chat model picker."
    >
      <div v-if="preferredGroup" class="flex flex-col gap-4">
        <UiField label="Default model" hint="Used by this provider unless a chat picks another">
          <UiSelect v-model="prefDefault" :options="[{ value: '', label: 'No default' }, ...preferredGroup.models.map((m) => ({ value: m.id, label: modelLabel(m) }))]" />
        </UiField>
        <UiInput v-if="preferredGroup.models.length > 5" v-model="prefSearch" placeholder="Search models…" icon="lucide:search" clearable />
        <div class="scroll-y flex max-h-80 flex-col gap-1.5">
          <UiCheckbox
            v-for="m in prefModels"
            :key="m.id"
            :model-value="prefSelected.includes(m.id)"
            :label="modelLabel(m)"
            :description="m.id"
            @update:model-value="togglePref(m.id)"
          />
          <p v-if="!prefModels.length" class="py-3 text-center text-[13px] text-muted">No models to pin yet.</p>
        </div>
        <p class="text-[13px] text-muted">{{ prefSelected.length }} pinned</p>
      </div>
      <template #footer>
        <UiButton variant="ghost" @click="preferredGroup = null">Cancel</UiButton>
        <UiButton variant="solid" icon="lucide:check" :loading="savingPref" @click="savePreferences">Save</UiButton>
      </template>
    </UiSheet>
  </UiPage>
</template>
