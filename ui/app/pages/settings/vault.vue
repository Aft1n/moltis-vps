<script setup lang="ts">
import { useSettings } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const { vaultStatus, vaultBusy, vaultError, vaultAction, auth, refreshAuth, refreshGon } = useSettings()

onMounted(() => { refreshAuth(); refreshGon() })

const hasPassword = computed(() => auth.value?.has_password === true)
const statusLabel = computed(() => vaultStatus.value === 'unsealed' ? 'Unlocked' : vaultStatus.value === 'sealed' ? 'Locked' : vaultStatus.value === 'uninitialized' ? 'Not initialized' : 'Off')
const statusTone = computed<'success' | 'warning' | 'neutral'>(() => vaultStatus.value === 'unsealed' ? 'success' : vaultStatus.value === 'sealed' ? 'warning' : 'neutral')

const unlockPassword = ref('')
const recoveryKey = ref('')
const initializePassword = ref('')
const disablePassword = ref('')
const newRecoveryKey = ref<string | null>(null)
const showRecovery = ref(false)

async function unlock(kind: 'unlock' | 'recovery') {
  const busyKey = kind === 'unlock' ? 'unlock-pw' : 'unlock-recovery'
  try {
    await vaultAction(kind, kind === 'unlock' ? { password: unlockPassword.value } : { recovery_key: recoveryKey.value }, busyKey)
    unlockPassword.value = ''
    recoveryKey.value = ''
    toast.success('Vault unlocked')
  } catch (e) { toast.error("Couldn't unlock vault", errMsg(e)) }
}

async function initialize() {
  try {
    const result = await vaultAction('initialize', { password: initializePassword.value }, 'initialize')
    initializePassword.value = ''
    if (result?.recovery_key) { newRecoveryKey.value = result.recovery_key; showRecovery.value = true }
    toast.success('Vault initialized')
  } catch (e) { toast.error("Couldn't initialize vault", errMsg(e)) }
}

async function disable() {
  if (!await confirm({ title: 'Disable encryption at rest?', text: 'Stored provider, connector, channel, webhook, environment and SSH secrets will be decrypted on disk. Restart Moltis afterwards.', confirmLabel: 'Disable vault', danger: true })) return
  try {
    await vaultAction('disable', { password: disablePassword.value || undefined }, 'disable')
    disablePassword.value = ''
    toast.success('Vault disabled', 'Secrets were decrypted; restart Moltis to finish removing vault startup.')
  } catch (e) { toast.error("Couldn't disable vault", errMsg(e)) }
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <UiSection title="Encryption at rest" description="API keys, connector and channel secrets are sealed with XChaCha20-Poly1305; the key is derived from your password with Argon2id.">
      <UiCard>
        <div class="flex flex-wrap items-center gap-2">
          <UiBadge :tone="statusTone" dot>{{ statusLabel }}</UiBadge>
          <span class="text-[13px] text-muted">
            {{ vaultStatus === 'unsealed' ? 'Everything is working.'
              : vaultStatus === 'sealed' ? 'Log in or unlock below to access encrypted keys.'
              : vaultStatus === 'uninitialized' ? (hasPassword ? 'Create the vault with your password.' : 'Set a password first.')
              : 'Encryption is off for this server.' }}
          </span>
        </div>
        <p class="mt-3 text-[13px] leading-relaxed text-faint">
          Changing your password only re-wraps the data key — stored secrets stay intact. The vault locks when the server restarts and unlocks when you log in.
        </p>
        <div v-if="vaultStatus === 'uninitialized' && !hasPassword" class="mt-3">
          <UiButton to="/settings/security" icon="lucide:key-round">Set a password</UiButton>
        </div>
      </UiCard>
    </UiSection>

    <UiSection v-if="vaultStatus === 'sealed'" title="Unlock" description="Use your password or the recovery key you saved when the vault was created.">
      <UiCard>
        <div class="flex flex-col gap-5">
          <form class="flex flex-col gap-3" @submit.prevent="unlock('unlock')">
            <UiField label="Password">
              <UiInput v-model="unlockPassword" type="password" icon="lucide:lock" autocomplete="current-password" />
            </UiField>
            <div><UiButton variant="solid" type="submit" :loading="vaultBusy === 'unlock-pw'" icon="lucide:unlock">Unlock</UiButton></div>
          </form>
          <div class="flex items-center gap-3"><span class="h-px flex-1 bg-line" /><span class="text-xs text-faint">or</span><span class="h-px flex-1 bg-line" /></div>
          <form class="flex flex-col gap-3" @submit.prevent="unlock('recovery')">
            <UiField label="Recovery key" hint="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX">
              <UiInput v-model="recoveryKey" type="password" icon="lucide:ticket" />
            </UiField>
            <div><UiButton type="submit" :loading="vaultBusy === 'unlock-recovery'" icon="lucide:unlock">Unlock with recovery key</UiButton></div>
          </form>
        </div>
      </UiCard>
    </UiSection>

    <UiSection v-if="vaultStatus === 'uninitialized' && hasPassword" title="Initialize the vault" description="Create the encrypted vault with your current password and receive a one-time recovery key.">
      <UiCard>
        <form class="flex max-w-md flex-col gap-3" @submit.prevent="initialize">
          <UiField label="Current password">
            <UiInput v-model="initializePassword" type="password" icon="lucide:lock" autocomplete="current-password" />
          </UiField>
          <div><UiButton variant="solid" type="submit" :loading="vaultBusy === 'initialize'" icon="lucide:shield-check">Initialize vault</UiButton></div>
        </form>
      </UiCard>
    </UiSection>

    <UiSection v-if="vaultStatus === 'unsealed' || vaultStatus === 'sealed'" title="Danger zone" description="Decrypt stored secrets and stop using the vault.">
      <UiCard class="border-danger/40">
        <form class="flex max-w-md flex-col gap-3" @submit.prevent="disable">
          <UiField v-if="vaultStatus === 'sealed'" label="Vault password" hint="Required while the vault is locked.">
            <UiInput v-model="disablePassword" type="password" icon="lucide:lock" />
          </UiField>
          <div><UiButton variant="danger" type="submit" :loading="vaultBusy === 'disable'" icon="lucide:lock-open">Decrypt secrets and disable vault</UiButton></div>
        </form>
      </UiCard>
    </UiSection>

    <p v-if="vaultError" class="text-[13px] text-danger">{{ vaultError }}</p>

    <UiDialog v-model:open="showRecovery" title="Save your recovery key" description="This key is shown once. Store it somewhere safe; it unlocks the vault if you forget your password.">
      <UiCode :code="newRecoveryKey || ''" lang="recovery key" wrap max-height="10rem" />
      <template #footer><UiButton variant="solid" @click="showRecovery = false">I saved it</UiButton></template>
    </UiDialog>
  </div>
</template>
