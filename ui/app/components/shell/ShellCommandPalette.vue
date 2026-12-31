<script setup lang="ts">
// Global ⌘K command palette: one modal for navigation, actions and dynamic data (chats, crew,
// models, routines). Static commands live in the registry; dynamic groups are sources so they are
// only computed while the palette is open.
import type { ChatMessage } from '~/api/chat'
import { useMemory } from '~/api/memory'
import { modelLabel, useModels } from '~/api/models'
import { describeSchedule, useRoutines } from '~/api/routines'
import { sessionTitle, useSessions } from '~/api/sessions'
import { errMsg } from '~/api/shared'
import { useChatStore } from '~/stores/chat'
import ReminderSheet from '~/components/reminders/ReminderSheet.vue'
import { useCommands } from '~/composables/useCommands'
import { useCommandPalette } from '~/composables/useCommandPalette'
import { useQuickAsk } from '~/composables/useQuickAsk'
import { useNeedsInbox } from '~/composables/useNeedsInbox'
import { SHORTCUTS, shortcutLabel } from '~/composables/useShortcuts'
import { flatCommands, pushRecent, rankCommands, type CommandGroupResult, type PaletteCommand } from '~/utils/commands'
import { messageProse } from '~/utils/genui'
import { retainedHasMedia, rewindConfirmText, rewindPatch, rewindPlan, rewindPoint } from '~/utils/rewind'
import { copyTextAsCard } from '~/utils/shareCard'

const router = useRouter()
const route = useRoute()
const toast = useToast()
const conn = useConnection()
const { confirm } = useConfirm()
const { open } = useCommandPalette()
const { openQuickAsk } = useQuickAsk()
const { register, registerSource, collect, version } = useCommands()
const { openInbox } = useNeedsInbox()
const chat = useChatStore()
const sessions = useSessions()
const memory = useMemory()
const crew = useCrew()
const { choices } = useModels()
const routines = useRoutines()
const { cycle } = useTheme()
const { canInstall, install } = useInstall()
const reminderOpen = ref(false)

const chatKey = computed(() => (route.path.startsWith('/c/') ? decodeURIComponent(String(route.params.key ?? 'main')) : ''))
const onChat = computed(() => route.path.startsWith('/c/'))
const currentChatTitle = () => {
  const entry = chatKey.value ? sessions.get(chatKey.value) : null
  return entry ? sessionTitle(entry) : 'Chat'
}

// ── actions that only make sense in a chat ──
const canRewind = computed(() => {
  if (!onChat.value) return false
  const msgs = chat.messages
  let lastUser = -1
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i]!.role === 'user' && rewindPoint(msgs[i]!) !== null) { lastUser = i; break }
  }
  if (lastUser < 0) return false
  for (let i = lastUser - 1; i >= 0; i--) if (rewindPoint(msgs[i]!) !== null) return true
  return false
})

async function rewindLastExchange() {
  const key = chatKey.value
  if (!key) return
  const msgs = chat.messages
  let lastUser = -1
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i]!.role === 'user' && rewindPoint(msgs[i]!) !== null) { lastUser = i; break }
  }
  if (lastUser < 0) return
  let target: ChatMessage | undefined
  for (let i = lastUser - 1; i >= 0; i--) {
    if (rewindPoint(msgs[i]!) !== null) { target = msgs[i]; break }
  }
  if (!target) return
  const old = sessions.get(key) ?? null
  const localTotal = msgs.reduce((n, m) => Math.max(n, (m.historyIndex ?? -1) + 1), 0)
  const plan = rewindPlan(target, chat.view.total ?? old?.messageCount ?? (localTotal || null))
  if (!plan) return
  const busy = chat.statusOf(key).replying
  const media = target.historyIndex === undefined ? false : retainedHasMedia(msgs, target.historyIndex)
  if (!await confirm({
    title: 'Rewind to the previous exchange?',
    text: rewindConfirmText(plan.dropped, { busy, media }),
    confirmLabel: busy ? 'Stop & rewind' : 'Rewind',
    danger: true,
  })) return
  const label = old?.label?.trim() || currentChatTitle()
  const newKey = await chat.rewindTo(target, label)
  let patched = false
  try {
    await sessions.patch(newKey, rewindPatch(old, label))
    patched = true
  } catch (e) {
    toast.error("Rewound, but settings didn't carry over", `The old chat was kept. ${errMsg(e)}`)
  }
  let deleted = false
  let deleteError = ''
  if (patched) {
    try {
      await sessions.remove(key)
      deleted = true
    } catch (e) {
      deleteError = errMsg(e)
    }
  }
  await sessions.refresh({ silent: true })
  await router.replace(`/c/${encodeURIComponent(newKey)}`)
  nextTick(() => window.dispatchEvent(new CustomEvent('moltis:focus-composer')))
  if (deleted) toast.success('Rewound', `${plan.dropped} later message${plan.dropped === 1 ? '' : 's'} deleted.`)
  else if (patched) toast.error("The old chat couldn't be deleted", `${deleteError}. Both chats are still available; your rewound copy is open.`)
}

