<script setup lang="ts">
import { channelMeta, useChannels, type Channel, type ChannelConfig } from '~/api/channels'
import { errMsg } from '~/api/shared'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ channel: Channel | null }>()
const toast = useToast()
const { update } = useChannels()

const saving = ref(false)
const error = ref('')
const advanced = ref('')
const form = reactive({
  dm: 'allowlist', mention: 'mention', mentionWord: '', mentionMatch: 'start', allowlist: '', operators: '', roomAllowlist: '',
  credential: '', webhookSecret: '', streamMode: 'edit_in_place', replyStyle: 'top_level', welcomeCard: true, botName: '',
  patterns: '', categories: '', apiBaseUrl: 'https://slack.com/api', ackReactions: true, reactionTriggers: false, richBlocks: false,
  matrixAuth: 'access_token', homeserver: '', userId: '', deviceName: '', ownership: 'user_managed',
  otpSelfApproval: true, otpCooldown: '300', roomPolicy: 'allowlist', autoJoin: 'always',
  signalAccount: '', signalHttp: 'http://127.0.0.1:8080', groupPolicy: 'disabled',
  relays: '',
})

const type = computed(() => props.channel?.type ?? 'telegram')
const cfg = computed<ChannelConfig>(() => props.channel?.config ?? {})
const meta = computed(() => channelMeta(type.value))
const isMatrix = computed(() => type.value === 'matrix')
const isTeams = computed(() => type.value === 'msteams')
const isDiscord = computed(() => type.value === 'discord')
const isSlack = computed(() => type.value === 'slack')
const isNostr = computed(() => type.value === 'nostr')
const isSignal = computed(() => type.value === 'signal')
// v2 word-mention fields only appear when the server's channel config already knows them.
const wordMentionSupported = computed(() => 'mention_word' in cfg.value || 'mention_match' in cfg.value || cfg.value.mention_mode === 'word')
const mentionOptions = computed(() => [
  { value: 'mention', label: 'Only when @mentioned' },
  ...(wordMentionSupported.value ? [{ value: 'word', label: 'Only on a keyword' }] : []),
  { value: 'always', label: 'Always respond' },
  { value: 'none', label: 'No group replies' },
])
const mentionMatchOptions = [
  { value: 'start', label: 'Word at the start' },
  { value: 'contains', label: 'Word anywhere' },
]
const needsCredential = computed(() => !['telegram', 'whatsapp', 'slack'].includes(type.value))
const credentialLabel = computed(() =>
  isTeams.value ? 'App password' : isDiscord.value ? 'Bot token' : isMatrix.value ? (form.matrixAuth === 'password' ? 'Password' : 'Access token') : isNostr.value ? 'Secret key' : 'Credential')

watch(open, (v) => { if (v) init() })
function init() {
  const c = props.channel
  if (!c) return
  const conf = c.config ?? {}
  form.dm = String(conf.dm_policy ?? (c.type === 'whatsapp' ? 'open' : 'allowlist'))
  form.mention = String(conf.mention_mode ?? 'mention')
  form.mentionWord = String(conf.mention_word ?? '')
  form.mentionMatch = String(conf.mention_match ?? 'start')
  form.allowlist = (conf.allowlist ?? conf.user_allowlist ?? conf.allowed_pubkeys ?? []).join(', ')
  form.operators = (conf.operators ?? []).join(', ')
  form.roomAllowlist = (conf.room_allowlist ?? conf.group_allowlist ?? []).join(', ')
  form.credential = ''
  form.webhookSecret = String(conf.webhook_secret ?? '')
  form.streamMode = String(conf.stream_mode ?? 'edit_in_place')
  form.replyStyle = String(conf.reply_style ?? 'top_level')
  form.welcomeCard = conf.welcome_card !== false
  form.botName = String(conf.bot_name ?? '')
  form.patterns = (conf.channel_name_patterns ?? []).join(', ')
  form.categories = (conf.category_allowlist ?? []).join(', ')
  form.apiBaseUrl = String(conf.api_base_url ?? 'https://slack.com/api')
  form.ackReactions = conf.ack_reactions !== false
  form.reactionTriggers = conf.reaction_triggers === true
  form.richBlocks = conf.rich_blocks === true
  form.matrixAuth = conf.password ? 'password' : 'access_token'
  form.homeserver = String(conf.homeserver ?? '')
  form.userId = String(conf.user_id ?? '')
  form.deviceName = String(conf.device_display_name ?? '')
  form.ownership = String(conf.ownership_mode ?? (conf.password ? 'moltis_owned' : 'user_managed'))
  form.otpSelfApproval = conf.otp_self_approval !== false
  form.otpCooldown = String(conf.otp_cooldown_secs ?? 300)
  form.roomPolicy = String(conf.room_policy ?? 'allowlist')
  form.autoJoin = String(conf.auto_join ?? 'always')
  form.signalAccount = String(conf.account ?? '')
  form.signalHttp = String(conf.http_url ?? 'http://127.0.0.1:8080')
  form.groupPolicy = String(conf.group_policy ?? 'disabled')
  form.relays = (conf.relays ?? []).join(', ')
  advanced.value = ''
  error.value = ''
}

