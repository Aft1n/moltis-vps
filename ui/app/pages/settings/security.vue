<script setup lang="ts">
import { useSettings } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const {
  auth, passkeys, apiKeys, authSessions, authSessionsSupported, authLoading, authError,
  refreshAuth, changePassword, resetAuth, revokeAuthSession,
  addPasskey, renamePasskey, deletePasskey, createApiKey, deleteApiKey,
} = useSettings()

onMounted(() => refreshAuth())

const hasPassword = computed(() => auth.value?.has_password !== false)
const setupComplete = computed(() => auth.value?.setup_complete === true)
const passkeyHosts = computed(() => auth.value?.passkey_host_update_hosts ?? [])
const currentOrigin = typeof window === 'undefined' ? '' : window.location.origin
const originHasPasskey = computed(() => {
  if (!currentOrigin || !auth.value?.passkey_origins) return true
  return auth.value.passkey_origins.some((o) => o.replace(/\/+$/, '').toLowerCase() === currentOrigin.toLowerCase())
})

// Password
const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const changing = ref(false)
const passwordError = ref<string | null>(null)
const recoveryKey = ref<string | null>(null)
const showRecovery = ref(false)

async function changePasswordForm() {
  passwordError.value = null
  if (newPassword.value.length < 12) { passwordError.value = 'New password must be at least 12 characters.'; return }
  if (newPassword.value !== confirmPassword.value) { passwordError.value = 'Passwords do not match.'; return }
  changing.value = true
  try {
    const result = await changePassword({
      new_password: newPassword.value,
      ...(hasPassword.value ? { current_password: currentPassword.value } : {}),
    })
    currentPassword.value = ''
    newPassword.value = ''
    confirmPassword.value = ''
    if (result?.recovery_key) {
      recoveryKey.value = result.recovery_key
      showRecovery.value = true
    }
    toast.success(hasPassword.value ? 'Password changed' : 'Password set')
  } catch (e) {
    passwordError.value = errMsg(e)
  } finally {
    changing.value = false
  }
}

// Passkeys
const passkeyOpen = ref(false)
const passkeyName = ref('')
const passkeyBusy = ref(false)
const renaming = ref<{ id: string } | null>(null)
const renameName = ref('')

async function addPasskeyForm() {
  passkeyBusy.value = true
  try {
    await addPasskey(passkeyName.value)
    passkeyName.value = ''
    passkeyOpen.value = false
    toast.success('Passkey added')
  } catch (e) {
    toast.error("Couldn't add passkey", errMsg(e))
  } finally {
    passkeyBusy.value = false
  }
}
async function saveRename() {
  if (!renaming.value || !renameName.value.trim()) return
  try {
    await renamePasskey(renaming.value.id, renameName.value.trim())
    renaming.value = null
    toast.success('Passkey renamed')
  } catch (e) { toast.error("Couldn't rename passkey", errMsg(e)) }
}
async function removePasskey(id: string, name: string) {
  if (!await confirm({ title: `Remove “${name}”?`, text: 'You will no longer be able to sign in with this passkey.', confirmLabel: 'Remove', danger: true })) return
  try { await deletePasskey(id) } catch (e) { toast.error("Couldn't remove passkey", errMsg(e)) }
}

// API keys
const keyOpen = ref(false)
const keyLabel = ref('')
const keyFullAccess = ref(true)
const keyScopes = reactive<Record<string, boolean>>({ 'operator.read': false, 'operator.write': false, 'operator.approvals': false, 'operator.pairing': false })
const keyCreating = ref(false)
const newKey = ref<string | null>(null)