async function shareCurrent() {
  const key = chatKey.value
  if (!key) return
  const res = await sessions.share(key, 'public')
  if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: currentChatTitle(), url: res.url }).catch(() => {})
  else {
    await navigator.clipboard?.writeText(res.url)
    toast.success('Link copied', 'Anyone with the link can read this chat.')
  }
}

function lastReplyText() {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const m = chat.messages[i]!
    if (m.role !== 'assistant' || m.streaming) continue
    const text = messageProse(m.text || '').trim()
    if (text) return text
  }
  return ''
}

async function saveLastReplyToMemory() {
  const fact = lastReplyText()
  if (!fact) return
  try {
    const entry = await memory.addTimelineEntry({ text: fact, chat: { key: chatKey.value, title: currentChatTitle() }, at: Date.now() })
    toast.push({
      title: 'Saved to memory',
      text: fact.length > 90 ? `${fact.slice(0, 89)}…` : fact,
      tone: 'success',
      duration: 8000,
      action: {
        label: 'Undo',
        onSelect: () => {
          void memory.removeTimelineEntry(entry.id)
            .then(() => toast.success('Removed from memory'))
            .catch((e) => toast.error("Couldn't undo that", errMsg(e)))
        },
      },
      link: { label: 'View memory', to: '/memory' },
    })
  } catch (e) {
    toast.error("Couldn't save to memory", errMsg(e))
  }
}

async function copyLastReplyAsCard() {
  const body = lastReplyText()
  if (!body) return
  try {
    const outcome = await copyTextAsCard(body, { title: currentChatTitle(), subtitle: conn.identity.name || 'Moltis' })
    if (outcome === 'copied') toast.success('Card copied', 'Pasted as an image.')
    else toast.success('Card downloaded', 'Clipboard images are unavailable here, so it was saved as a PNG.')
  } catch (e) {
    toast.error("Couldn't make a card", errMsg(e))
  }
}

function exportCurrentPdf() {
  if (!chatKey.value) return
  void router.push({ path: `/export/${encodeURIComponent(chatKey.value)}`, query: { print: '1' } })
}

async function splitCurrent() {
  const key = chatKey.value
  if (!key) return
  const newKey = await sessions.fork(key, { label: `${currentChatTitle().slice(0, 50)} (split)` })
  toast.success('Split into a new chat', 'This chat stays as it is; the new chat is open now.')
  await router.push(`/c/${encodeURIComponent(newKey)}`)
}

async function switchAgent(id: string) {
  if (!onChat.value) {
    await router.push({ path: '/', query: { agent: id } })
    return
  }
  if (await crew.switchSession(chatKey.value, id)) toast.success('Who answers updated')
}

async function switchModel(id: string) {
  await chat.setModel(id, chatKey.value)
  toast.success('Model switched', modelLabel(choices.value.find((m) => m.id === id) ?? { id }))
}

function startTalking() {
  const session = chatKey.value || chat.activeKey || 'main'
  void router.push({ path: '/voice', query: { session } })
}

async function installApp() {
  if (canInstall.value) {
    await install()
    return
  }
  toast.info('Install Moltis', 'Use your browser menu → Install app (or Share → Add to Home Screen on iOS).')
}

