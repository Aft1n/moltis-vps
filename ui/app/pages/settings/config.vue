<script setup lang="ts">
import { useSettings, parseTomlSections, tomlValue, patchToml } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const {
  configToml, configPath, configLoading, configError, refreshConfig, saveConfig,
  validateConfig, loadConfigTemplate, restartServer, deleteAllSessions,
} = useSettings()

onMounted(() => { if (!configToml.value) refreshConfig() })

const quick = reactive({
  bind: '', port: '', terminal: true, tls: true, authDisabled: false,
  approvalMode: 'on-miss', securityLevel: 'allowlist', backend: 'auto',
})

watch(configToml, (toml) => {
  if (!toml) return
  const t = parseTomlSections(toml)
  const server = t.server ?? {}
  const tls = t.tls ?? {}
  const auth = t.auth ?? {}
  const exec = t['tools.exec'] ?? {}
  const sandbox = t['tools.exec.sandbox'] ?? {}
  quick.bind = tomlValue(server.bind)
  quick.port = tomlValue(server.port)
  quick.terminal = tomlValue(server.terminal_enabled) !== 'false'
  quick.tls = tomlValue(tls.enabled) !== 'false'
  quick.authDisabled = tomlValue(auth.disabled) === 'true'
  quick.approvalMode = tomlValue(exec.approval_mode) || 'on-miss'
  quick.securityLevel = tomlValue(exec.security_level) || 'allowlist'
  quick.backend = tomlValue(sandbox.backend) || 'auto'
}, { immediate: true })

const savingQuick = ref(false)
async function saveQuick() {
  let toml = configToml.value
  toml = patchToml(toml, 'server', {
    bind: quick.bind,
    ...(quick.port ? { port: Number(quick.port) } : {}),
    terminal_enabled: quick.terminal,
  })
  toml = patchToml(toml, 'tls', { enabled: quick.tls })
  toml = patchToml(toml, 'auth', { disabled: quick.authDisabled })
  toml = patchToml(toml, 'tools.exec', { approval_mode: quick.approvalMode, security_level: quick.securityLevel })
  toml = patchToml(toml, 'tools.exec.sandbox', { backend: quick.backend })
  savingQuick.value = true
  try {
    await saveConfig(toml)
    toast.success('Configuration saved', 'Restart Moltis for changes to take effect.')
  } catch (e) { toast.error("Couldn't save configuration", errMsg(e)) } finally { savingQuick.value = false }
}

// Raw TOML
const showRaw = ref(false)
const raw = ref('')
watch(configToml, (v) => { raw.value = v }, { immediate: true })
const saving = ref(false)
const testing = ref(false)
const warnings = ref<string[]>([])

async function reloadRaw() {
  await refreshConfig()
  raw.value = configToml.value
}
async function testConfig() {
  testing.value = true
  warnings.value = []
  try {
    const result = await validateConfig(raw.value)
    if (result.valid) {
      warnings.value = result.warnings ?? []
      toast.success('Configuration is valid', warnings.value.length ? `${warnings.value.length} warning(s).` : undefined)
    } else {
      toast.error('Invalid configuration', result.error || undefined)
    }
  } catch (e) { toast.error("Couldn't validate", errMsg(e)) } finally { testing.value = false }
}
async function saveRaw() {
  saving.value = true
  try {
    await saveConfig(raw.value)
    toast.success('Configuration saved', 'Restart required for changes to take effect.')
  } catch (e) { toast.error("Couldn't save configuration", errMsg(e)) } finally { saving.value = false }
}
async function resetTemplate() {
  if (!await confirm({ title: 'Reset to the default template?', text: 'This replaces the editor with a fully documented template. Copy your current values first.', confirmLabel: 'Load template', danger: true })) return
  try {
    const result = await loadConfigTemplate()
    if (result.error) throw new Error(result.error)
    raw.value = result.toml || ''
    toast.success('Template loaded', 'Review, then save when ready.')
  } catch (e) { toast.error("Couldn't load template", errMsg(e)) }
}

// Restart + danger
const restarting = ref(false)
async function restart() {
  if (!await confirm({ title: 'Restart Moltis?', text: 'The connection drops for a few seconds while the server restarts.', confirmLabel: 'Restart' })) return
  restarting.value = true
  try {
    await restartServer()
    toast.info('Restarting Moltis…', 'This page reloads when the server is back.')
    for (let attempt = 0; attempt < 40; attempt++) {
      await new Promise((r) => setTimeout(r, 1000))
      try {
        const response = await fetch('/api/gon', { cache: 'no-store' })
        if (response.ok) { location.reload(); return }
      } catch { /* still restarting */ }
    }
    toast.error('Server did not come back', 'Check that Moltis is running.')
  } catch (e) { toast.error("Couldn't restart", errMsg(e)) } finally { restarting.value = false }
}

