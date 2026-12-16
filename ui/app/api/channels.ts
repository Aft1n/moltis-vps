// Channels domain: messaging integrations (Telegram, Discord, Slack, WhatsApp, Matrix, Teams, Nostr, Signal).
// Server RPCs: channels.status/add/update/remove/retry_ownership/oauth_start/senders.list/senders.approve/senders.deny.
// Live: `channel` event (pairing QR, OTP resolved, inbound messages).
import { reactive, ref, shallowRef } from 'vue'
import { createSharedComposable, errMsg } from './shared'
import { useMoltis } from '~/composables/useMoltis'

export interface ChannelSession { key: string; label?: string; active?: boolean; messageCount?: number }

export interface MatrixVerificationPrompt { other_user_id: string }

export interface MatrixStatus {
  user_id?: string
  device_id?: string
  device_display_name?: string
  ownership_mode?: string
  auth_mode?: string
  recovery_state?: string
  device_verified_by_owner?: boolean
  ownership_error?: string
  cross_signing_complete?: boolean
  verification_state?: string
  pending_verifications?: MatrixVerificationPrompt[]
}

export interface ChannelExtra { matrix?: MatrixStatus; qr_data?: string; qr_svg?: string }

/** Union of every channel type's config fields (server stores only what a type uses). */
export interface ChannelConfig {
  token?: string
  bot_token?: string
  app_token?: string
  app_id?: string
  app_password?: string
  signing_secret?: string
  webhook_secret?: string
  secret_key?: string
  password?: string | null
  access_token?: string
  homeserver?: string
  user_id?: string
  device_id?: string
  device_display_name?: string | null
  account?: string
  account_uuid?: string
  http_url?: string
  api_base_url?: string
  dm_policy?: string
  mention_mode?: string
  mention_word?: string
  mention_match?: string
  allowlist?: string[]
  operators?: string[]
  user_allowlist?: string[]
  room_allowlist?: string[]
  group_allowlist?: string[]
  allowed_pubkeys?: string[]
  channel_allowlist?: string[]
  channel_name_patterns?: string[]
  category_allowlist?: string[]
  relays?: string[]
  groups?: string[]
  group_mention_mode?: string
  group_message_kind?: string
  group_ack_reactions?: boolean
  room_policy?: string
  auto_join?: string
  group_policy?: string
  connection_mode?: string
  stream_mode?: string
  reply_style?: string
  welcome_card?: boolean
  bot_name?: string
  ack_reactions?: boolean
  reaction_triggers?: boolean
  rich_blocks?: boolean
  thread_replies?: boolean
  otp_self_approval?: boolean
  otp_cooldown_secs?: number
  text_chunk_limit?: number
  model?: string
  model_provider?: string
  agent_id?: string | null
  [k: string]: unknown
}

export interface Channel {
  type: string
  account_id: string
  name?: string
  details?: string
  status?: string
  config?: ChannelConfig
  sessions?: ChannelSession[]
  extra?: ChannelExtra
}

export interface SenderEntry {
  peer_id: string
  sender_name?: string
  username?: string
  message_count: number
  last_seen?: number
  allowed?: boolean
  otp_pending?: { code: string }
}

export interface ChannelEvent {
  kind: string
  account_id?: string
  channel_type?: string
  qr_data?: string
  qr_svg?: string
  reason?: string
}

export interface ChannelMeta {
  type: string
  label: string
  icon: string
  blurb: string
}

export const CHANNEL_META: ChannelMeta[] = [
  { type: 'telegram', label: 'Telegram', icon: 'lucide:send', blurb: 'Chat with your assistant from any Telegram client.' },
  { type: 'whatsapp', label: 'WhatsApp', icon: 'lucide:message-circle', blurb: 'Link a phone number by scanning a QR code.' },
  { type: 'discord', label: 'Discord', icon: 'lucide:gamepad-2', blurb: 'Add a bot to your servers or DM it directly.' },
  { type: 'slack', label: 'Slack', icon: 'lucide:hash', blurb: 'Mention the bot in channels or DM it in a workspace.' },
  { type: 'matrix', label: 'Matrix', icon: 'lucide:grid-3x3', blurb: 'Encrypted chats on Matrix homeservers.' },
  { type: 'msteams', label: 'Microsoft Teams', icon: 'lucide:briefcase', blurb: 'Azure bot inside Teams chats and channels.' },
  { type: 'nostr', label: 'Nostr', icon: 'lucide:radio', blurb: 'DMs and NIP-29 groups over relays.' },
  { type: 'signal', label: 'Signal', icon: 'lucide:shield', blurb: 'Needs a local signal-cli daemon running.' },
]

export function channelMeta(type?: string): ChannelMeta {
  return CHANNEL_META.find((c) => c.type === (type || 'telegram')) ?? CHANNEL_META[0]!
}

