<script setup lang="ts">
import { useSettings } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const {
  toolsContext, toolsLoading, toolsError, refreshTools,
  execPolicy, refreshExecPolicy, saveExecPolicy,
  envVars, envLoading, envError, refreshEnv, saveEnv, deleteEnv,
  gon,
} = useSettings()

onMounted(() => { refreshTools(); refreshExecPolicy(); refreshEnv() })

const execution = computed(() => (toolsContext.value?.execution ?? {}) as { mode?: string; promptSymbol?: string })
const sandbox = computed(() => (toolsContext.value?.sandbox ?? {}) as { enabled?: boolean; backend?: string })
const tools = computed(() => (Array.isArray(toolsContext.value?.tools) ? toolsContext.value.tools : []) as { name?: string; description?: string }[])

const policy = reactive({ approvalMode: 'on-miss', securityLevel: 'allowlist', sandboxMode: 'all', backend: 'auto' })
watch(execPolicy, (value) => { if (value) Object.assign(policy, value) }, { immediate: true })
const savingPolicy = ref(false)

async function savePolicy() {
  savingPolicy.value = true
  try {
    await saveExecPolicy({ ...policy })
    toast.success('Sandbox policy saved', 'Restart Moltis for the new policy to take effect.')
  } catch (e) { toast.error("Couldn't save policy", errMsg(e)) } finally { savingPolicy.value = false }
}

// Environment variables
const envOpen = ref(false)
const envForm = reactive({ id: '', key: '', value: '' })
const envSaving = ref(false)

