<script setup lang="ts">
import { channelMeta, useChannels, type ChannelConfig } from '~/api/channels'
import { errMsg } from '~/api/shared'

const open = defineModel<boolean>('open', { default: false })
const props = withDefaults(defineProps<{ offered?: string[] }>(), { offered: () => [] })
const toast = useToast()
const { add, oauthStart, startPairing, pairing, refresh, channels } = useChannels()

const step = ref<'pick' | 'form'>('pick')
const type = ref('telegram')
const saving = ref(false)
const error = ref('')
const waiting = ref(false)
const authUrl = ref('')
const advanced = ref('')
const form = reactive({
  accountId: '', credential: '', appToken: '', signingSecret: '', connectionMode: 'socket_mode', apiBaseUrl: '',
  webhookSecret: '', homeserver: 'https://matrix.org', authMode: 'oidc', userId: '', deviceName: '', ownership: 'moltis_owned',
  roomPolicy: 'allowlist', autoJoin: 'always', signalHttp: 'http://127.0.0.1:8080', groupPolicy: 'disabled',
  relays: 'wss://relay.damus.io, wss://relay.nostr.band, wss://nos.lol', groups: '',
  dm: 'allowlist', mention: 'mention', allowlist: '',
})

const offeredTypes = computed(() => {
  const list = props.offered.length ? props.offered : ['telegram', 'whatsapp', 'discord', 'slack', 'matrix']
  return list.map(channelMeta)
})
const meta = computed(() => channelMeta(type.value))
const isMatrix = computed(() => type.value === 'matrix')
const isWhatsApp = computed(() => type.value === 'whatsapp')
const isTeams = computed(() => type.value === 'msteams')

const HELP: Record<string, string[]> = {
  telegram: [
    'Open @BotFather in Telegram and send /newbot.',
    'Pick a name and username, then copy the bot token.',
    'Paste the token below — chat with your bot at the link we show.',
  ],
  discord: [
    'Open the Discord Developer Portal and create an Application.',
    'Bot tab → copy the bot token, and enable Message Content Intent.',
    'Add the generated invite link to a server, or just DM the bot.',
  ],
  slack: [
    'Create an app at api.slack.com/apps and add bot scopes.',
    'Socket Mode: enable it and create an App Token with connections:write.',
    'Install the app and copy the Bot User OAuth Token.',
  ],
  whatsapp: [
    'Press Start Pairing to create a QR code.',
    'Open WhatsApp → Settings → Linked Devices → Link a Device.',
    'Scan the code — only new messages are processed.',
  ],
  matrix: [
    'Pick your homeserver, then sign in with OIDC or a password.',
    'OIDC opens your browser; the account connects automatically after sign-in.',
    'Encrypted chats require OIDC or password auth, never an access token.',
  ],
  msteams: [
    'Create an Azure Bot and copy its App ID and client secret.',
    'Paste them below — we generate a webhook secret and endpoint.',
    'Set that endpoint as the bot’s messaging endpoint in Azure.',
  ],
  nostr: [
    'Use an existing secret key (nsec… or hex) or generate one elsewhere.',
    'Keep the default relays, or list your own comma-separated relays.',
    'Allow senders by npub/hex, then DM the bot’s public key.',
  ],
  signal: [
    'Run signal-cli as a daemon on this machine (default port 8080).',
    'Enter the linked phone number and daemon URL.',
    'Add allowed contacts before they can chat.',
  ],
}

const helpSteps = computed(() => HELP[type.value] ?? [])
const teamsEndpoint = computed(() => {
  if (!isTeams.value || !form.accountId.trim() || !form.webhookSecret.trim()) return ''
  return `${location.origin}/api/channels/msteams/${encodeURIComponent(form.accountId.trim())}/webhook?secret=${encodeURIComponent(form.webhookSecret.trim())}`
})
const signalAccountId = computed(() => `signal-${form.credential.replace(/^\+/, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || crypto.randomUUID().slice(0, 6)}`)
const qrSrc = computed(() => pairing.qrSvg ? `data:image/svg+xml;utf8,${encodeURIComponent(pairing.qrSvg)}` : '')
const defaultAccount = computed(() => ({
  telegram: 'my_assistant_bot', discord: 'my-discord-bot', slack: 'my-slack-bot', whatsapp: 'main', matrix: '', msteams: '00000000-0000-0000-0000-000000000000', nostr: 'my-nostr-bot', signal: '+15551234567',
}[type.value] ?? ''))

