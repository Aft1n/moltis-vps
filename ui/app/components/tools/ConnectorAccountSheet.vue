<script setup lang="ts">
import { CONNECTOR_META, useTools, type ConnectorAccount, type ConnectorKind, type HimalayaBackend } from '~/api/tools'
import { errMsg } from '~/api/shared'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ account?: ConnectorAccount | null }>()
const toast = useToast()
const { available, channelSources, addAccount, updateAccount } = useTools()

const step = ref<'pick' | 'form'>('pick')
const kind = ref<ConnectorKind>('caldav')
const saving = ref(false)
const error = ref('')
const form = reactive({
  name: '', enabled: true, serverUrl: 'https://', username: '', password: '', timeout: '30',
  allowInsecureHttp: false, allowPrivateNetwork: false,
  himalayaAccount: '', himalayaBackend: 'imap' as HimalayaBackend,
  source: '',
})

const isEdit = computed(() => !!props.account)
const meta = computed(() => CONNECTOR_META[kind.value])
const managed = computed(() => props.account?.managed === true)
const availableKinds = computed(() => {
  const kinds = available.value.map((a) => a.kind)
  return (kinds.length ? kinds : ['caldav', 'gmail', 'himalaya', 'channel_history'] as ConnectorKind[]).map((k) => ({ kind: k, ...CONNECTOR_META[k] }))
})
const sourceOptions = computed(() => channelSources.value.map((s) => ({ value: `${s.channelType}:${s.accountId}`, label: s.displayName, hint: s.channelType })))

watch(open, (v) => { if (v) init() })
function init() {
  error.value = ''
  const a = props.account
  if (!a) {
    step.value = 'pick'
    kind.value = 'caldav'
    Object.assign(form, { name: '', enabled: true, serverUrl: 'https://', username: '', password: '', timeout: '30', allowInsecureHttp: false, allowPrivateNetwork: false, himalayaAccount: '', himalayaBackend: 'imap', source: channelSources.value[0] ? `${channelSources.value[0].channelType}:${channelSources.value[0].accountId}` : '' })
    return
  }
  step.value = 'form'
  kind.value = a.kind
  const base = { name: a.name, enabled: a.enabled }
  if (a.kind === 'caldav') Object.assign(form, base, { serverUrl: a.serverUrl, username: a.username, password: '', timeout: String(a.timeoutSeconds), allowInsecureHttp: a.allowInsecureHttp, allowPrivateNetwork: a.allowPrivateNetwork })
  else if (a.kind === 'himalaya') Object.assign(form, base, { himalayaAccount: a.himalayaAccountName, himalayaBackend: a.himalayaBackend })
  else if (a.kind === 'channel_history') Object.assign(form, base, { source: `${a.channelType}:${a.channelAccountId}` })
  else Object.assign(form, base)
}

function pick(k: ConnectorKind) {
  kind.value = k
  step.value = 'form'
  form.name = ''
  form.enabled = true
}

async function save() {
  error.value = ''
  if (!form.name.trim()) { error.value = 'Name is required.'; return }
  if (kind.value === 'himalaya' && !form.himalayaAccount.trim()) { error.value = 'Himalaya account name is required.'; return }
  if (kind.value === 'channel_history' && !props.account && !form.source) { error.value = 'Choose an existing channel account.'; return }
  let serverUrl = ''
  if (kind.value === 'caldav') {
    const timeout = Number(form.timeout)
    if (!form.serverUrl.trim() || !form.username.trim() || (!props.account && !form.password)) { error.value = 'Server URL, username and password are required.'; return }
    if (!(Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 300)) { error.value = 'Timeout must be between 1 and 300 seconds.'; return }
    try {
      const url = new URL(form.serverUrl.trim())
      if (url.search || url.hash) { error.value = 'Server URL cannot include a query or fragment.'; return }
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && form.allowInsecureHttp)) { error.value = 'Use HTTPS, or allow insecure HTTP in advanced options.'; return }
      serverUrl = url.toString()
    } catch { error.value = 'Server URL is not valid.'; return }
  }
  saving.value = true
  try {
    if (props.account) {
      if (kind.value === 'caldav' && props.account.kind === 'caldav') {
        await updateAccount({
          id: props.account.id, name: form.name.trim(), serverUrl,
          username: form.username.trim(), ...(form.password ? { password: form.password } : {}),
          timeoutSeconds: Number(form.timeout), allowInsecureHttp: form.allowInsecureHttp,
          allowPrivateNetwork: form.allowPrivateNetwork, enabled: form.enabled,
        })
      } else {
        await updateAccount({ id: props.account.id, name: form.name.trim(), enabled: form.enabled })
      }
      toast.success('Connection updated')
    } else {
      if (kind.value === 'caldav') {
        await addAccount({
          kind: 'caldav', name: form.name.trim(), serverUrl, username: form.username.trim(), password: form.password,
          timeoutSeconds: Number(form.timeout), allowInsecureHttp: form.allowInsecureHttp,
          allowPrivateNetwork: form.allowPrivateNetwork, enabled: form.enabled,
        })
      } else if (kind.value === 'gmail') {
        await addAccount({ kind: 'gmail', name: form.name.trim(), enabled: form.enabled })
      } else if (kind.value === 'himalaya') {
        await addAccount({ kind: 'himalaya', name: form.name.trim(), himalayaAccountName: form.himalayaAccount.trim(), himalayaBackend: form.himalayaBackend, enabled: form.enabled })
      } else {
        const [channelType, channelAccountId] = form.source.split(':')
        await addAccount({ kind: 'channel_history', name: form.name.trim(), channelType, channelAccountId, enabled: form.enabled })
      }
      toast.success('Connection added')
    }
    open.value = false
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    saving.value = false
  }
}