export function channelLabel(type?: string): string { return channelMeta(type).label }

export const DM_POLICIES = [
  { value: 'allowlist', label: 'Allowlist only' },
  { value: 'open', label: 'Open — anyone' },
  { value: 'disabled', label: 'Disabled' },
]

export const MENTION_MODES = [
  { value: 'mention', label: 'Only when @mentioned' },
  { value: 'word', label: 'Only on a keyword (v2)' },
  { value: 'always', label: 'Always respond' },
  { value: 'none', label: "Don't respond in groups" },
]

const PAIRING_KINDS: Record<string, true> = { pairing_qr_code: true, pairing_complete: true, pairing_failed: true }

export const useChannels = createSharedComposable(() => {
  const channels = ref<Channel[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const lastEvent = shallowRef<ChannelEvent | null>(null)
  /** WhatsApp pairing session driven by `channel` events. */
  const pairing = reactive<{ accountId: string | null; qrData: string | null; qrSvg: string | null; error: string | null }>({
    accountId: null, qrData: null, qrSvg: null, error: null,
  })
  const { rpc, on, onReady } = useMoltis()

  async function refresh() {
    loading.value = true
    try {
      const p = await rpc<{ channels?: Channel[] }>('channels.status', {})
      channels.value = p?.channels ?? []
      error.value = null
      if (pairing.accountId) {
        const ch = channels.value.find((c) => c.type === 'whatsapp' && c.account_id === pairing.accountId)
        if (ch?.extra?.qr_data) { pairing.qrData = ch.extra.qr_data; pairing.qrSvg = ch.extra.qr_svg ?? null }
        if (ch?.status === 'connected') pairing.accountId = null
      }
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }

  on('channel', (p: ChannelEvent) => {
    lastEvent.value = p
    if (PAIRING_KINDS[p.kind] && (!pairing.accountId || p.account_id === pairing.accountId)) {
      if (p.kind === 'pairing_qr_code') {
        pairing.qrData = p.qr_data ?? null
        pairing.qrSvg = p.qr_svg ?? null
        pairing.error = null
      } else if (p.kind === 'pairing_complete') {
        pairing.qrData = pairing.qrSvg = pairing.error = null
        pairing.accountId = null
      } else {
        pairing.error = p.reason || 'Pairing failed'
      }
    }
    if (p.kind === 'otp_resolved' || p.kind === 'pairing_complete' || p.kind === 'account_disabled' || p.kind === 'inbound_message') {
      refresh()
    }
  })
  onReady(refresh)

  function startPairing(accountId: string) {
    pairing.accountId = accountId
    pairing.qrData = pairing.qrSvg = pairing.error = null
  }

  async function add(type: string, accountId: string, config: ChannelConfig) {
    await rpc('channels.add', { type, account_id: accountId, config })
    await refresh()
  }

  async function update(type: string, accountId: string, config: ChannelConfig) {
    await rpc('channels.update', { type, account_id: accountId, config })
    await refresh()
  }

  async function remove(type: string, accountId: string) {
    await rpc('channels.remove', { type, account_id: accountId })
    await refresh()
  }

  async function retryOwnership(type: string, accountId: string) {
    await rpc('channels.retry_ownership', { type, account_id: accountId })
    await refresh()
  }

  async function listSenders(type: string, accountId: string): Promise<SenderEntry[]> {
    const p = await rpc<{ senders?: SenderEntry[] }>('channels.senders.list', { type, account_id: accountId })
    return p?.senders ?? []
  }

  async function approveSender(opts: { type: string; accountId: string; identifier: string; peerId: string; role: 'guest' | 'operator' }) {
    await rpc('channels.senders.approve', {
      type: opts.type, account_id: opts.accountId, identifier: opts.identifier, peer_id: opts.peerId, role: opts.role,
    })
    await refresh()
  }

  async function denySender(type: string, accountId: string, identifier: string) {
    await rpc('channels.senders.deny', { type, account_id: accountId, identifier })
    await refresh()
  }

  /** Matrix OIDC login: opens a URL; the channel appears once the browser flow completes. */
  async function oauthStart(opts: { accountId: string; homeserver: string; config: ChannelConfig }): Promise<string | null> {
    const redirectUri = `${location.origin}/auth/callback`
    const p = await rpc<{ auth_url?: string }>('channels.oauth_start', {
      account_id: opts.accountId, homeserver: opts.homeserver, redirect_uri: redirectUri, config: opts.config,
    })
    return p?.auth_url ?? null
  }

  return {
    channels, loading, error, lastEvent, pairing,
    refresh, startPairing, add, update, remove, retryOwnership,
    listSenders, approveSender, denySender, oauthStart,
  }
})