const deletingSessions = ref(false)
async function clearSessions() {
  if (!await confirm({ title: 'Delete all chat sessions?', text: 'Every session except “main” is permanently removed.', confirmLabel: 'Delete all', danger: true })) return
  deletingSessions.value = true
  try { await deleteAllSessions(); toast.success('All sessions deleted') } catch (e) { toast.error("Couldn't delete sessions", errMsg(e)) } finally { deletingSessions.value = false }
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <div v-if="configLoading && !configToml" class="flex flex-col gap-3"><UiSkeleton class="h-64" /></div>
    <UiEmpty v-else-if="configError" icon="lucide:cloud-off" title="Couldn't load configuration" :text="configError">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshConfig()">Try again</UiButton></template>
    </UiEmpty>

    <template v-else-if="configToml">
      <div v-if="configPath" class="text-[12px] text-faint"><span class="opacity-70">File:</span> <code class="font-mono">{{ configPath }}</code></div>

      <UiSection title="Quick settings" description="The options most people change. Saving writes them into the config file; restart to apply.">
        <UiCard>
          <div class="grid max-w-2xl gap-4 sm:grid-cols-2">
            <UiField label="Bind address" hint="127.0.0.1 keeps the gateway local."><UiInput v-model="quick.bind" placeholder="127.0.0.1" /></UiField>
            <UiField label="Port" hint="0 picks a random free port at startup."><UiInput v-model="quick.port" type="number" placeholder="13131" /></UiField>
            <UiField label="Approval mode">
              <UiSelect v-model="quick.approvalMode" :options="[{ value: 'always', label: 'Always ask' }, { value: 'on-miss', label: 'Ask on miss' }, { value: 'never', label: 'Never ask' }]" />
            </UiField>
            <UiField label="Security level">
              <UiSelect v-model="quick.securityLevel" :options="[{ value: 'allowlist', label: 'Allowlist' }, { value: 'sandbox', label: 'Sandbox' }, { value: 'full', label: 'Full' }]" />
            </UiField>
            <UiField label="Sandbox backend">
              <UiSelect v-model="quick.backend" :options="[{ value: 'auto', label: 'Auto' }, { value: 'docker', label: 'Docker' }, { value: 'podman', label: 'Podman' }, { value: 'apple-container', label: 'Apple Container' }, { value: 'restricted-host', label: 'Restricted host' }, { value: 'wasm', label: 'WASM' }]" />
            </UiField>
          </div>
          <div class="mt-4 flex flex-col gap-3">
            <UiSwitch v-model="quick.terminal" label="Host terminal" description="Exposes an unsandboxed shell in the web UI." />
            <UiSwitch v-model="quick.tls" label="TLS" description="Serve HTTPS with an auto-generated local certificate." />
            <UiSwitch v-model="quick.authDisabled" label="Disable authentication" description="Dangerous: anyone with network access can control Moltis." />
          </div>
          <div class="mt-4"><UiButton variant="solid" icon="lucide:check" :loading="savingQuick" @click="saveQuick">Save quick settings</UiButton></div>
        </UiCard>
      </UiSection>

      <UiSection title="Raw configuration" description="The full moltis.toml — every server, tool, provider, auth and voice option.">
        <template #actions>
          <UiButton size="sm" icon-right="lucide:chevron-down" @click="showRaw = !showRaw">{{ showRaw ? 'Hide details' : 'Show details' }}</UiButton>
        </template>
        <UiCard v-if="showRaw">
          <textarea
            v-model="raw"
            rows="20"
            spellcheck="false"
            aria-label="Configuration TOML"
            class="scroll-y w-full resize-y rounded-2xl border border-line bg-surface-2/70 p-3.5 font-mono text-[12px] leading-relaxed whitespace-pre text-fg focus:border-accent focus:shadow-[0_0_0_4px_var(--c-accent-soft)] focus:outline-none"
          />
          <ul v-if="warnings.length" class="mt-3 rounded-2xl border border-warning/40 bg-warning-soft/20 p-3 text-[13px] text-muted">
            <li v-for="(w, i) in warnings" :key="i">• {{ w }}</li>
          </ul>
          <div class="mt-4 flex flex-wrap gap-2">
            <UiButton icon="lucide:flask-conical" :loading="testing" @click="testConfig">Test</UiButton>
            <UiButton icon="lucide:rotate-ccw" @click="reloadRaw">Reload</UiButton>
            <UiButton icon="lucide:file-clock" @click="resetTemplate">Load template</UiButton>
            <UiButton variant="danger" icon="lucide:power" :loading="restarting" @click="restart">Restart</UiButton>
            <div class="flex-1" />
            <UiButton variant="solid" icon="lucide:check" :loading="saving" @click="saveRaw">Save</UiButton>
          </div>
          <p class="mt-3 text-[13px] text-faint">Changes require a restart. <a href="https://docs.moltis.org/configuration.html" target="_blank" rel="noopener" class="text-accent underline">Configuration documentation ↗</a></p>
        </UiCard>
        <UiCard v-else>
          <p class="text-[13px] leading-relaxed text-muted">The raw file is hidden by default to keep this page approachable. Show details to edit TOML, test it, reload from disk, load the documented template, or restart the server.</p>
        </UiCard>
      </UiSection>

      <UiSection title="Danger zone" description="Destructive maintenance actions.">
        <UiCard class="border-danger/40">
          <p class="text-[13px] leading-relaxed text-muted">Permanently delete every chat session except the main one. This cannot be undone.</p>
          <div class="mt-3"><UiButton variant="danger" icon="lucide:trash-2" :loading="deletingSessions" @click="clearSessions">Delete all sessions</UiButton></div>
        </UiCard>
      </UiSection>
    </template>
  </div>
</template>