const KIND_HELP: Record<ConnectorKind, string> = {
  caldav: 'Home Assistant, Nextcloud, Fastmail and similar CalDAV calendar servers.',
  gmail: 'Uses the Google Workspace login already configured for Moltis — no token copied here.',
  himalaya: 'Reuses an existing Himalaya v2 mail account. Credentials stay with Himalaya.',
  channel_history: 'Reuses a running Slack, Discord, Matrix or Teams account to archive messages.',
}
</script>

<template>
  <UiSheet v-model:open="open" :title="isEdit ? `Edit ${props.account?.name}` : step === 'pick' ? 'Add a connection' : `Connect ${meta.label}`" :description="isEdit ? 'Change how this connection behaves.' : step === 'pick' ? 'Copy data from an app or service into searchable local datasets.' : KIND_HELP[kind]">
    <div v-if="step === 'pick'" class="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <button
        v-for="k in availableKinds" :key="k.kind" type="button"
        class="press flex items-center gap-3 rounded-2xl border border-line bg-surface-2/50 p-4 text-left hover:border-line-strong hover:bg-surface-2"
        @click="pick(k.kind)"
      >
        <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-3 text-accent"><Icon :name="k.icon" class="size-5" /></span>
        <span class="min-w-0">
          <span class="block text-[15px] font-medium text-fg">{{ k.label }}</span>
          <span class="mt-0.5 block text-[13px] leading-snug text-muted">{{ k.blurb }}</span>
        </span>
      </button>
    </div>

    <form v-else id="connector-account-form" class="flex flex-col gap-4" @submit.prevent="save">
      <p v-if="managed" class="rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-[13px] text-muted">This connection is managed by a configuration file; only its name and enabled state can be changed here.</p>
      <UiField label="Name" required>
        <UiInput v-model="form.name" :disabled="managed" placeholder="Work calendar" />
      </UiField>

      <template v-if="kind === 'caldav'">
        <UiField label="Server URL" required hint="CalDAV collection URL, e.g. https://cal.example.com/dav/">
          <UiInput v-model="form.serverUrl" :disabled="managed" autocomplete="url" />
        </UiField>
        <UiField label="Username" required>
          <UiInput v-model="form.username" :disabled="managed" autocomplete="username" />
        </UiField>
        <UiField :label="isEdit ? 'Password (leave blank to keep)' : 'Password'" :required="!isEdit">
          <UiInput v-model="form.password" type="password" :disabled="managed" autocomplete="new-password" />
        </UiField>
        <details class="rounded-2xl border border-line bg-surface-2/40 px-4 py-3">
          <summary class="cursor-pointer text-[13px] font-medium text-muted">Advanced options</summary>
          <div class="mt-3 flex flex-col gap-3">
            <UiField label="Timeout (seconds)" hint="1–300.">
              <UiInput v-model="form.timeout" type="number" min="1" max="300" :disabled="managed" />
            </UiField>
            <UiSwitch v-model="form.allowInsecureHttp" label="Allow insecure HTTP" description="Only for a server on your own trusted network." :disabled="managed" />
            <UiSwitch v-model="form.allowPrivateNetwork" label="Allow private network" description="Permit addresses like 192.168.x.x." :disabled="managed" />
          </div>
        </details>
      </template>

      <template v-else-if="kind === 'himalaya'">
        <UiField label="Himalaya account name" required hint="The account name configured in Himalaya.">
          <UiInput v-model="form.himalayaAccount" :disabled="isEdit || managed" />
        </UiField>
        <UiField v-if="!isEdit" label="Backend">
          <UiSelect v-model="form.himalayaBackend" :options="[{ value: 'imap', label: 'IMAP' }, { value: 'jmap', label: 'JMAP' }, { value: 'gmail', label: 'Gmail API' }, { value: 'msgraph', label: 'Microsoft Graph' }, { value: 'maildir', label: 'Maildir' }, { value: 'm2dir', label: 'M2dir' }]" />
        </UiField>
      </template>

      <template v-else-if="kind === 'channel_history'">
        <UiField label="Channel account" required hint="Only running Slack, Discord, Matrix or Teams accounts can share history.">
          <UiSelect v-model="form.source" :options="sourceOptions" :disabled="isEdit" placeholder="Choose an account…" />
        </UiField>
        <p v-if="!sourceOptions.length" class="text-[13px] text-muted">No reusable channel accounts yet — connect Slack, Discord, Matrix or Teams first.</p>
      </template>

      <template v-else>
        <p class="text-[13px] text-muted">Gmail uses your existing Google Workspace sign-in. No credentials are stored in the connector database.</p>
      </template>

      <UiSwitch v-model="form.enabled" label="Enabled" description="Turn off to stop syncing without deleting the connection." />
      <p v-if="error" class="text-[13px] text-danger">{{ error }}</p>
    </form>

    <template #footer>
      <UiButton v-if="!isEdit" variant="ghost" @click="step = 'pick'">Back</UiButton>
      <UiButton variant="ghost" @click="open = false">Cancel</UiButton>
      <UiButton v-if="step === 'form'" variant="solid" type="submit" form="connector-account-form" :loading="saving">{{ isEdit ? 'Save' : 'Add connection' }}</UiButton>
    </template>
  </UiSheet>
</template>
