<script setup lang="ts">
import { useSettings, type SshKeyEntry } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const {
  sshKeys, sshTargets, sshLoading, sshError, refreshSsh,
  generateSshKey, importSshKey, deleteSshKey, createSshTarget, deleteSshTarget,
  setDefaultSshTarget, testSshTarget, scanHostKey, pinSshTarget, clearSshPin,
} = useSettings()

onMounted(() => refreshSsh())

const tab = ref<'keys' | 'targets'>('keys')
const busy = ref<string | null>(null)
const tests = reactive<Record<number, { reachable?: boolean; failure_hint?: string }>>({})

async function copyPublicKey(key: SshKeyEntry) {
  try { await navigator.clipboard.writeText(key.public_key || ''); toast.success('Public key copied') }
  catch (e) { toast.error("Couldn't copy public key", errMsg(e)) }
}

// Generate key
const genOpen = ref(false)
const genName = ref('')
async function generate() {
  busy.value = 'generate'
  try { await generateSshKey(genName.value.trim()); genName.value = ''; genOpen.value = false; toast.success('Deploy key generated') }
  catch (e) { toast.error("Couldn't generate key", errMsg(e)) } finally { busy.value = null }
}

// Import key
const importOpen = ref(false)
const importForm = reactive({ name: '', private_key: '', passphrase: '' })
async function importKey() {
  if (!importForm.name.trim() || !importForm.private_key.trim()) { toast.error('Name and private key are required'); return }
  busy.value = 'import'
  try {
    await importSshKey(importForm.name.trim(), importForm.private_key.trim(), importForm.passphrase.trim() || null)
    Object.assign(importForm, { name: '', private_key: '', passphrase: '' })
    importOpen.value = false
    toast.success('Private key imported')
  } catch (e) { toast.error("Couldn't import key", errMsg(e)) } finally { busy.value = null }
}