watch(open, (v) => { if (v) reset(); else { stopPolling(); stopPairPoll() } })
let poll: ReturnType<typeof setInterval> | null = null
let pairPoll: ReturnType<typeof setInterval> | null = null
onScopeDispose(() => { stopPolling(); stopPairPoll() })

watch(() => pairing.accountId, (id, prev) => {
  if (prev && !id && open.value) { toast.success('WhatsApp connected'); open.value = false }
  if (id) startPairPoll()
  else stopPairPoll()
})

function startPairPoll() {
  if (pairPoll) clearInterval(pairPoll)
  pairPoll = setInterval(() => { if (open.value) refresh() }, 2000)
}
function stopPairPoll() {
  if (pairPoll) { clearInterval(pairPoll); pairPoll = null }
}
function stopPolling() {
  if (poll) { clearInterval(poll); poll = null }
  waiting.value = false
}

function reset() {
  step.value = 'pick'
  Object.assign(form, {
    accountId: '', credential: '', appToken: '', signingSecret: '', connectionMode: 'socket_mode', apiBaseUrl: '',
    webhookSecret: '', homeserver: 'https://matrix.org', authMode: 'oidc', userId: '', deviceName: '', ownership: 'moltis_owned',
    roomPolicy: 'allowlist', autoJoin: 'always', signalHttp: 'http://127.0.0.1:8080', groupPolicy: 'disabled',
    relays: 'wss://relay.damus.io, wss://relay.nostr.band, wss://nos.lol', groups: '',
    dm: 'allowlist', mention: 'mention', allowlist: '',
  })
  advanced.value = ''
  error.value = ''
  authUrl.value = ''
}

function choose(t: string) {
  type.value = t
  step.value = 'form'
  form.dm = t === 'whatsapp' ? 'open' : 'allowlist'
  form.credential = ''
  form.accountId = ''
  error.value = ''
}

function list(text: string) { return text.split(',').map((s) => s.trim()).filter(Boolean) }