// ── static commands ──
const settingsPages = [
  { to: '/settings/profile', label: 'Profile', hint: 'Your name, avatar and identity', icon: 'lucide:user-round', group: 'Personalization', keywords: ['account'] },
  { to: '/settings/appearance', label: 'Appearance', hint: 'Theme, motion and rich replies', icon: 'lucide:palette', group: 'Personalization', keywords: ['theme', 'dark', 'light'] },
  { to: '/settings/voice', label: 'Voice', hint: 'Speech, voices and talking mode', icon: 'lucide:mic', group: 'Personalization', keywords: ['tts', 'stt', 'speak'] },
  { to: '/settings/notifications', label: 'Notifications', hint: 'Push notifications and alerts', icon: 'lucide:bell', group: 'Personalization', keywords: ['push'] },
  { to: '/settings/security', label: 'Authentication', hint: 'Password, passkeys and sessions', icon: 'lucide:key-round', group: 'Security', keywords: ['login', 'password'] },
  { to: '/settings/vault', label: 'Encryption', hint: 'Encrypt secrets and credentials', icon: 'lucide:lock', group: 'Security', keywords: ['vault', 'secrets'] },
  { to: '/settings/sandbox', label: 'Tools & sandbox', hint: 'Tool permissions and sandboxing', icon: 'lucide:box', group: 'Security', keywords: ['sandbox', 'tools'] },
  { to: '/settings/data', label: 'Backup & restore', hint: 'Export and restore your data', icon: 'lucide:database', group: 'Security', keywords: ['export', 'backup'] },
  { to: '/settings/browser', label: 'Browser', hint: 'Browser handoff and control', icon: 'lucide:globe', group: 'Advanced', keywords: ['browser'] },
  { to: '/settings/plugins', label: 'Plugins & add-ons', hint: 'Extend your assistant', icon: 'lucide:puzzle', group: 'Advanced', keywords: ['plugins', 'addons'] },
  { to: '/settings/ssh', label: 'SSH', hint: 'SSH keys and hosts', icon: 'lucide:terminal', group: 'Advanced', keywords: ['ssh', 'keys'] },
  { to: '/settings/remote', label: 'Remote access', hint: 'Reach Moltis from other devices', icon: 'lucide:globe', group: 'Advanced', keywords: ['remote', 'network'] },
  { to: '/settings/config', label: 'Configuration', hint: 'Raw configuration and environment', icon: 'lucide:file-cog', group: 'Advanced', keywords: ['config', 'env'] },
  { to: '/settings/instrumentation', label: 'Instrumentation', hint: 'Tracing and metrics', icon: 'lucide:activity', group: 'Advanced', keywords: ['metrics', 'traces'] },
  { to: '/settings/files', label: 'Files', hint: 'Workspace files', icon: 'lucide:folder', group: 'Advanced', keywords: ['files'] },
  { to: '/settings/import', label: 'Imports', hint: 'Bring data in', icon: 'lucide:download', group: 'Advanced', keywords: ['import'] },
  { to: '/settings/about', label: 'About', hint: 'Version, updates and stats', icon: 'lucide:info', group: 'Advanced', keywords: ['version', 'update'] },
]

const pages = [
  { to: '/agents', label: 'Crew', hint: 'Personas, tools and teams', icon: 'lucide:users-round', keywords: ['agents', 'assistants', 'team'] },
  { to: '/memory', label: 'Memory', hint: 'What your assistant remembers', icon: 'lucide:brain', keywords: ['remember', 'memory.md'] },
  { to: '/projects', label: 'Projects', hint: 'Group chats and files by project', icon: 'lucide:folder-kanban', keywords: ['workspace', 'folders'] },
  { to: '/routines', label: 'Routines', hint: 'Scheduled tasks and heartbeats', icon: 'lucide:alarm-clock', keywords: ['cron', 'schedule', 'reminders'] },
  { to: '/skills', label: 'Skills', hint: 'Things your assistant knows how to do', icon: 'lucide:sparkles', keywords: ['abilities', 'install'] },
  { to: '/models', label: 'Models & providers', hint: 'AI providers and the models you can use', icon: 'lucide:cpu', keywords: ['provider', 'llm'] },
  { to: '/channels', label: 'Channels', hint: 'Telegram, Discord, WhatsApp and more', icon: 'lucide:messages-square', keywords: ['telegram', 'discord', 'whatsapp'] },
  { to: '/tools', label: 'Tools & MCP', hint: 'Connected apps and MCP servers', icon: 'lucide:plug-zap', keywords: ['mcp', 'connectors'] },
  { to: '/advanced', label: 'Advanced tools', hint: 'Logs, usage, hooks, nodes, terminal', icon: 'lucide:wrench', keywords: ['logs', 'usage', 'terminal', 'hooks'] },
  { to: '/settings/profile', label: 'Settings', hint: 'Profile, appearance, security and more', icon: 'lucide:settings-2', keywords: ['preferences', 'config'] },
]