async function createKeyForm() {
  const scopes = keyFullAccess.value ? null : Object.entries(keyScopes).filter(([, on]) => on).map(([scope]) => scope)
  if (!keyFullAccess.value && !scopes?.length) { toast.error('Pick at least one permission'); return }
  keyCreating.value = true
  try {
    newKey.value = await createApiKey(keyLabel.value.trim(), scopes)
    keyLabel.value = ''
    keyFullAccess.value = true
    Object.keys(keyScopes).forEach((k) => { keyScopes[k] = false })
    keyOpen.value = false
  } catch (e) { toast.error("Couldn't create key", errMsg(e)) } finally { keyCreating.value = false }
}
async function revokeKey(id: string, label: string) {
  if (!await confirm({ title: `Revoke “${label}”?`, text: 'Tools using this key stop working immediately.', confirmLabel: 'Revoke', danger: true })) return
  try { await deleteApiKey(id) } catch (e) { toast.error("Couldn't revoke key", errMsg(e)) }
}

// Sessions
async function revokeSession(id: string) {
  if (!await confirm({ title: 'Sign out this session?', text: 'That device will need to sign in again.', confirmLabel: 'Sign out', danger: true })) return
  try { await revokeAuthSession(id); toast.success('Session signed out') } catch (e) { toast.error("Couldn't sign out session", errMsg(e)) }
}

