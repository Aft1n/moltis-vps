<script setup lang="ts">
import BrowserScreenshot from '~/components/settings/browser/BrowserScreenshot.vue'
import { parseTomlSections, patchToml, tomlValue, useSettings } from '~/api/settings'
import { useTools } from '~/api/tools'
import { errMsg } from '~/api/shared'
import {
  LAPTOP_BROWSER_PLACEHOLDER, chromeDevtoolsMcpArgs, laptopBrowserStatus, laptopChromeCommand, tailscaleExposeCommand,
} from '~/utils/laptopBrowser'

useHead({ title: 'Browser' })

const toast = useToast()
const { confirm } = useConfirm()
const { configToml, configLoading, configError, refreshConfig, saveConfig, toolsContext, refreshTools } = useSettings()
const { servers: mcpServers, refreshMcp } = useTools()

const laptop = computed(() => laptopBrowserStatus(mcpServers.value))
const laptopHost = computed(() => laptop.value.host || `${LAPTOP_BROWSER_PLACEHOLDER}:9222`)
const laptopChrome = laptopChromeCommand()
const laptopTailscale = tailscaleExposeCommand()
const laptopMcpArgs = computed(() => JSON.stringify(chromeDevtoolsMcpArgs(laptopHost.value)))

function refreshAll() {
  void refreshConfig()
  void refreshTools()
  void refreshMcp()
}

onMounted(() => {
  if (!configToml.value) refreshConfig()
  if (!toolsContext.value) refreshTools()
  if (!mcpServers.value.length) refreshMcp()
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
  <div class="flex animate-fade-up flex-col gap-8">
    <div v-if="configLoading && !configToml" class="flex flex-col gap-3"><UiSkeleton class="h-32" /><UiSkeleton class="h-40" /></div>
    <UiEmpty v-else-if="configError && !configToml" icon="lucide:cloud-off" title="Couldn't load the config" :text="configError">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshConfig()">Try again</UiButton></template>
    </UiEmpty>

    <template v-else>
      <UiSection title="Status" description="What the browser tool is configured to use.">
        <template #actions><UiIconButton icon="lucide:refresh-cw" label="Refresh" size="sm" @click="refreshAll()" /></template>
        <div class="grid gap-3 sm:grid-cols-2">
          <UiCard>
            <p class="text-[12px] font-medium text-faint">Tool</p>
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
            <p class="text-[12px] font-medium text-faint">Engine</p>
            <p class="mt-1.5 truncate text-lg font-semibold text-fg" :title="engine">Chromium via CDP</p>
            <p class="mt-1 text-[13px] break-all text-muted">{{ engine }}</p>
            <p class="mt-1 text-[12px] text-faint">{{ browser.headless ? 'Headless' : 'Visible window' }} · host execution by default</p>
          </UiCard>

          <UiCard>
            <p class="text-[12px] font-medium text-faint">Sandbox</p>
            <p class="mt-1.5 text-lg font-semibold text-fg">{{ browser.sandboxImage.includes('browserless') ? 'Chromium (in container)' : 'Custom image' }}</p>
            <p class="mt-1 text-[12px] break-all text-muted">{{ browser.sandboxImage }}</p>
            <p class="mt-1 text-[12px] text-faint">Sandboxed chats use this image; host chats run Chrome directly. Follows the session sandbox mode.</p>
          </UiCard>

          <UiCard>
            <p class="text-[12px] font-medium text-faint">Limits</p>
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

      <UiSection title="Your laptop's browser (over Tailscale)" description="Let the agent drive Chrome on your laptop instead of the VPS browser.">
        <UiCard>
          <div class="flex flex-wrap items-center gap-2">
            <UiBadge :tone="laptop.tone" dot>{{ laptop.label }}</UiBadge>
            <span v-if="laptop.configured" class="text-[13px] text-muted">
              {{ laptop.serverName }} · {{ laptop.toolCount }} tool{{ laptop.toolCount === 1 ? '' : 's' }}
            </span>
            <span v-if="laptop.host" class="font-mono text-[12px] text-faint">{{ laptop.host }}</span>
            <UiButton v-if="laptop.configured" size="sm" variant="ghost" to="/tools" icon-right="lucide:arrow-up-right">Manage in Tools</UiButton>
          </div>
          <p class="mt-3 text-[13px] leading-relaxed text-muted">
            Moltis's built-in <code class="font-mono">browser</code> tool launches browsers on the VPS. To let the agent drive a browser running on your laptop (using your local network and signed-in sessions instead of the VPS cookie jar), expose Chrome's DevTools port on your tailnet and connect the <code class="font-mono">chrome-devtools-mcp</code> MCP server in Tools.
          </p>
          <details class="group mt-3 rounded-2xl border border-line bg-surface-2/40">
            <summary class="press flex cursor-pointer list-none items-center gap-2 px-3.5 py-3 text-[13px] font-medium text-fg">
              <Icon name="lucide:chevron-right" class="size-4 transition-transform group-open:rotate-90" aria-hidden="true" />
              Setup steps
            </summary>
            <div class="flex flex-col gap-4 border-t border-line p-3.5">
              <div class="flex flex-col gap-1.5">
                <p class="text-[13px] font-medium text-fg">1. Start Chrome on your laptop</p>
                <p class="text-[12px] text-muted">Use a separate profile so it doesn't touch your main browser:</p>
                <UiCode :code="laptopChrome" lang="shell" wrap />
                <p class="text-[12px] text-muted">Expose the port to your tailnet only (or bind Chrome to your tailnet IP):</p>
                <UiCode :code="laptopTailscale" lang="shell" wrap />
                <p class="text-[12px] leading-relaxed text-warning">Never expose port 9222 publicly — anyone who reaches it controls the whole browser, including signed-in sessions.</p>
              </div>
              <div class="flex flex-col gap-1.5">
                <p class="text-[13px] font-medium text-fg">2. Connect it in Tools → Add MCP server</p>
                <p class="text-[12px] text-muted">Transport <code class="font-mono">Local (stdio)</code>, name <code class="font-mono">laptop_chrome</code>, command <code class="font-mono">npx</code>, args:</p>
                <UiCode :code="laptopMcpArgs" lang="args" wrap />
                <p class="text-[12px] text-faint">Replace <code class="font-mono">{{ LAPTOP_BROWSER_PLACEHOLDER }}</code> with your laptop's Tailscale IP or MagicDNS name.</p>
                <div><UiButton size="sm" to="/tools" icon="lucide:plug-zap">Open Tools &amp; MCP</UiButton></div>
              </div>
            </div>
          </details>
        </UiCard>
      </UiSection>
    </template>
  </div>
</template>