const builtins: PaletteCommand[] = [
  {
    id: 'action:new-chat',
    title: 'New chat',
    subtitle: 'Start a fresh conversation',
    group: 'Actions',
    icon: 'lucide:square-pen',
    shortcut: shortcutLabel(SHORTCUTS.newChat),
    keywords: ['new', 'chat', 'compose', 'create'],
    run: async () => {
      await router.push('/')
      nextTick(() => window.dispatchEvent(new CustomEvent('moltis:focus-composer')))
    },
  },
  {
    id: 'action:quick-ask',
    title: 'Quick ask',
    subtitle: 'Ask a fast side question without interrupting this chat',
    group: 'Actions',
    icon: 'lucide:sparkles',
    shortcut: shortcutLabel(SHORTCUTS.quickAsk),
    keywords: ['quick', 'ask', 'side', 'question', 'ephemeral', 'btw'],
    run: () => { openQuickAsk() },
  },
  {
    id: 'action:create-reminder',
    title: 'Create reminder',
    subtitle: 'Get a one-time nudge in this chat',
    group: 'Actions',
    icon: 'lucide:bell-ring',
    keywords: ['remind', 'reminder', 'nudge', 'alarm', 'later'],
    run: () => { reminderOpen.value = true },
  },
  {
    id: 'action:needs-you',
    title: 'Needs you',
    subtitle: 'Approvals, failed routines, handoffs and cards waiting',
    group: 'Actions',
    icon: 'lucide:inbox',
    keywords: ['inbox', 'approvals', 'waiting', 'attention', 'handoff', 'failed'],
    run: () => { openInbox() },
  },
  {
    id: 'action:setup',
    title: 'Run setup again',
    subtitle: 'Reopen the welcome questions and briefing setup',
    group: 'Actions',
    icon: 'lucide:sparkles',
    keywords: ['onboarding', 'welcome', 'setup', 'briefing', 'get started'],
    run: () => { void router.push('/welcome') },
  },
  {
    id: 'action:toggle-theme',
    title: 'Toggle theme',
    subtitle: 'Switch between dark, light and system',
    group: 'Actions',
    icon: 'lucide:sun-moon',
    keywords: ['dark', 'light', 'appearance', 'color'],
    run: () => { cycle() },
  },
  {
    id: 'action:talking',
    title: 'Start Talking mode',
    subtitle: 'Talk with your voice instead of typing',
    group: 'Actions',
    icon: 'lucide:audio-lines',
    keywords: ['voice', 'talk', 'speak', 'live'],
    run: startTalking,
  },
  {
    id: 'action:install',
    title: 'Install app',
    subtitle: 'Add Moltis to your home screen',
    group: 'Actions',
    icon: 'lucide:download',
    keywords: ['pwa', 'install', 'home screen'],
    run: installApp,
  },
  ...pages.map((page): PaletteCommand => ({
    id: `page:${page.to}`,
    title: page.label,
    subtitle: page.hint,
    group: 'Pages',
    icon: page.icon,
    keywords: page.keywords,
    run: () => { void router.push(page.to) },
  })),
  ...settingsPages.map((page): PaletteCommand => ({
    id: `settings:${page.to}`,
    title: page.label,
    subtitle: page.hint,
    group: 'Settings',
    icon: page.icon,
    keywords: ['settings', page.group.toLowerCase(), ...page.keywords],
    run: () => { void router.push(page.to) },
  })),
]

register(builtins)

// ── dynamic sources (only evaluated while open) ──
registerSource({
  id: 'quick-ask-query',
  get: (query) => {
    const q = query.trim()
    if (q.length <= 3) return []
    return [{
      id: 'quick-ask:query',
      title: `Ask: ${q}`,
      subtitle: 'Open Quick ask with this question',
      group: 'Actions',
      icon: 'lucide:sparkles',
      keywords: [q, 'quick', 'ask'],
      run: () => { openQuickAsk(q) },
    }]
  },
})