function list(text: string) { return text.split(',').map((s) => s.trim()).filter(Boolean) }

function buildConfig(): ChannelConfig {
  const c = props.channel!
  const conf = c.config ?? {}
  const next: ChannelConfig = { dm_policy: form.dm, allowlist: list(form.allowlist), operators: list(form.operators) }
  if (isMatrix.value) {
    Object.assign(next, {
      user_allowlist: list(form.allowlist),
      room_policy: form.roomPolicy,
      auto_join: form.autoJoin,
      room_allowlist: list(form.roomAllowlist),
      otp_self_approval: form.otpSelfApproval,
      otp_cooldown_secs: Math.max(1, parseInt(form.otpCooldown, 10) || 300),
    })
  }
  if (isNostr.value) Object.assign(next, { allowed_pubkeys: list(form.allowlist), otp_self_approval: conf.otp_self_approval !== false, otp_cooldown_secs: conf.otp_cooldown_secs ?? 300 })
  if (isSignal.value) {
    Object.assign(next, {
      group_policy: form.groupPolicy, group_allowlist: list(form.roomAllowlist),
      otp_self_approval: conf.otp_self_approval !== false, otp_cooldown_secs: conf.otp_cooldown_secs ?? 300,
      ignore_stories: conf.ignore_stories !== false, text_chunk_limit: conf.text_chunk_limit || 4000,
    })
    if (conf.account_uuid) next.account_uuid = conf.account_uuid as string
  }
  if (!['whatsapp', 'nostr'].includes(type.value)) next.mention_mode = form.mention
  if (wordMentionSupported.value && form.mention === 'word') {
    next.mention_word = form.mentionWord.trim()
    next.mention_match = form.mentionMatch === 'contains' ? 'contains' : 'start'
  }
  if (isDiscord.value) Object.assign(next, { channel_name_patterns: list(form.patterns), category_allowlist: list(form.categories) })
  if (isSlack.value) {
    Object.assign(next, {
      api_base_url: form.apiBaseUrl.trim() || 'https://slack.com/api',
      stream_mode: form.streamMode,
      thread_replies: form.streamMode === 'native' ? true : conf.thread_replies !== false,
      ack_reactions: form.ackReactions, reaction_triggers: form.reactionTriggers, rich_blocks: form.richBlocks,
    })
  }
  // Credentials: blank keeps what is stored (except matrix mode switches).
  if (isTeams.value) {
    next.app_id = (conf.app_id as string) || c.account_id
    next.app_password = form.credential || (conf.app_password as string) || ''
    if (form.webhookSecret.trim()) next.webhook_secret = form.webhookSecret.trim()
  } else if (isDiscord.value) next.token = form.credential || (conf.token as string) || ''
  else if (isNostr.value) {
    next.secret_key = form.credential || (conf.secret_key as string) || ''
    next.relays = list(form.relays)
  } else if (isSignal.value) {
    next.account = form.signalAccount.trim()
    next.http_url = form.signalHttp.trim() || 'http://127.0.0.1:8080'
  } else if (isMatrix.value) {
    next.homeserver = form.homeserver.trim() || String(conf.homeserver ?? '')
    next.user_id = form.userId.trim() || String(conf.user_id ?? '')
    next.device_display_name = form.deviceName.trim() || null
    next.ownership_mode = form.matrixAuth === 'password' ? form.ownership : 'user_managed'
    if (form.matrixAuth === 'password') { next.password = form.credential || (conf.password as string) || ''; next.access_token = '' }
    else { next.access_token = form.credential || (conf.access_token as string) || ''; next.password = null }
  }
  if (isTeams.value) {
    next.stream_mode = form.streamMode
    next.reply_style = form.replyStyle
    next.welcome_card = form.welcomeCard
    if (form.botName.trim()) next.bot_name = form.botName.trim()
  }
  if (advanced.value.trim()) Object.assign(next, JSON.parse(advanced.value))
  return next
}