// Target
const targetOpen = ref(false)
const targetForm = reactive({
  label: '', target: '', port: '', auth_mode: 'managed', key_id: '', known_host: '', is_default: false,
})
async function scanForForm() {
  if (!targetForm.target.trim()) { toast.error('Enter a host first'); return }
  busy.value = 'scan'
  try {
    const result = await scanHostKey(targetForm.target.trim(), targetForm.port ? Number(targetForm.port) : null)
    targetForm.known_host = result.known_host || ''
    toast.success('Host key scanned')
  } catch (e) { toast.error("Couldn't scan host key", errMsg(e)) } finally { busy.value = null }
}
async function addTarget() {
  if (!targetForm.label.trim() || !targetForm.target.trim()) { toast.error('Label and host are required'); return }
  busy.value = 'target'
  try {
    await createSshTarget({
      label: targetForm.label.trim(),
      target: targetForm.target.trim(),
      port: targetForm.port ? Number(targetForm.port) : null,
      auth_mode: targetForm.auth_mode,
      key_id: targetForm.auth_mode === 'managed' && targetForm.key_id ? Number(targetForm.key_id) : null,
      known_host: targetForm.known_host.trim() || null,
      is_default: targetForm.is_default,
    })
    Object.assign(targetForm, { label: '', target: '', port: '', auth_mode: 'managed', key_id: '', known_host: '', is_default: false })
    targetOpen.value = false
    toast.success('SSH target saved')
  } catch (e) { toast.error("Couldn't save target", errMsg(e)) } finally { busy.value = null }
}
async function removeKey(id: number, name: string) {
  if (!await confirm({ title: `Delete “${name}”?`, text: 'Targets using this key will stop working.', confirmLabel: 'Delete', danger: true })) return
  busy.value = `key:${id}`
  try { await deleteSshKey(id); toast.success('Key deleted') } catch (e) { toast.error("Couldn't delete key", errMsg(e)) } finally { busy.value = null }
}
async function removeTarget(id: number, label: string) {
  if (!await confirm({ title: `Delete “${label}”?`, text: 'The named target is forgotten; the host is untouched.', confirmLabel: 'Delete', danger: true })) return
  busy.value = `target:${id}`
  try { await deleteSshTarget(id); toast.success('Target deleted') } catch (e) { toast.error("Couldn't delete target", errMsg(e)) } finally { busy.value = null }
}
async function testTarget(id: number) {
  busy.value = `test:${id}`
  try { tests[id] = await testSshTarget(id) } catch (e) { toast.error('Connection test failed', errMsg(e)) } finally { busy.value = null }
}
async function pinTarget(id: number, host: string, port?: number, existing = false) {
  busy.value = `pin:${id}`
  try {
    const scanned = await scanHostKey(host, port ?? null)
    await pinSshTarget(id, scanned.known_host || '')
    toast.success(existing ? 'Host pin refreshed' : 'Host pinned')
  } catch (e) { toast.error("Couldn't pin host key", errMsg(e)) } finally { busy.value = null }
}
async function makeDefault(id: number) {
  busy.value = `default:${id}`
  try { await setDefaultSshTarget(id); toast.success('Default target updated') } catch (e) { toast.error("Couldn't set default", errMsg(e)) } finally { busy.value = null }
}
async function clearPin(id: number) {
  busy.value = `clear:${id}`
  try { await clearSshPin(id); toast.success('Host pin cleared') } catch (e) { toast.error("Couldn't clear pin", errMsg(e)) } finally { busy.value = null }
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <UiSection title="SSH" description="Outbound deploy keys and named remote exec targets.">
      <template #actions>
        <UiButton v-if="tab === 'keys'" size="sm" icon="lucide:plus" @click="genOpen = true">Generate key</UiButton>
        <UiButton v-else size="sm" icon="lucide:plus" @click="targetOpen = true">Add target</UiButton>
      </template>
      <div class="mb-4"><UiTabs v-model="tab" :tabs="[{ value: 'keys', label: 'Deploy keys', count: sshKeys.length }, { value: 'targets', label: 'Targets', count: sshTargets.length }]" /></div>

      <div v-if="sshLoading && !sshKeys.length && !sshTargets.length" class="flex flex-col gap-3"><UiSkeleton class="h-20" /><UiSkeleton class="h-20" /></div>
      <UiEmpty v-else-if="sshError" icon="lucide:cloud-off" title="Couldn't load SSH settings" :text="sshError">
        <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshSsh()">Try again</UiButton></template>
      </UiEmpty>

      <template v-else-if="tab === 'keys'">
        <UiCard v-if="!sshKeys.length">
          <UiEmpty icon="lucide:key-round" title="No managed SSH keys" text="Generate one deploy key per remote host, copy its public key to authorized_keys, then pin the host.">
            <template #action>
              <UiButton icon="lucide:plus" @click="genOpen = true">Generate key</UiButton>
              <UiButton icon="lucide:upload" @click="importOpen = true">Import key</UiButton>
            </template>
          </UiEmpty>
        </UiCard>
        <div v-else class="flex flex-col gap-3">
          <UiCard v-for="key in sshKeys" :key="key.id">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="text-sm font-medium text-fg">{{ key.name }}</p>
                <p class="mt-1 text-[13px] text-muted">
                  {{ key.encrypted ? 'Encrypted in vault' : 'Stored plaintext' }}<span v-if="key.target_count"> · used by {{ key.target_count }} target{{ key.target_count === 1 ? '' : 's' }}</span>
                </p>
                <p class="mt-1 break-all font-mono text-[12px] text-faint">SHA256: {{ key.fingerprint }}</p>
              </div>
              <div class="flex shrink-0 flex-col gap-2">
                <UiButton size="sm" icon="lucide:copy" @click="copyPublicKey(key)">Copy public key</UiButton>
                <UiButton size="sm" variant="danger" :disabled="!!key.target_count" :loading="busy === `key:${key.id}`" @click="removeKey(key.id, key.name)">Delete</UiButton>
              </div>
            </div>
            <pre class="mt-3 break-all whitespace-pre-wrap rounded-xl border border-line bg-surface-2 p-2.5 font-mono text-[11px] leading-relaxed text-muted">{{ key.public_key }}</pre>
          </UiCard>
          <UiButton icon="lucide:upload" @click="importOpen = true">Import an existing private key</UiButton>
        </div>
      </template>

      <template v-else>
        <UiCard v-if="!sshTargets.length">
          <UiEmpty icon="lucide:server" title="No SSH targets" text="Add a named host to run commands remotely with a managed key or your system OpenSSH setup.">
            <template #action><UiButton icon="lucide:plus" @click="targetOpen = true">Add target</UiButton></template>
          </UiEmpty>
        </UiCard>
        <div v-else class="flex flex-col gap-3">
          <UiCard v-for="t in sshTargets" :key="t.id">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <p class="text-sm font-medium text-fg">{{ t.label }}</p>
                  <UiBadge v-if="t.is_default" tone="success" dot>Default</UiBadge>
                  <UiBadge tone="neutral">{{ t.auth_mode === 'managed' ? 'Managed key' : 'System SSH' }}</UiBadge>
                  <UiBadge :tone="t.known_host ? 'success' : 'warning'">{{ t.known_host ? 'Host pinned' : 'Global known_hosts' }}</UiBadge>
                </div>
                <p class="mt-1 break-all font-mono text-[13px] text-muted">{{ t.target }}<span v-if="t.port">:{{ t.port }}</span></p>
                <p class="text-[13px] text-faint">{{ t.key_name ? `Key: ${t.key_name}` : 'Uses local ssh config / agent' }}</p>
                <p v-if="tests[t.id]" :class="['mt-1 text-[13px]', tests[t.id]?.reachable ? 'text-success' : 'text-danger']">
                  {{ tests[t.id]?.reachable ? 'Reachable' : 'Unreachable' }}
                  <span v-if="tests[t.id]?.failure_hint" class="text-muted"> — {{ tests[t.id]?.failure_hint }}</span>
                </p>
              </div>
            </div>
            <div class="mt-3 flex flex-wrap gap-2">
              <UiButton size="sm" :loading="busy === `test:${t.id}`" @click="testTarget(t.id)">Test</UiButton>
              <UiButton size="sm" :loading="busy === `pin:${t.id}`" @click="pinTarget(t.id, t.target, t.port, !!t.known_host)">{{ t.known_host ? 'Refresh pin' : 'Scan & pin' }}</UiButton>
              <UiButton v-if="t.known_host" size="sm" :loading="busy === `clear:${t.id}`" @click="clearPin(t.id)">Clear pin</UiButton>
              <UiButton v-if="!t.is_default" size="sm" :loading="busy === `default:${t.id}`" @click="makeDefault(t.id)">Make default</UiButton>
              <UiButton size="sm" variant="danger" :loading="busy === `target:${t.id}`" @click="removeTarget(t.id, t.label)">Delete</UiButton>
            </div>
          </UiCard>
        </div>
      </template>
    </UiSection>

    <UiSheet v-model:open="genOpen" title="Generate deploy key" description="A new ed25519 keypair is created and stored for outbound SSH.">
      <form id="gen-key" class="flex flex-col gap-4" @submit.prevent="generate">
        <UiField label="Key name" required hint="e.g. production-box"><UiInput v-model="genName" placeholder="production-box" autofocus /></UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="genOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="gen-key" :loading="busy === 'generate'">Generate</UiButton>
      </template>
    </UiSheet>

    <UiSheet v-model:open="importOpen" title="Import private key" description="Passphrase-protected keys are decrypted once, then managed by Moltis.">
      <form id="import-key" class="flex flex-col gap-4" @submit.prevent="importKey">
        <UiField label="Key name" required><UiInput v-model="importForm.name" placeholder="existing-deploy-key" autofocus /></UiField>
        <UiField label="Private key" required><UiTextarea v-model="importForm.private_key" :rows="6" mono placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" /></UiField>
        <UiField label="Passphrase" hint="Optional"><UiInput v-model="importForm.passphrase" type="password" /></UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="importOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="import-key" :loading="busy === 'import'">Import</UiButton>
      </template>
    </UiSheet>

    <UiSheet v-model:open="targetOpen" title="Add SSH target" description="A named host for remote execution.">
      <form id="add-target" class="flex flex-col gap-4" @submit.prevent="addTarget">
        <UiField label="Label" required><UiInput v-model="targetForm.label" placeholder="prod-box" autofocus /></UiField>
        <UiField label="Host" required><UiInput v-model="targetForm.target" placeholder="deploy@example.com" /></UiField>
        <UiField label="Port"><UiInput v-model="targetForm.port" type="number" placeholder="22" /></UiField>
        <UiField label="Authentication">
          <UiSelect v-model="targetForm.auth_mode" :options="[{ value: 'managed', label: 'Managed key' }, { value: 'system', label: 'System OpenSSH' }]" />
        </UiField>
        <UiField v-if="targetForm.auth_mode === 'managed'" label="Managed key" :error="sshKeys.length ? undefined : 'Generate or import a deploy key first.'">
          <UiSelect v-model="targetForm.key_id" :options="sshKeys.map((k) => ({ value: String(k.id), label: k.name }))" placeholder="Choose a key" />
        </UiField>
        <UiField label="Known host" hint="Optional known_hosts line; enables strict host-key checking for this target.">
          <UiTextarea v-model="targetForm.known_host" :rows="3" mono placeholder="Paste a known_hosts line or scan below" />
        </UiField>
        <div><UiButton size="sm" icon="lucide:radar" :loading="busy === 'scan'" @click="scanForForm">Scan host key</UiButton></div>
        <UiSwitch v-model="targetForm.is_default" label="Default remote target" description="Use for commands that don't name a target." />
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="targetOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="add-target" :loading="busy === 'target'" :disabled="targetForm.auth_mode === 'managed' && !sshKeys.length">Add target</UiButton>
      </template>
    </UiSheet>
  </div>
</template>