registerSource({
  id: 'chat-actions',
  get: () => {
    if (!onChat.value) return []
    const actions: PaletteCommand[] = [
      {
        id: 'action:toggle-panel',
        title: 'Toggle side panel',
        subtitle: 'Show or hide Canvas',
        group: 'Actions',
        icon: 'lucide:panel-right',
        keywords: ['canvas', 'side panel', 'dock', 'panel'],
        run: () => { window.dispatchEvent(new CustomEvent('moltis:toggle-canvas')) },
      },
      {
        id: 'action:share-chat',
        title: 'Share this chat',
        subtitle: 'Copy a public link',
        group: 'Actions',
        icon: 'lucide:share',
        keywords: ['share', 'link', 'public'],
        run: shareCurrent,
      },
      {
        id: 'action:split-chat',
        title: 'Split this chat',
        subtitle: 'Continue in a new chat, keep this one unchanged',
        group: 'Actions',
        icon: 'lucide:split',
        keywords: ['split', 'fork', 'branch', 'duplicate'],
        run: splitCurrent,
      },
    ]
    if (canRewind.value) {
      actions.push({
        id: 'action:rewind-chat',
        title: 'Rewind last exchange',
        subtitle: 'Remove the latest message and reply',
        group: 'Actions',
        icon: 'lucide:undo-2',
        keywords: ['rewind', 'undo', 'remove', 'last'],
        run: rewindLastExchange,
      })
    }
    actions.push({
      id: 'action:export-pdf',
      title: 'Export as PDF',
      subtitle: 'Open a printable copy of this chat',
      group: 'Actions',
      icon: 'lucide:printer',
      keywords: ['pdf', 'print', 'export', 'download'],
      run: exportCurrentPdf,
    })
    if (lastReplyText()) {
      actions.push(
        {
          id: 'action:save-reply-memory',
          title: 'Save last reply to memory',
          subtitle: 'Add the latest answer to your memory timeline',
          group: 'Actions',
          icon: 'lucide:brain',
          keywords: ['memory', 'remember', 'save', 'reply', 'last'],
          run: saveLastReplyToMemory,
        },
        {
          id: 'action:copy-card',
          title: 'Copy as card',
          subtitle: 'Turn the latest reply into a shareable image',
          group: 'Actions',
          icon: 'lucide:image',
          keywords: ['card', 'image', 'png', 'share', 'copy', 'reply'],
          run: copyLastReplyAsCard,
        },
      )
    }
    return actions
  },
})

registerSource({
  id: 'sessions',
  get: async (query) => {
    const q = query.trim()
    const out: PaletteCommand[] = []
    const seen = new Set<string>()
    const add = (key: string, title: string, subtitle: string | undefined, icon: string, extraKeywords: string[] = []) => {
      if (seen.has(key)) return
      seen.add(key)
      out.push({
        id: `chat:${key}`,
        title: title || 'Chat',
        subtitle,
        group: 'Chats',
        icon,
        keywords: [key, ...extraKeywords],
        run: () => { void router.push(`/c/${encodeURIComponent(key)}`) },
      })
    }
    const live = sessions.sessions.value.filter((s) => !s.archived)
    if (!q) {
      for (const s of live.slice(0, 8)) {
        add(s.key, s.title || sessionTitle(s), s.preview || (s.kind === 'main' ? 'Launchpad' : undefined), s.kind === 'main' ? 'lucide:home' : 'lucide:message-circle')
      }
      return out
    }
    for (const s of live.slice(0, 40)) {
      add(s.key, s.title || sessionTitle(s), s.preview || undefined, s.kind === 'main' ? 'lucide:home' : 'lucide:message-circle')
    }
    if (q.length >= 2) {
      try {
        const hits = await sessions.search(q, { includeArchived: true, limit: 20 })
        for (const hit of hits) {
          const entry = sessions.get(hit.sessionKey)
          const title = hit.label || (entry ? sessionTitle(entry) : '') || hit.sessionKey
          add(hit.sessionKey, title, hit.snippet || entry?.preview || undefined, 'lucide:search', [q])
        }
      } catch { /* local fuzzy matches still work */ }
    }
    return out
  },
})

registerSource({
  id: 'crew',
  get: () => crew.all.value.map((member) => ({
    id: `agent:${member.id}`,
    title: onChat.value ? `Switch to ${member.name}` : `Chat with ${member.name}`,
    subtitle: member.role || (member.team ? 'Team' : member.isDefault ? 'Default assistant' : 'Crew member'),
    group: 'Crew',
    icon: 'lucide:users-round',
    keywords: [member.id, member.name, 'agent', 'crew', 'assistant', ...(member.role ? [member.role] : [])],
    run: () => switchAgent(member.id),
  })),
})