function addEnv() { Object.assign(envForm, { id: '', key: '', value: '' }); envOpen.value = true }
function editEnv(v: { key: string; id: string }) { Object.assign(envForm, { id: v.id, key: v.key, value: '' }); envOpen.value = true }
async function saveEnvForm() {
  const key = envForm.key.trim()
  if (!/^[A-Za-z0-9_]+$/.test(key)) { toast.error('Invalid variable name', 'Use letters, digits and underscores only.'); return }
  envSaving.value = true
  try {
    await saveEnv(key, envForm.value)
    envOpen.value = false
    toast.success('Variable saved')
  } catch (e) { toast.error("Couldn't save variable", errMsg(e)) } finally { envSaving.value = false }
}
async function removeEnv(id: string, key: string) {
  if (!await confirm({ title: `Delete ${key}?`, text: 'Sandbox commands will no longer receive this variable.', confirmLabel: 'Delete', danger: true })) return
  try { await deleteEnv(id); toast.success('Variable deleted') } catch (e) { toast.error("Couldn't delete variable", errMsg(e)) }
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <UiSection title="Execution" description="Where and how the agent runs commands.">
      <template #actions><UiIconButton icon="lucide:refresh-cw" label="Refresh" size="sm" @click="refreshTools()" /></template>
      <div v-if="toolsLoading && !toolsContext" class="flex flex-col gap-3"><UiSkeleton class="h-24" /><UiSkeleton class="h-24" /></div>
      <UiEmpty v-else-if="toolsError" icon="lucide:cloud-off" title="Couldn't load tool context" :text="toolsError">
        <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshTools()">Try again</UiButton></template>
      </UiEmpty>
      <div v-else-if="toolsContext" class="grid gap-3 sm:grid-cols-3">
        <UiCard>
          <p class="text-[11px] font-semibold tracking-wide text-faint uppercase">Tool calling</p>
          <p class="mt-1.5 text-lg font-semibold text-fg">{{ toolsContext.supportsTools === false ? 'Disabled' : `${tools.length} tools` }}</p>
          <p class="mt-1 text-[13px] text-muted">{{ toolsContext.supportsTools === false ? 'The current model is chat-only.' : 'Available to the active model.' }}</p>
        </UiCard>
        <UiCard>
          <p class="text-[11px] font-semibold tracking-wide text-faint uppercase">Route</p>
          <p class="mt-1.5 text-lg font-semibold text-fg">{{ execution.mode === 'sandbox' ? 'Sandboxed' : 'Host' }}</p>
          <p class="mt-1 text-[13px] text-muted">{{ execution.promptSymbol || 'Direct command execution' }}</p>
        </UiCard>
        <UiCard>
          <p class="text-[11px] font-semibold tracking-wide text-faint uppercase">Sandbox</p>
          <p class="mt-1.5 text-lg font-semibold text-fg">{{ sandbox.enabled ? (sandbox.backend || 'configured') : 'Off' }}</p>
          <p class="mt-1 text-[13px] text-muted">{{ gon?.sandbox ? `Detected ${String(gon.sandbox.backend || 'backend')}` : 'No container backend detected' }}</p>
        </UiCard>
      </div>
    </UiSection>

    <UiSection title="Exec policy" description="How commands are approved and which isolation level applies. Saved to the config file; restart to apply.">
      <UiCard>
        <div class="grid max-w-xl gap-4 sm:grid-cols-2">
          <UiField label="Approval mode" hint="When the operator must approve a command.">
            <UiSelect v-model="policy.approvalMode" :options="[
              { value: 'always', label: 'Always ask', hint: 'safest' },
              { value: 'on-miss', label: 'Ask on miss', hint: 'default' },
              { value: 'never', label: 'Never ask', hint: 'dangerous' },
            ]" />
          </UiField>
          <UiField label="Security level" hint="Allowlist or full sandbox enforcement.">
            <UiSelect v-model="policy.securityLevel" :options="[
              { value: 'allowlist', label: 'Allowlist' },
              { value: 'sandbox', label: 'Sandbox' },
              { value: 'full', label: 'Full' },
            ]" />
          </UiField>
          <UiField label="Sandbox mode" hint="When containers are used for execution.">
            <UiSelect v-model="policy.sandboxMode" :options="[
              { value: 'all', label: 'Always' },
              { value: 'auto', label: 'Automatic' },
              { value: 'off', label: 'Off' },
            ]" />
          </UiField>
          <UiField label="Sandbox backend" hint="Container runtime, or restricted-host.">
            <UiSelect v-model="policy.backend" :options="[
              { value: 'auto', label: 'Auto-detect' },
              { value: 'docker', label: 'Docker' },
              { value: 'podman', label: 'Podman' },
              { value: 'apple-container', label: 'Apple Container' },
              { value: 'restricted-host', label: 'Restricted host' },
              { value: 'wasm', label: 'WASM' },
            ]" />
          </UiField>
        </div>
        <div class="mt-4 flex flex-wrap items-center gap-3">
          <UiButton variant="solid" icon="lucide:check" :loading="savingPolicy" @click="savePolicy">Save policy</UiButton>
          <span class="text-[13px] text-faint">Read from <code class="font-mono">[tools.exec]</code> in the config.</span>
        </div>
      </UiCard>
    </UiSection>

    <UiSection title="Environment variables" description="Injected into sandbox commands. Values are write-only and never displayed.">
      <template #actions><UiButton size="sm" icon="lucide:plus" @click="addEnv">Add variable</UiButton></template>
      <UiCard :padded="false">
        <div v-if="envLoading && !envVars.length" class="flex flex-col gap-3 p-3"><UiSkeleton class="h-14" /><UiSkeleton class="h-14" /></div>
        <UiEmpty v-else-if="envError" icon="lucide:cloud-off" title="Couldn't load variables" :text="envError">
          <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshEnv()">Try again</UiButton></template>
        </UiEmpty>
        <UiEmpty v-else-if="!envVars.length" icon="lucide:variable" title="No environment variables" text="Add keys your commands need, like API tokens or paths.">
          <template #action><UiButton icon="lucide:plus" @click="addEnv">Add one</UiButton></template>
        </UiEmpty>
        <div v-else class="divide-y divide-line">
          <UiListItem v-for="v in envVars" :key="v.id" :title="v.key" :subtitle="`••••••••${v.updated_at ? ` · ${new Date(v.updated_at).toLocaleString()}` : ''}`" icon="lucide:variable">
            <template #trailing>
              <UiBadge :tone="v.encrypted ? 'success' : 'warning'">{{ v.encrypted ? 'Encrypted' : 'Plaintext' }}</UiBadge>
              <UiButton size="sm" @click="editEnv(v)">Update</UiButton>
              <UiIconButton icon="lucide:trash-2" label="Delete" size="sm" variant="danger" @click="removeEnv(v.id, v.key)" />
            </template>
          </UiListItem>
        </div>
      </UiCard>
    </UiSection>

    <UiSheet v-model:open="envOpen" :title="envForm.id ? 'Update variable' : 'Add variable'" description="Values are write-only; the current value is never shown.">
      <form id="env-form" class="flex flex-col gap-4" @submit.prevent="saveEnvForm">
        <UiField label="Name" required hint="Letters, digits and underscores.">
          <UiInput v-model="envForm.key" :disabled="!!envForm.id" placeholder="API_TOKEN" autofocus />
        </UiField>
        <UiField label="Value" :required="!envForm.id">
          <UiInput v-model="envForm.value" type="password" :placeholder="envForm.id ? 'New value' : 'Value'" autocomplete="new-password" />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="envOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="env-form" :loading="envSaving">Save</UiButton>
      </template>
    </UiSheet>
  </div>
</template>
