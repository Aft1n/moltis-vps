<script setup lang="ts">
import BrowserScreenshot from '~/components/settings/browser/BrowserScreenshot.vue'
import { parseTomlSections, patchToml, tomlValue, useSettings } from '~/api/settings'
import { errMsg } from '~/api/shared'

useHead({ title: 'Browser' })

const toast = useToast()
const { confirm } = useConfirm()
const { configToml, configLoading, configError, refreshConfig, saveConfig, toolsContext, refreshTools } = useSettings()

onMounted(() => {
  if (!configToml.value) refreshConfig()
  if (!toolsContext.value) refreshTools()
})

const bool = (raw?: string, fallback = true) => (!raw ? fallback : tomlValue(raw) === 'true')
const num = (raw: string | undefined, fallback: number) => {
  const n = Number(tomlValue(raw))
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

const raw = computed(() => parseTomlSections(configToml.value || '')['tools.browser'] ?? {})
const browser = computed(() => ({
  enabled: bool(raw.value.enabled),
  headless: bool(raw.value.headless),
  chromePath: tomlValue(raw.value.chrome_path),
  maxInstances: num(raw.value.max_instances, 0),
  idleSecs: num(raw.value.idle_timeout_secs, 300),
  sandboxImage: tomlValue(raw.value.sandbox_image) || 'docker.io/browserless/chrome',
}))

const toolExposed = computed(() => {
  const tools = toolsContext.value?.tools
  if (!Array.isArray(tools)) return null
  return tools.some((t) => (typeof t === 'string' ? t : t?.name) === 'browser')
})

const form = reactive({ enabled: true, maxInstances: 0, idleSecs: 300 })
watch(browser, (value) => { Object.assign(form, { enabled: value.enabled, maxInstances: value.maxInstances, idleSecs: value.idleSecs }) }, { immediate: true })
const dirty = computed(() => form.enabled !== browser.value.enabled || form.maxInstances !== browser.value.maxInstances || form.idleSecs !== browser.value.idleSecs)
const saving = ref(false)

const MAX_OPTIONS = [
  { value: 0, label: 'Unlimited', hint: 'memory-based' },
  { value: 1, label: '1 session' },
  { value: 2, label: '2 sessions' },
]

const IDLE_OPTIONS = [
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
  { value: 900, label: '15 minutes' },
]

async function onToggle(next: boolean) {
  if (next) return
  const ok = await confirm({
    title: 'Disable the browser tool?',
    text: 'Agents lose web browsing, screenshots and form filling until the browser tool is enabled again and Moltis restarts.',
    confirmLabel: 'Disable',
    danger: true,
  })
  if (!ok) form.enabled = true
}

async function saveLimits() {
  if (!configToml.value) { toast.error('Config unavailable', 'Reload the page and try again.'); return }
  saving.value = true
  try {
    const toml = patchToml(configToml.value, 'tools.browser', {
      enabled: form.enabled,
      max_instances: form.maxInstances,
      idle_timeout_secs: form.idleSecs,
    })
    await saveConfig(toml)
    toast.success('Browser settings saved', 'Restart Moltis so the new limits take effect.')
  } catch (e) {
    toast.error("Couldn't save browser settings", errMsg(e))
  } finally {
    saving.value = false
  }
}

const engine = computed(() => browser.value.chromePath || 'Auto-detect (first installed browser)')
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <div v-if="configLoading && !configToml" class="flex flex-col gap-3"><UiSkeleton class="h-32" /><UiSkeleton class="h-40" /></div>
    <UiEmpty v-else-if="configError && !configToml" icon="lucide:cloud-off" title="Couldn't load the config" :text="configError">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshConfig()">Try again</UiButton></template>
    </UiEmpty>

    <template v-else>
      <UiSection title="Status" description="What the browser tool is configured to use.">
        <template #actions><UiIconButton icon="lucide:refresh-cw" label="Refresh" size="sm" @click="refreshConfig(); refreshTools()" /></template>
        <div class="grid gap-3 sm:grid-cols-2">
          <UiCard>
            <p class="text-[11px] font-semibold tracking-wide text-faint uppercase">Tool</p>
            <p class="mt-1.5 flex items-center gap-2 text-lg font-semibold text-fg">
              {{ browser.enabled ? 'Enabled' : 'Disabled' }}
              <UiBadge :tone="browser.enabled ? 'success' : 'neutral'" dot>{{ browser.enabled ? 'on' : 'off' }}</UiBadge>
            </p>
            <p class="mt-1 text-[13px] text-muted">
              <template v-if="!browser.enabled">Requests are refused until [tools.browser] enabled = true and a restart.</template>
              <template v-else-if="toolExposed === false">Not in the active model's tool list. It may be disabled for this agent or model.</template>
              <template v-else-if="toolExposed">Offered to the active model as <code class="font-mono">browser</code>.</template>
              <template v-else>Config says enabled; tool-list status is unavailable right now.</template>
            </p>
          </UiCard>

          <UiCard>
            <p class="text-[11px] font-semibold tracking-wide text-faint uppercase">Engine</p>
            <p class="mt-1.5 truncate text-lg font-semibold text-fg" :title="engine">Chromium via CDP</p>
            <p class="mt-1 text-[13px] break-all text-muted">{{ engine }}</p>
            <p class="mt-1 text-[12px] text-faint">{{ browser.headless ? 'Headless' : 'Visible window' }} · host execution by default</p>
          </UiCard>

          <UiCard>
            <p class="text-[11px] font-semibold tracking-wide text-faint uppercase">Sandbox</p>
            <p class="mt-1.5 text-lg font-semibold text-fg">{{ browser.sandboxImage.includes('browserless') ? 'Chromium (in container)' : 'Custom image' }}</p>
            <p class="mt-1 text-[12px] break-all text-muted">{{ browser.sandboxImage }}</p>
            <p class="mt-1 text-[12px] text-faint">Sandboxed chats use this image; host chats run Chrome directly. Follows the session sandbox mode.</p>
          </UiCard>

          <UiCard>
            <p class="text-[11px] font-semibold tracking-wide text-faint uppercase">Limits</p>
            <p class="mt-1.5 text-lg font-semibold text-fg">
              {{ browser.maxInstances === 0 ? 'Memory-based' : `${browser.maxInstances} session${browser.maxInstances === 1 ? '' : 's'}` }}
            </p>
            <p class="mt-1 text-[13px] text-muted">Idle sessions close after {{ Math.round(browser.idleSecs / 60) }} min.</p>
            <p class="mt-1 text-[12px] text-faint">Session count and RAM aren't exposed by the gateway; watch them in the container runtime.</p>
          </UiCard>
        </div>
      </UiSection>

      <UiSection title="Limits" description="Hard caps and idle cleanup. Saved to [tools.browser] in the config file.">
        <UiCard>
          <div class="grid max-w-xl gap-4 sm:grid-cols-2">
            <div class="sm:col-span-2">
              <UiSwitch v-model="form.enabled" label="Browser tool" description="Agents may browse, click, type, screenshot and run page JavaScript." @update:model-value="onToggle" />
            </div>
            <UiField label="Max sessions" hint="0 keeps the memory-based pool limit.">
              <UiSelect v-model="form.maxInstances" :options="MAX_OPTIONS" />
            </UiField>
            <UiField label="Close idle session after" hint="Applies to sessions nobody touched.">
              <UiSelect v-model="form.idleSecs" :options="IDLE_OPTIONS" />
            </UiField>
          </div>
          <div class="mt-4 flex flex-wrap items-center gap-3">
            <UiButton variant="solid" icon="lucide:check" :loading="saving" :disabled="!dirty" @click="saveLimits">Save limits</UiButton>
            <span class="text-[13px] text-faint">{{ dirty ? 'Unsaved changes.' : 'Saved values shown.' }} Restart Moltis to apply.</span>
          </div>
          <p class="mt-3 text-[12px] leading-relaxed text-faint">
            Environment variables override the config file: <code class="font-mono">MOLTIS_TOOLS_BROWSER_ENABLED</code>,
            <code class="font-mono">MOLTIS_TOOLS_BROWSER_MAX_INSTANCES</code>,
            <code class="font-mono">MOLTIS_TOOLS_BROWSER_IDLE_TIMEOUT_SECS</code>,
            <code class="font-mono">MOLTIS_TOOLS_BROWSER_CHROME_PATH</code>. If a value doesn't stick after a restart, edit it in Coolify instead.
          </p>
        </UiCard>
      </UiSection>

      <UiSection title="Test" description="Confirms the browser service can launch and capture pixels.">
        <UiCard>
          <BrowserScreenshot :enabled="browser.enabled" />
        </UiCard>
      </UiSection>

      <UiSection title="Control" description="How agents drive a browser, and what it cannot do.">
        <UiCard>
          <p class="text-[13px] leading-relaxed text-muted">
            Agents use the browser tool with a tracked session id: navigations, DOM snapshots, clicks, typing,
            scrolling, screenshots and page JavaScript.
            <a href="https://docs.moltis.org/browser-automation.html" target="_blank" rel="noopener" class="text-accent underline">Interactive browser control ↗</a>
          </p>
          <p class="mt-2 text-[13px] leading-relaxed text-faint">
            Captcha solving is not built in: a challenge needs a human or an agent that already holds the session id
            to work through it. No captcha service is integrated.
          </p>
        </UiCard>
      </UiSection>
    </template>
  </div>
</template>