// Danger
const resetting = ref(false)
async function resetAllAuth() {
  if (!await confirm({ title: 'Remove all authentication?', text: 'This removes your password, passkeys, API keys and sessions. Anyone with network access will be able to control Moltis.', confirmLabel: 'Remove all auth', danger: true })) return
  resetting.value = true
  try {
    await resetAuth()
    toast.success('Authentication removed')
    setTimeout(() => location.reload(), 1200)
  } catch (e) { toast.error("Couldn't reset authentication", errMsg(e)) } finally { resetting.value = false }
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-8">
    <div v-if="authLoading && !auth" class="flex flex-col gap-3">
      <UiSkeleton class="h-24" /><UiSkeleton class="h-24" />
    </div>
    <UiEmpty v-else-if="authError" icon="lucide:cloud-off" title="Couldn't load authentication" :text="authError">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshAuth()">Try again</UiButton></template>
    </UiEmpty>

    <template v-else-if="auth">
      <UiCard v-if="auth.auth_disabled" class="border-danger/40 bg-danger-soft/30">
        <div class="flex items-start gap-3">
          <Icon name="lucide:shield-alert" class="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
          <div>
            <p class="text-sm font-medium text-fg">Authentication is disabled</p>
            <p class="mt-1 text-[13px] leading-relaxed text-muted">
              Anyone with network access can control Moltis and your computer. Set a password below to protect this instance.
            </p>
          </div>
        </div>
      </UiCard>
      <UiCard v-else-if="auth.localhost_only && !auth.has_password && !auth.has_passkeys" class="border-warning/40 bg-warning-soft/30">
        <p class="text-[13px] leading-relaxed text-muted">
          Localhost bypass is active. Add a password or passkey to require login before exposing Moltis to your network.
        </p>
      </UiCard>

      <UiSection :title="hasPassword ? 'Change password' : 'Set password'" description="At least 12 characters. Changing it re-wraps the vault key without touching stored secrets.">
        <UiCard>
          <form class="flex max-w-md flex-col gap-4" @submit.prevent="changePasswordForm">
            <UiField v-if="hasPassword" label="Current password">
              <UiInput v-model="currentPassword" type="password" icon="lucide:lock" autocomplete="current-password" />
            </UiField>
            <UiField label="New password" hint="12 characters minimum">
              <UiInput v-model="newPassword" type="password" icon="lucide:key-round" autocomplete="new-password" />
            </UiField>
            <UiField label="Confirm new password" :error="passwordError || undefined">
              <UiInput v-model="confirmPassword" type="password" autocomplete="new-password" />
            </UiField>
            <div class="flex justify-end">
              <UiButton variant="solid" type="submit" :loading="changing" icon="lucide:check">{{ hasPassword ? 'Change password' : 'Set password' }}</UiButton>
            </div>
          </form>
        </UiCard>
      </UiSection>

      <UiSection title="Passkeys" :description="auth.passkey_origins && auth.passkey_origins.length > 1 ? `Works on: ${auth.passkey_origins.map((o) => o.replace(/^https?:\/\//, '')).join(', ')}` : 'Sign in with Touch ID, Windows Hello or a security key.'">
        <template #actions><UiButton size="sm" icon="lucide:plus" @click="passkeyOpen = true">Add passkey</UiButton></template>
        <UiCard v-if="passkeyHosts.length" class="border-warning/40 bg-warning-soft/30">
          <div class="flex items-start gap-3">
            <Icon name="lucide:shield-alert" class="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
            <div>
              <p class="text-sm font-medium text-fg">Opened from a new hostname</p>
              <p class="mt-1 text-[13px] leading-relaxed text-muted">
                Passkeys are bound to one hostname. New hostname seen:
                <span class="font-mono text-fg">{{ passkeyHosts.join(', ') }}</span>.
                Sign in with your password on this hostname, then add a passkey below so this origin works with passkeys too.
              </p>
            </div>
          </div>
        </UiCard>
        <UiCard v-if="auth.passkey_origins && !originHasPasskey" class="border-info/40 bg-info-soft/20">
          <p class="text-[13px] leading-relaxed text-muted">
            No passkey is registered for <code class="font-mono text-fg">{{ currentOrigin }}</code> yet. Sign in with your password here, then add a passkey below to use one on this origin.
          </p>
        </UiCard>
        <UiCard :padded="false">
          <UiEmpty v-if="!passkeys.length" icon="lucide:fingerprint" title="No passkeys yet" text="Add one to skip typing your password." />
          <div v-else class="divide-y divide-line">
            <UiListItem v-for="pk in passkeys" :key="pk.id" :title="pk.name" :subtitle="pk.created_at ? new Date(pk.created_at).toLocaleString() : 'Passkey'" icon="lucide:fingerprint">
              <template #trailing>
                <UiIconButton icon="lucide:pencil" label="Rename" size="sm" @click="renaming = { id: pk.id }; renameName = pk.name" />
                <UiIconButton icon="lucide:trash-2" label="Remove" size="sm" variant="danger" @click="removePasskey(pk.id, pk.name)" />
              </template>
            </UiListItem>
          </div>
        </UiCard>
      </UiSection>

      <UiSection title="API keys" description="Authenticate external tools and scripts over the WebSocket protocol.">
        <template #actions><UiButton size="sm" icon="lucide:plus" @click="keyOpen = true">Generate key</UiButton></template>
        <UiCard v-if="newKey" class="mb-3 border-accent/40 bg-accent-soft/20">
          <p class="text-[13px] text-muted">Copy this key now. It won't be shown again.</p>
          <div class="mt-2 flex items-center gap-2">
            <code class="min-w-0 flex-1 overflow-x-auto rounded-xl border border-line bg-surface-2 px-3 py-2 font-mono text-[13px] text-fg">{{ newKey }}</code>
            <UiCopy :value="newKey || ''" />
            <UiIconButton icon="lucide:x" label="Dismiss" size="sm" @click="newKey = null" />
          </div>
        </UiCard>
        <UiCard :padded="false">
          <UiEmpty v-if="!apiKeys.length" icon="lucide:key-round" title="No API keys" text="Create one for a CLI or integration." />
          <div v-else class="divide-y divide-line">
            <UiListItem v-for="key in apiKeys" :key="key.id" :title="key.label" :subtitle="`${key.key_prefix || 'key'}… · ${key.scopes?.length ? key.scopes.join(', ') : 'Full access'}`" icon="lucide:key-round">
              <template #trailing><UiButton size="sm" variant="danger" @click="revokeKey(key.id, key.label)">Revoke</UiButton></template>
            </UiListItem>
          </div>
        </UiCard>
      </UiSection>

      <UiSection v-if="authSessionsSupported && authSessions.length" title="Sessions" description="Browsers and devices currently signed in to this server.">
        <UiCard :padded="false">
          <div class="divide-y divide-line">
            <UiListItem
              v-for="s in authSessions"
              :key="s.id"
              :title="s.current ? 'This device' : (s.ip || 'Signed-in device')"
              :subtitle="[s.user_agent, s.last_seen_at || s.created_at].filter(Boolean).join(' · ') || s.id"
              icon="lucide:monitor-smartphone"
            >
              <template #trailing>
                <UiBadge v-if="s.current" tone="success" dot>Current</UiBadge>
                <UiButton v-else size="sm" variant="danger" @click="revokeSession(s.id)">Sign out</UiButton>
              </template>
            </UiListItem>
          </div>
        </UiCard>
      </UiSection>

      <UiSection v-if="setupComplete" title="Danger zone" description="These actions cannot be undone.">
        <UiCard class="border-danger/40">
          <p class="text-[13px] leading-relaxed text-muted">Remove your password, all passkeys, API keys and signed-in sessions. Anyone with network access could control Moltis.</p>
          <div class="mt-3"><UiButton variant="danger" icon="lucide:shield-off" :loading="resetting" @click="resetAllAuth">Remove all authentication</UiButton></div>
        </UiCard>
      </UiSection>
    </template>

    <UiSheet v-model:open="passkeyOpen" title="Add passkey" description="Your browser will ask for Touch ID, Windows Hello or a security key.">
      <form id="passkey-form" class="flex flex-col gap-4" @submit.prevent="addPasskeyForm">
        <UiField label="Name" hint="So you recognise it later, e.g. “MacBook Touch ID”">
          <UiInput v-model="passkeyName" placeholder="Passkey name" autofocus />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="passkeyOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="passkey-form" :loading="passkeyBusy">Add passkey</UiButton>
      </template>
    </UiSheet>

    <UiSheet v-model:open="keyOpen" title="Generate API key" description="Choose full access or a limited set of permissions.">
      <form id="api-key-form" class="flex flex-col gap-4" @submit.prevent="createKeyForm">
        <UiField label="Label" hint="What will use this key?" required>
          <UiInput v-model="keyLabel" placeholder="e.g. CLI tool" autofocus />
        </UiField>
        <UiSwitch v-model="keyFullAccess" label="Full access" description="All operator permissions." />
        <div v-if="!keyFullAccess" class="flex flex-col gap-2 rounded-2xl border border-line bg-surface-2 p-3">
          <UiCheckbox v-model="keyScopes['operator.read']" label="operator.read" description="View data and status" />
          <UiCheckbox v-model="keyScopes['operator.write']" label="operator.write" description="Create, update, delete" />
          <UiCheckbox v-model="keyScopes['operator.approvals']" label="operator.approvals" description="Handle exec approvals" />
          <UiCheckbox v-model="keyScopes['operator.pairing']" label="operator.pairing" description="Device and node pairing" />
        </div>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="keyOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="api-key-form" :loading="keyCreating">Generate</UiButton>
      </template>
    </UiSheet>

    <UiSheet :open="!!renaming" title="Rename passkey" @update:open="(v: boolean) => { if (!v) renaming = null }">
      <form id="rename-pk" class="flex flex-col gap-4" @submit.prevent="saveRename">
        <UiField label="Name"><UiInput v-model="renameName" autofocus /></UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="renaming = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="rename-pk">Save</UiButton>
      </template>
    </UiSheet>

    <UiDialog v-model:open="showRecovery" title="Save your recovery key" description="This key is shown once. It unlocks the vault if you ever forget your password.">
      <UiCode :code="recoveryKey || ''" lang="recovery key" wrap max-height="10rem" />
      <template #footer>
        <UiButton variant="solid" @click="showRecovery = false">I saved it</UiButton>
      </template>
    </UiDialog>
  </div>
</template>