registerSource({
  id: 'models',
  get: () => (onChat.value
    ? choices.value.map((m) => ({
      id: `model:${m.id}`,
      title: `Use ${modelLabel(m)}`,
      subtitle: [m.provider, m.supportsReasoning ? 'thinks' : '', m.supportsVision ? 'sees images' : ''].filter(Boolean).join(' · '),
      group: 'Models',
      icon: 'lucide:cpu',
      keywords: [m.id, m.provider, 'model', 'switch'],
      run: () => switchModel(m.id),
    }))
    : []),
})

registerSource({
  id: 'routines',
  get: () => routines.jobs.value.map((job) => ({
    id: `routine:${job.id}`,
    title: `Run routine: ${job.name}`,
    subtitle: `Now${job.schedule ? ` · ${describeSchedule(job.schedule)}` : ''}`,
    group: 'Routines',
    icon: 'lucide:play',
    keywords: [job.id, job.name, 'routine', 'run', 'now'],
    run: async () => {
      await routines.runNow(job.id)
      toast.success('Routine started', job.name)
    },
  })),
})

// ── state, collection and keyboard nav ──
const query = ref('')
const groups = shallowRef<CommandGroupResult[]>([])
const loading = ref(false)
const activeIndex = ref(0)
const recent = useLocalStorage<string[]>('moltis-palette-recent', [])
const listEl = useTemplateRef<HTMLElement>('listEl')

const flat = computed(() => flatCommands(groups.value))
const indexById = computed(() => {
  const map = new Map<string, number>()
  flat.value.forEach((cmd, i) => map.set(cmd.id, i))
  return map
})
const activeId = computed(() => flat.value[activeIndex.value]?.id)

let seq = 0
let timer: ReturnType<typeof setTimeout> | null = null

async function refresh() {
  if (!open.value) return
  const mine = ++seq
  if (!groups.value.length) loading.value = true
  try {
    const all = await collect(query.value)
    if (mine !== seq) return
    groups.value = rankCommands(all, query.value, recent.value)
  } finally {
    if (mine === seq) loading.value = false
  }
}

function scheduleRefresh(delay = 140) {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void refresh()
  }, delay)
}

watch(query, () => {
  activeIndex.value = 0
  if (open.value) scheduleRefresh()
})

watch(open, (isOpen) => {
  if (isOpen) {
    query.value = ''
    activeIndex.value = 0
    groups.value = []
    void refresh()
  } else {
    if (timer) { clearTimeout(timer); timer = null }
    query.value = ''
    seq++
  }
}, { immediate: true })

watch(version, () => { if (open.value) void refresh() })
// Dynamic sources can finish loading after the palette opens (crew, models, routines, sessions).
watch([sessions.sessions, crew.all, choices, routines.jobs], () => { if (open.value) scheduleRefresh(80) })

watch(() => flat.value.length, (len) => {
  if (activeIndex.value >= len) activeIndex.value = Math.max(0, len - 1)
})

watch(activeIndex, async () => {
  await nextTick()
  listEl.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
})

useEventListener(window, 'moltis:open-palette', () => { open.value = true })
watch(() => route.fullPath, () => { if (open.value) open.value = false })
onScopeDispose(() => { if (timer) clearTimeout(timer) })

function close() {
  open.value = false
}

function move(delta: number) {
  const len = flat.value.length
  if (!len) return
  activeIndex.value = (activeIndex.value + delta + len) % len
}

function onKeydown(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
  else if (e.key === 'Home') { e.preventDefault(); activeIndex.value = 0 }
  else if (e.key === 'End') { e.preventDefault(); activeIndex.value = Math.max(0, flat.value.length - 1) }
  else if (e.key === 'Enter') {
    e.preventDefault()
    const cmd = flat.value[activeIndex.value]
    if (cmd) void run(cmd)
  }
}

async function run(cmd: PaletteCommand) {
  recent.value = pushRecent(recent.value, cmd.id)
  close()
  try {
    await cmd.run()
  } catch (e) {
    toast.error('Command failed', errMsg(e))
  }
}
</script>