function deriveMatrixId() {
  let base = form.userId.trim()
  if (!base) { try { base = new URL(form.homeserver.trim()).hostname } catch { base = form.homeserver } }
  const slug = base.replace(/^@/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return (slug || `matrix-${crypto.randomUUID().slice(0, 6)}`).slice(0, 80)
}

function config(): ChannelConfig {
  const base: ChannelConfig = { dm_policy: form.dm, allowlist: list(form.allowlist) }
  if (!isWhatsApp.value) base.mention_mode = form.mention
  const t = type.value
  const cfg: ChannelConfig =
    t === 'telegram' ? { ...base, token: form.credential }
    : t === 'discord' ? { ...base, token: form.credential }
    : t === 'slack' ? { ...base, bot_token: form.credential, connection_mode: form.connectionMode, stream_mode: 'edit_in_place', group_policy: 'open', channel_allowlist: [] }
    : t === 'whatsapp' ? { ...base }
    : t === 'msteams' ? { ...base, app_id: form.accountId.trim(), app_password: form.credential, webhook_secret: form.webhookSecret.trim() }
    : t === 'nostr' ? { ...base, allowed_pubkeys: list(form.allowlist), secret_key: form.credential, relays: list(form.relays), groups: list(form.groups) }
    : t === 'signal' ? { ...base, account: form.credential, http_url: form.signalHttp, group_policy: form.groupPolicy }
    : {
        ...base,
        homeserver: form.homeserver.trim(),
        ownership_mode: form.authMode === 'password' ? form.ownership : 'user_managed',
        room_policy: form.roomPolicy,
        auto_join: form.autoJoin,
        user_allowlist: list(form.allowlist),
        room_allowlist: [],
        otp_self_approval: true,
        otp_cooldown_secs: 300,
      }
  if (t === 'slack') {
    if (form.connectionMode === 'socket_mode' && form.appToken.trim()) cfg.app_token = form.appToken.trim()
    if (form.connectionMode === 'events_api') cfg.signing_secret = form.signingSecret.trim()
    if (form.apiBaseUrl.trim()) cfg.api_base_url = form.apiBaseUrl.trim()
  }
  if (t === 'matrix') {
    if (form.authMode === 'oidc') cfg.ownership_mode = form.ownership
    else if (form.authMode === 'password') cfg.password = form.credential
    else cfg.access_token = form.credential
    if (form.userId.trim()) cfg.user_id = form.userId.trim()
    if (form.deviceName.trim()) cfg.device_display_name = form.deviceName.trim()
  }
  if (form.groups.trim() && t === 'nostr') {
    cfg.group_mention_mode = 'mention'
    cfg.group_message_kind = 'nip29'
    cfg.group_ack_reactions = true
  }
  if (advanced.value.trim()) {
    try { Object.assign(cfg, JSON.parse(advanced.value)) } catch { throw new Error('Advanced JSON is invalid.') }
  }
  return cfg
}

function validate(): string {
  if (isMatrix.value && form.authMode === 'oidc') {
    if (!form.homeserver.trim()) return 'Homeserver URL is required.'
    return ''
  }
  if (isWhatsApp.value) {
    if (!form.accountId.trim()) form.accountId = 'main'
    return ''
  }
  if (type.value === 'signal') {
    if (!form.credential.trim()) return 'Phone number is required.'
    if (!form.signalHttp.trim()) return 'Daemon URL is required.'
    return ''
  }
  if (!form.accountId.trim() && type.value !== 'matrix') return 'Account ID is required.'
  if (!form.credential.trim()) return isTeams.value ? 'App password is required.' : 'Token is required.'
  if (type.value === 'slack' && form.connectionMode === 'socket_mode' && !form.appToken.trim()) return 'App Token is required for Socket Mode.'
  if (type.value === 'slack' && form.connectionMode === 'events_api' && !form.signingSecret.trim()) return 'Signing secret is required for Events API.'
  if (isMatrix.value && form.authMode === 'password' && !form.userId.trim()) return 'Matrix user ID is required for password login.'
  return ''
}

async function submit() {
  const problem = validate()
  if (problem) { error.value = problem; return }
  saving.value = true
  error.value = ''
  try {
    if (type.value === 'whatsapp') {
      const accountId = form.accountId.trim()
      await add('whatsapp', accountId, config())
      startPairing(accountId)
      startPairPoll()
      toast.success('Scan the QR code to finish pairing')
      return
    }
    if (type.value === 'matrix' && form.authMode === 'oidc') {
      const accountId = deriveMatrixId()
      const url = await oauthStart({ accountId, homeserver: form.homeserver.trim(), config: config() })
      if (!url) throw new Error('The server did not return a sign-in link.')
      authUrl.value = url
      waiting.value = true
      window.open(url, '_blank', 'noopener')
      let tries = 0
      poll = setInterval(async () => {
        if (++tries > 120) { stopPolling(); error.value = 'Sign-in timed out — try again.'; return }
        await refresh()
        if (matrixConnected()) { stopPolling(); toast.success('Matrix connected'); open.value = false }
      }, 1500)
      return
    }
    if (isTeams.value && !form.webhookSecret.trim()) form.webhookSecret = crypto.randomUUID().replace(/-/g, '')
    const accountId = type.value === 'signal' ? signalAccountId.value : type.value === 'matrix' ? (form.accountId.trim() || deriveMatrixId()) : form.accountId.trim()
    await add(type.value, accountId, config())
    toast.success(`${meta.value.label} connected`)
    open.value = false
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    saving.value = false
  }
}

function matrixConnected() {
  const id = deriveMatrixId()
  return channels.value.some((c) => c.type === 'matrix' && c.account_id === id)
}
function openAuth() { if (authUrl.value) window.open(authUrl.value, '_blank', 'noopener') }
function copy(text: string) {
  navigator.clipboard?.writeText(text).then(() => toast.success('Copied'), () => toast.error("Couldn't copy"))
}
</script>

<template>
  <UiSheet v-model:open="open" :title="step === 'pick' ? 'Connect a channel' : `Connect ${meta.label}`" :description="step === 'pick' ? 'Where should your assistant be reachable?' : meta.blurb">
    <div v-if="step === 'pick'" class="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <button
        v-for="t in offeredTypes" :key="t.type" type="button"
        class="press flex items-center gap-3 rounded-2xl border border-line bg-surface-2/50 p-4 text-left hover:border-line-strong hover:bg-surface-2"
        @click="choose(t.type)"
      >
        <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-3 text-accent"><Icon :name="t.icon" class="size-5" /></span>
        <span class="min-w-0">
          <span class="block text-[15px] font-medium text-fg">{{ t.label }}</span>
          <span class="mt-0.5 block text-[13px] leading-snug text-muted">{{ t.blurb }}</span>
        </span>
        <Icon name="lucide:chevron-right" class="ml-auto size-4 shrink-0 text-faint" />
      </button>
    </div>

    <form v-else id="channel-connect-form" class="flex flex-col gap-4" @submit.prevent="submit">
      <div class="rounded-2xl border border-line bg-surface-2/50 p-4">
        <p class="mb-2 text-[13px] font-medium text-fg">How it works</p>
        <ol class="flex list-decimal flex-col gap-1 pl-4 text-[13px] leading-snug text-muted">
          <li v-for="(line, i) in helpSteps" :key="i">{{ line }}</li>
        </ol>
      </div>

      <!-- WhatsApp pairing -->
      <div v-if="isWhatsApp && pairing.accountId" class="flex flex-col items-center gap-3 py-2">
        <div class="grid size-[220px] place-items-center rounded-2xl bg-white p-3">
          <img v-if="qrSrc" :src="qrSrc" alt="WhatsApp pairing QR code" class="size-full" />
          <UiSpinner v-else />
        </div>
        <p v-if="pairing.error" class="text-center text-[13px] text-danger">{{ pairing.error }}</p>
        <p v-else class="text-center text-[13px] text-muted">Open WhatsApp → Linked Devices → Link a Device and scan. This code refreshes automatically.</p>
      </div>

      <div v-if="waiting" class="flex flex-col items-center gap-2 rounded-2xl border border-line bg-surface-2/50 p-5 text-center">
        <UiDots />
        <p class="text-[13px] text-muted">Finish signing in to {{ form.homeserver }} in your browser. We’ll connect as soon as you’re done.</p>
        <UiButton v-if="authUrl" size="sm" icon="lucide:external-link" @click="openAuth">Open sign-in again</UiButton>
      </div>

      <template v-if="!isWhatsApp && !waiting">
        <UiField v-if="type !== 'signal'" label="Account ID" :hint="isMatrix ? 'Leave blank to derive from your user ID.' : type === 'signal' ? 'Derived from the phone number — no need to fill this in.' : 'A short name you’ll recognise in lists.'" :required="!isMatrix && type !== 'signal' && !isWhatsApp">
          <UiInput v-model="form.accountId" :placeholder="defaultAccount" autocomplete="off" autocapitalize="none" spellcheck="false" autofocus />
        </UiField>

        <UiField v-if="isMatrix" label="Homeserver" required>
          <UiInput v-model="form.homeserver" placeholder="https://matrix.org" autocomplete="url" />
        </UiField>
        <UiField v-if="isMatrix" label="Sign in with">
          <UiSelect v-model="form.authMode" :options="[{ value: 'oidc', label: 'Browser (OIDC)', hint: 'recommended' }, { value: 'password', label: 'Password' }, { value: 'access_token', label: 'Access token' }]" />
        </UiField>
        <UiField v-if="isMatrix && form.authMode !== 'oidc'" label="Matrix user ID" :required="form.authMode === 'password'">
          <UiInput v-model="form.userId" placeholder="@bot:matrix.org" autocomplete="off" spellcheck="false" />
        </UiField>
        <UiField v-if="isMatrix && form.authMode !== 'oidc'" :label="form.authMode === 'password' ? 'Password' : 'Access token'" required>
          <UiInput v-model="form.credential" type="password" :placeholder="form.authMode === 'password' ? 'Account password' : 'syt_…'" autocomplete="new-password" />
        </UiField>
        <UiField v-if="isMatrix && form.authMode !== 'access_token'" label="Account ownership" hint="Moltis-owned bootstraps cross-signing and recovery so it can verify its own device.">
          <UiSegmented v-model="form.ownership" :options="[{ value: 'moltis_owned', label: 'Moltis-managed', icon: 'lucide:bot' }, { value: 'user_managed', label: 'I manage it', icon: 'lucide:user-round' }]" block />
        </UiField>
        <UiField v-if="isMatrix" label="Device name (optional)">
          <UiInput v-model="form.deviceName" placeholder="Moltis" />
        </UiField>

        <template v-if="type === 'telegram'">
          <UiField label="Bot token" required hint="From @BotFather, starts with a number and a colon.">
            <UiInput v-model="form.credential" type="password" placeholder="123456:ABC-DEF…" autocomplete="new-password" />
          </UiField>
          <p v-if="form.accountId.trim()" class="text-[13px] text-muted">Chat with your bot: <a :href="`https://t.me/${form.accountId.trim()}`" target="_blank" rel="noopener" class="text-accent underline">t.me/{{ form.accountId.trim() }}</a></p>
        </template>
        <template v-else-if="type === 'discord'">
          <UiField label="Bot token" required>
            <UiInput v-model="form.credential" type="password" placeholder="Discord bot token" autocomplete="new-password" />
          </UiField>
        </template>
        <template v-else-if="type === 'slack'">
          <UiField label="Bot token" required hint="Bot User OAuth Token (xoxb-…).">
            <UiInput v-model="form.credential" type="password" autocomplete="new-password" />
          </UiField>
          <UiField label="Connection">
            <UiSegmented v-model="form.connectionMode" :options="[{ value: 'socket_mode', label: 'Socket Mode', icon: 'lucide:zap' }, { value: 'events_api', label: 'Events API', icon: 'lucide:webhook' }]" block />
          </UiField>
          <UiField v-if="form.connectionMode === 'socket_mode'" label="App token" required hint="App-Level Token with connections:write (xapp-…).">
            <UiInput v-model="form.appToken" type="password" autocomplete="new-password" />
          </UiField>
          <UiField v-else label="Signing secret" required>
            <UiInput v-model="form.signingSecret" type="password" autocomplete="new-password" />
          </UiField>
        </template>
        <template v-else-if="type === 'msteams'">
          <UiField label="App password" required hint="Client secret from the Azure bot registration.">
            <UiInput v-model="form.credential" type="password" autocomplete="new-password" />
          </UiField>
          <UiField label="Webhook secret" hint="Leave blank and we’ll generate one.">
            <UiInput v-model="form.webhookSecret" />
          </UiField>
          <div v-if="teamsEndpoint" class="rounded-2xl border border-line bg-surface-2/50 p-3">
            <p class="mb-1 text-[13px] font-medium text-fg">Messaging endpoint</p>
            <p class="break-all font-mono text-[12px] text-muted">{{ teamsEndpoint }}</p>
            <UiButton size="sm" class="mt-2" icon="lucide:copy" @click="copy(teamsEndpoint)">Copy</UiButton>
          </div>
        </template>
        <template v-else-if="type === 'nostr'">
          <UiField label="Secret key" required hint="nsec… or hex.">
            <UiInput v-model="form.credential" type="password" autocomplete="new-password" />
          </UiField>
          <UiField label="Relays" hint="Comma-separated wss:// relays.">
            <UiInput v-model="form.relays" />
          </UiField>
          <UiField label="Groups (optional)" hint="Comma-separated NIP-29 group IDs; empty keeps DMs only.">
            <UiInput v-model="form.groups" />
          </UiField>
        </template>
        <template v-else-if="type === 'signal'">
          <UiField label="Phone number" required>
            <UiInput v-model="form.credential" placeholder="+15551234567" autocomplete="tel" />
          </UiField>
          <UiField label="signal-cli daemon" required>
            <UiInput v-model="form.signalHttp" placeholder="http://127.0.0.1:8080" />
          </UiField>
          <UiField label="Group policy">
            <UiSelect v-model="form.groupPolicy" :options="[{ value: 'disabled', label: 'Disabled' }, { value: 'allowlist', label: 'Allowlist only' }, { value: 'open', label: 'Open' }]" />
          </UiField>
        </template>

        <template v-if="!isWhatsApp">
          <UiField label="Direct messages">
            <UiSelect v-model="form.dm" :options="[{ value: 'allowlist', label: 'Allowlist only' }, { value: 'open', label: 'Open — anyone' }, { value: 'disabled', label: 'Disabled' }]" />
          </UiField>
          <UiField v-if="!isWhatsApp" label="Group replies">
            <UiSelect v-model="form.mention" :options="[{ value: 'mention', label: 'Only when @mentioned' }, { value: 'always', label: 'Always respond' }, { value: 'none', label: 'No group replies' }]" />
          </UiField>
          <UiField label="DM allowlist" hint="Comma-separated usernames or IDs. Empty + allowlist means nobody can DM yet.">
            <UiInput v-model="form.allowlist" placeholder="alice, @bob" />
          </UiField>
        </template>
        <UiField v-if="isMatrix" label="Room policy">
          <UiSelect v-model="form.roomPolicy" :options="[{ value: 'allowlist', label: 'Room allowlist only' }, { value: 'open', label: 'Open — any joined room' }, { value: 'disabled', label: 'Disabled' }]" />
        </UiField>
        <UiField v-if="isMatrix" label="Invitations">
          <UiSelect v-model="form.autoJoin" :options="[{ value: 'always', label: 'Always join invites' }, { value: 'allowlist', label: 'Only when inviter or room is allowlisted' }, { value: 'off', label: 'Do not auto-join' }]" />
        </UiField>

        <details class="rounded-2xl border border-line bg-surface-2/40 px-4 py-3">
          <summary class="cursor-pointer text-[13px] font-medium text-muted">Advanced options</summary>
          <div class="mt-3 flex flex-col gap-3">
            <UiField v-if="type === 'slack'" label="API base URL" hint="Leave empty for slack.com/api.">
              <UiInput v-model="form.apiBaseUrl" placeholder="https://slack.com/api" />
            </UiField>
            <UiField label="Extra config JSON">
              <UiTextarea v-model="advanced" mono :rows="4" placeholder='{"reply_to_message": true}' />
            </UiField>
          </div>
        </details>
      </template>

      <p v-if="error" class="text-[13px] text-danger">{{ error }}</p>
    </form>

    <template #footer>
      <UiButton v-if="step === 'form'" variant="ghost" @click="step = 'pick'">Back</UiButton>
      <UiButton variant="ghost" @click="open = false">Close</UiButton>
      <UiButton v-if="step === 'form'" variant="solid" type="submit" form="channel-connect-form" :loading="saving" :disabled="waiting">
        {{ isWhatsApp ? 'Start pairing' : type === 'matrix' && form.authMode === 'oidc' ? 'Sign in' : `Connect ${meta.label}` }}
      </UiButton>
    </template>
  </UiSheet>
</template>