async function save() {
  if (!props.channel) return
  error.value = ''
  if (isMatrix.value && form.matrixAuth === 'password' && !form.credential && !cfg.value.password) {
    error.value = 'Enter the account password to switch to password auth.'
    return
  }
  saving.value = true
  try {
    const next = buildConfig()
    if (isSlack.value && next.stream_mode === 'native') { next.thread_replies = true; next.rich_blocks = false }
    await update(props.channel.type, props.channel.account_id, next)
    toast.success('Channel updated')
    open.value = false
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    saving.value = false
  }
}

const currentConfigJson = computed(() => JSON.stringify(cfg.value, null, 2))
const otpMode = computed({ get: () => (form.otpSelfApproval ? 'on' : 'off'), set: (v: string) => { form.otpSelfApproval = v === 'on' } })
</script>

<template>
  <UiSheet v-model:open="open" :title="`Settings · ${meta.label}`" :description="channel?.name || channel?.account_id">
    <form id="channel-edit-form" class="flex flex-col gap-4" @submit.prevent="save">
      <UiField label="Account ID">
        <UiInput :model-value="channel?.account_id ?? ''" disabled />
      </UiField>

      <template v-if="needsCredential && !isSignal">
        <UiField v-if="isMatrix" label="Sign in with">
          <UiSegmented v-model="form.matrixAuth" :options="[{ value: 'access_token', label: 'Access token' }, { value: 'password', label: 'Password' }]" block />
        </UiField>
        <UiField :label="credentialLabel" hint="Leave blank to keep the stored value.">
          <UiInput v-model="form.credential" type="password" autocomplete="new-password" />
        </UiField>
      </template>

      <template v-if="isTeams">
        <UiField label="Webhook secret">
          <UiInput v-model="form.webhookSecret" />
        </UiField>
        <UiField label="Streaming">
          <UiSelect v-model="form.streamMode" :options="[{ value: 'edit_in_place', label: 'Edit in place (live)' }, { value: 'off', label: 'Send once complete' }]" />
        </UiField>
        <UiField label="Replies">
          <UiSelect v-model="form.replyStyle" :options="[{ value: 'top_level', label: 'Top-level message' }, { value: 'thread', label: 'Reply in thread' }]" />
        </UiField>
        <UiField label="Bot name (welcome card)">
          <UiInput v-model="form.botName" placeholder="Moltis" />
        </UiField>
        <UiSwitch v-model="form.welcomeCard" label="Welcome card" description="Show a short introduction in new conversations." />
      </template>

      <template v-if="isDiscord">
        <UiField label="Channel name patterns" hint="Glob patterns (e.g. ticket-*); matched channels don’t need @mention.">
          <UiInput v-model="form.patterns" placeholder="ticket-*, support-*" />
        </UiField>
        <UiField label="Category IDs" hint="Only respond in channels under these Discord categories.">
          <UiInput v-model="form.categories" />
        </UiField>
      </template>

      <template v-if="isSlack">
        <UiField label="API base URL">
          <UiInput v-model="form.apiBaseUrl" placeholder="https://slack.com/api" />
        </UiField>
        <UiField label="Response streaming">
          <UiSelect v-model="form.streamMode" :options="[{ value: 'edit_in_place', label: 'Edit-in-place text' }, { value: 'native', label: 'Slack live text and tool cards' }, { value: 'off', label: 'Send once complete' }]" />
        </UiField>
        <UiSwitch v-model="form.ackReactions" label="Acknowledge with reactions" description="👀 on receipt, then ✅ or ❌ when done." />
        <UiSwitch v-model="form.reactionTriggers" label="Reaction triggers" description="Let reactions drive the bot (emoji list via advanced config)." />
        <UiSwitch v-model="form.richBlocks" label="Rich Block Kit replies" description="Headings, dividers and code blocks instead of plain text." />
      </template>

      <template v-if="isMatrix">
        <UiField label="Homeserver">
          <UiInput v-model="form.homeserver" />
        </UiField>
        <UiField label="Matrix user ID">
          <UiInput v-model="form.userId" placeholder="@bot:matrix.org" />
        </UiField>
        <UiField label="Device name (optional)">
          <UiInput v-model="form.deviceName" />
        </UiField>
        <UiField v-if="form.matrixAuth === 'password'" label="Account ownership" hint="Moltis-managed bootstraps cross-signing so it can verify its own device.">
          <UiSegmented v-model="form.ownership" :options="[{ value: 'moltis_owned', label: 'Moltis-managed' }, { value: 'user_managed', label: 'I manage it' }]" block />
        </UiField>
        <UiField label="Room policy">
          <UiSelect v-model="form.roomPolicy" :options="[{ value: 'allowlist', label: 'Room allowlist only' }, { value: 'open', label: 'Open — any joined room' }, { value: 'disabled', label: 'Disabled' }]" />
        </UiField>
        <UiField label="Invitations">
          <UiSelect v-model="form.autoJoin" :options="[{ value: 'always', label: 'Always join' }, { value: 'allowlist', label: 'Only allowlisted inviters' }, { value: 'off', label: 'Never auto-join' }]" />
        </UiField>
        <UiField label="Unknown DMs">
          <UiSelect v-model="otpMode" :options="[{ value: 'on', label: 'PIN challenge (recommended)' }, { value: 'off', label: 'Reject without a PIN' }]" />
        </UiField>
        <UiField label="PIN cooldown (seconds)">
          <UiInput v-model="form.otpCooldown" type="number" min="1" />
        </UiField>
        <UiField label="Room allowlist" hint="Comma-separated room IDs or aliases.">
          <UiInput v-model="form.roomAllowlist" />
        </UiField>
      </template>

      <template v-if="isSignal">
        <UiField label="Phone number">
          <UiInput v-model="form.signalAccount" placeholder="+15551234567" />
        </UiField>
        <UiField label="signal-cli daemon">
          <UiInput v-model="form.signalHttp" placeholder="http://127.0.0.1:8080" />
        </UiField>
        <UiField label="Group policy">
          <UiSelect v-model="form.groupPolicy" :options="[{ value: 'disabled', label: 'Disabled' }, { value: 'allowlist', label: 'Allowlist only' }, { value: 'open', label: 'Open' }]" />
        </UiField>
        <UiField label="Group allowlist">
          <UiInput v-model="form.roomAllowlist" />
        </UiField>
      </template>

      <template v-if="isNostr">
        <UiField label="Relays">
          <UiInput v-model="form.relays" />
        </UiField>
      </template>

      <UiField label="Direct messages">
        <UiSelect v-model="form.dm" :options="[{ value: 'allowlist', label: 'Allowlist only' }, { value: 'open', label: 'Open — anyone' }, { value: 'disabled', label: 'Disabled' }]" />
      </UiField>
      <UiField v-if="!['whatsapp', 'nostr'].includes(type)" label="Group replies">
        <UiSelect v-model="form.mention" :options="mentionOptions" />
      </UiField>
      <template v-if="wordMentionSupported && !['whatsapp', 'nostr'].includes(type) && form.mention === 'word'">
        <UiField label="Mention keyword" hint="Respond only when this word appears in the message.">
          <UiInput v-model="form.mentionWord" placeholder="moltis" />
        </UiField>
        <UiField label="Keyword match">
          <UiSelect v-model="form.mentionMatch" :options="mentionMatchOptions" />
        </UiField>
      </template>
      <UiField label="DM allowlist" hint="Comma-separated usernames or IDs.">
        <UiInput v-model="form.allowlist" />
      </UiField>
      <UiField label="Operators" hint="Comma-separated exact sender IDs allowed to use privileged commands.">
        <UiInput v-model="form.operators" placeholder="Your exact sender ID" />
      </UiField>
      <p class="-mt-2 text-[13px] leading-snug text-faint">Operators can run <code>/sh</code> and privileged tools on this machine — the same trust as giving someone your terminal.</p>

      <details class="rounded-2xl border border-line bg-surface-2/40 px-4 py-3">
        <summary class="cursor-pointer text-[13px] font-medium text-muted">Advanced config</summary>
        <div class="mt-3 flex flex-col gap-3">
          <UiField label="Stored config (read-only)">
            <UiCode :code="currentConfigJson" lang="json" max-height="14rem" wrap />
          </UiField>
          <UiField label="JSON patch" hint="Merged on top of the form before saving; channel-specific settings without fields live here.">
            <UiTextarea v-model="advanced" mono :rows="4" placeholder='{"reply_to_message": true}' />
          </UiField>
        </div>
      </details>

      <p v-if="error" class="text-[13px] text-danger">{{ error }}</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" @click="open = false">Cancel</UiButton>
      <UiButton variant="solid" type="submit" form="channel-edit-form" :loading="saving">Save changes</UiButton>
    </template>
  </UiSheet>
</template>