<template>
  <UiOverlay :open="open" :z="70" @close="close">
    <div class="flex h-full items-stretch justify-center sm:items-start sm:px-4 sm:pt-[12vh]">
      <Transition name="dialog">
        <section
          v-if="open"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          class="pointer-events-auto flex h-full w-full flex-col overflow-hidden bg-surface sm:h-auto sm:max-h-[70dvh] sm:max-w-xl sm:rounded-2xl sm:shadow-lift"
        >
          <div class="shrink-0 pt-safe sm:pt-0">
            <div class="flex h-14 items-center gap-2.5 px-4">
              <Icon name="lucide:search" class="size-[18px] shrink-0 text-faint" aria-hidden="true" />
              <input
                v-model="query"
                type="text"
                role="combobox"
                aria-label="Search commands"
                aria-autocomplete="list"
                aria-expanded="true"
                aria-controls="palette-listbox"
                :aria-activedescendant="activeId ? `palette-opt-${activeId}` : undefined"
                placeholder="Search commands, chats, settings…"
                autocomplete="off"
                spellcheck="false"
                autofocus
                class="h-full min-w-0 flex-1 bg-transparent text-[16px] text-fg placeholder:text-faint focus:outline-none"
                @keydown="onKeydown"
              >
              <UiKbd class="hidden shrink-0 sm:inline-flex">{{ shortcutLabel(SHORTCUTS.search) }}</UiKbd>
              <UiIconButton icon="lucide:x" label="Close command palette" size="sm" @click="close" />
            </div>
          </div>

          <div
            id="palette-listbox"
            ref="listEl"
            role="listbox"
            aria-label="Commands"
            class="scroll-y min-h-0 flex-1 overflow-y-auto px-2 py-2"
          >
            <div v-if="loading && !groups.length" class="flex flex-col gap-2 px-2 py-2">
              <UiSkeleton v-for="i in 4" :key="i" class="h-10" />
            </div>
            <template v-for="(group, gi) in groups" :key="group.group">
              <div role="group" :aria-labelledby="`palette-group-${gi}`" class="mb-1">
                <div :id="`palette-group-${gi}`" class="px-3 pt-2 pb-1 text-[12px] font-medium text-faint">
                  {{ group.group }}
                </div>
                <button
                  v-for="cmd in group.items"
                  :id="`palette-opt-${cmd.id}`"
                  :key="cmd.id"
                  type="button"
                  role="option"
                  :aria-selected="indexById.get(cmd.id) === activeIndex"
                  tabindex="-1"
                  :class="[
                    'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                    indexById.get(cmd.id) === activeIndex ? 'bg-surface-2' : 'hover:bg-surface-2/60',
                  ]"
                  @click="run(cmd)"
                  @mousemove="activeIndex = indexById.get(cmd.id) ?? activeIndex"
                >
                  <span class="grid size-8 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted">
                    <Icon :name="cmd.icon || 'lucide:command'" class="size-4" aria-hidden="true" />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-[14px] font-medium text-fg">{{ cmd.title }}</span>
                    <span v-if="cmd.subtitle" class="block truncate text-[12px] text-faint">{{ cmd.subtitle }}</span>
                  </span>
                  <UiKbd v-if="cmd.shortcut" class="hidden shrink-0 sm:inline-flex">{{ cmd.shortcut }}</UiKbd>
                  <Icon
                    v-if="indexById.get(cmd.id) === activeIndex"
                    name="lucide:corner-down-left"
                    class="hidden size-4 shrink-0 text-faint sm:block"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </template>
            <UiEmpty
              v-if="!loading && !groups.length"
              compact
              icon="lucide:search-x"
              title="Nothing matches"
              text="Try another word or action."
            />
          </div>

          <footer class="hidden shrink-0 items-center gap-3 bg-surface-2/40 px-4 py-2 text-[11px] text-faint sm:flex">
            <span class="flex items-center gap-1"><UiKbd>↑</UiKbd><UiKbd>↓</UiKbd> move</span>
            <span class="flex items-center gap-1"><UiKbd>↵</UiKbd> select</span>
            <span class="flex items-center gap-1"><UiKbd>esc</UiKbd> close</span>
          </footer>
        </section>
      </Transition>
    </div>
  </UiOverlay>
  <ReminderSheet v-model:open="reminderOpen" :origin-session-key="chatKey || 'main'" />
</template>

<style scoped>
.dialog-enter-active { transition: transform 0.3s var(--ease-out), opacity 0.18s var(--ease-out); }
.dialog-leave-active { transition: transform 0.16s var(--ease-out), opacity 0.12s var(--ease-out); }
.dialog-enter-from, .dialog-leave-to { opacity: 0; transform: translateY(12px) scale(0.98); }
</style>
