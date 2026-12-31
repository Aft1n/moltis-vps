<script setup lang="ts">
import { onBeforeRouteLeave } from 'vue-router'
import { fetchHistory, type ChatMessage } from '~/api/chat'
import { useProjects } from '~/api/projects'
import { useRoutines, cronExpr, SCHEDULE_PRESETS, TIMED_PRESETS } from '~/api/routines'
import { useModels, parseModelId, withReasoning } from '~/api/models'
import { useSessions } from '~/api/sessions'
import { useMemory } from '~/api/memory'
import { errMsg } from '~/api/shared'
import { deriveActivity, deriveArtifacts } from '~/utils/activity'
import { retainedHasMedia, rewindConfirmText, rewindPatch, rewindPlan, rewindPoint, undoForkPoint } from '~/utils/rewind'
import { findUndoHistoryIndex, undoDecision } from '~/utils/undo'
import { useVariantsStore } from '~/stores/variants'
import { chatMedia, mediaList } from '~/utils/media'
import type { BrowserHandoffRequest } from '~/composables/useBrowserHandoff'
import { PORTAL_CHANNEL, useBrowserHandoff } from '~/composables/useBrowserHandoff'
import { useGenResolved } from '~/composables/useGenResolved'
import { useChatAction } from '~/composables/useChatAction'
import { promptFromQuery, stripPromptQuery } from '~/utils/chatAction'
import ReminderSheet from '~/components/reminders/ReminderSheet.vue'
import ChatCheckpointsSheet from '~/components/chat/ChatCheckpointsSheet.vue'
import { useNeedsInbox } from '~/composables/useNeedsInbox'
import { copyTextAsCard } from '~/utils/shareCard'

const route = useRoute()
const chat = useChatStore()
const conn = useConnection()
const toast = useToast()
const { confirm } = useConfirm()
const { choices } = useModels()
const sessions = useSessions()
const memory = useMemory()
const variants = useVariantsStore()
const { count: needsCount, openInbox } = useNeedsInbox()

const key = computed(() => decodeURIComponent(String(route.params.key ?? 'main')))
const session = computed(() => sessions.sessions.value.find((s) => s.key === key.value))
const title = computed(() => key.value === 'main' ? 'Launchpad' : session.value?.title || 'Chat')
useHead({ title })

let opening: Promise<void> = Promise.resolve()
let lastUndoToast: number | null = null
let undoToastTimer: ReturnType<typeof setTimeout> | null = null
watch(key, (k) => {
  void variants.load(k)
  if (lastUndoToast !== null) { toast.dismiss(lastUndoToast); lastUndoToast = null }
  if (undoToastTimer) { clearTimeout(undoToastTimer); undoToastTimer = null }
  // Always open: on a cold boot activeKey already defaults to `main`, so a guard here skipped loading it.
  opening = chat.open(k).then(() => {}, (e) => { toast.error("Couldn't open this chat", errMsg(e)) })
}, { immediate: true })

// Leaving an untouched non-Launchpad chat makes it disposable; Launchpad never is.
onBeforeRouteLeave(() => {
  if (key.value !== 'main') void sessions.purgeEmpty({ include: key.value })
})

const view = computed(() => chat.view)
const status = computed(() => chat.statusOf(key.value))
const online = useOnline()
// Revalidating only makes sense online; offline is covered by the connection banner.
const cacheStale = computed(() => online.value && (conn.stale || sessions.stale.value || view.value?.cached === true))
const agentEmoji = computed(() => (conn.identity as { emoji?: string }).emoji)
const agentName = computed(() => conn.identity.name || 'Moltis')
const empty = computed(() => view.value?.loaded && !chat.messages.length && !chat.queue.length && !status.value.thinking)

// ── composer state ──
const text = ref('')
const files = ref<{ id: string; file: File; url: string; kind: 'image' | 'file' }[]>([])
const voiceState = ref<'idle' | 'recording' | 'transcribing'>('idle')
const voiceLevel = ref(0)
const composer = useTemplateRef<{ focus: () => void }>('composer')
const list = useTemplateRef<{ toBottom: (smooth?: boolean) => void }>('list')

const parsed = computed(() => (chat.model ? parseModelId(chat.model) : null))
const modelBase = computed<string | null>({
  get: () => parsed.value?.baseId ?? null,
  set: (v) => applyModel(v, v ? (parsed.value?.effort ?? '') : ''),
})
const effort = computed<string>({
  get: () => parsed.value?.effort ?? '',
  set: (e) => applyModel(modelBase.value, e),
})
const crew = useCrew()
const { agents: roster } = crew

const mentionAgent = ref('')
const currentAgentName = computed(() => crew.byId(mentionAgent.value || crew.sessionAgentId(key.value))?.name || agentName.value)
// Bind the one-shot mention (if any) and record who answers the turn about to be sent.
async function bindAgent(): Promise<boolean> {
  const k = key.value
  const want = mentionAgent.value
  if (want && want !== crew.sessionAgentId(k) && !await crew.switchSession(k, want, { quiet: true })) return false
  crew.stamp(k, want || crew.sessionAgentId(k))
  mentionAgent.value = ''
  return true
}
const { projects, save: saveProject } = useProjects()
const routines = useRoutines()
// The chat's active mode (server prompt overlay), shown as a chip next to the title.
const chatMode = computed(() => {
  const id = session.value?.modeId ?? session.value?.mode_id
  return id ? crew.modes.value.find((m) => m.id === id) ?? { id, name: id } : null
})
const projectOf = computed(() => projects.value.find((p) => p.id === session.value?.projectId) || null)

// Assign this chat to a workspace project (or create one on the spot).
const canvasOpen = ref(false)
// Back closes the side panel first, then the chat page: same convention as every other overlay.
useBackClose(canvasOpen)
const canvasWidth = ref(384)
const dock = useTemplateRef<{ show: (question?: string) => void }>('dock')
const canvasActivity = computed(() => deriveActivity(chat.messages))
const sideArtifacts = computed(() => deriveArtifacts(chat.messages))
const sideCount = computed(() => canvasActivity.value.screenshots.length + sideArtifacts.value.length)

// ── browser handoff: overlay in this tab, plus the pop-up portal's digest ──
const handoff = useBrowserHandoff()
const genResolved = useGenResolved()
const browserOverlay = reactive({ open: false, request: null as BrowserHandoffRequest | null })
watch(() => handoff.state.nonce, () => {
  const req = handoff.state.request
  if (req?.mode === 'modal') {
    browserOverlay.request = req
    browserOverlay.open = true
  }
})
function closeBrowserOverlay() {
  browserOverlay.open = false
  handoff.state.opening = false
}
function onBrowserOverlayDone(digest: string) {
  void quickSend(digest)
  closeBrowserOverlay()
}

let portalChannel: BroadcastChannel | null = null
onMounted(() => {
  if (typeof BroadcastChannel === 'undefined') return
  portalChannel = new BroadcastChannel(PORTAL_CHANNEL)
  portalChannel.onmessage = (e: MessageEvent) => {
    const msg = e.data as { type?: string; chat?: string; text?: string }
    if (msg?.chat !== key.value) return
    if (msg.type === 'closed') {
      handoff.state.opening = false
      return
    }
    if (!msg.text) return
    if (msg.type === 'continue') {
      void quickSend(msg.text)
      return
    }
    if (msg.type !== 'digest') return
    const req = handoff.state.request
    if (req?.chatKey === msg.chat) {
      // The pop-up is another window: the card it answered has to be marked here.
      if (req.blockId) genResolved.resolve(req.blockId, { label: 'Solved', outcome: 'done' })
      handoff.noteDigest(req.url, msg.text)
    }
    void quickSend(msg.text)
  }
})
onUnmounted(() => {
  portalChannel?.close()
  portalChannel = null
})

function onBtw(e: Event) {
  dock.value?.show((e as CustomEvent<{ question?: string }>).detail?.question ?? '')
}
onMounted(() => window.addEventListener('moltis:btw', onBtw))
onUnmounted(() => window.removeEventListener('moltis:btw', onBtw))
// Overview "jump": scroll the chat to a message (tool groups list every id in data-msg-ids) and flash it.
function jumpTo(id: string) {
  const q = CSS.escape(id)
  const el = document.querySelector<HTMLElement>(`[data-msg-id="${q}"], [data-msg-ids~="${q}"]`)
  if (!el) return
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!matchMedia('(min-width: 768px)').matches) canvasOpen.value = false
  el.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
  el.animate(
    [{ backgroundColor: 'var(--color-accent-soft)' }, { backgroundColor: 'transparent' }],
    { duration: still ? 600 : 1400, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
  )
}
// Phones keep the toggle in the top bar (ShellTopBar): it asks for a toggle and reads the open state back.
const canvasShared = useState('moltis-canvas-open', () => false)
watch(canvasOpen, (v) => { canvasShared.value = v }, { immediate: true })
useEventListener(window, 'moltis:toggle-canvas', () => { canvasOpen.value = !canvasOpen.value })
onUnmounted(() => { canvasShared.value = false })
// Below lg the shell's drawer lives in ShellTopBar; this header's menu button asks it to open.
const openDrawer = () => window.dispatchEvent(new CustomEvent('moltis:open-drawer'))
const projectOpen = ref(false)
const pendingProject = ref(typeof route.query.project === 'string' ? route.query.project : '')
const pendingProjectLabel = computed(() => projects.value.find((p) => p.id === pendingProject.value)?.label || pendingProject.value)
const projectNew = ref(false)
const projectDraft = reactive({ label: '', emoji: '✨', goal: '' })
const savingProject = ref(false)
async function assignProject(projectId: string | null) {
  run("Couldn't move this chat", async () => {
    await sessions.organizeSession(key.value, { projectId })
    projectOpen.value = false
    toast.success(projectId ? 'Chat moved' : 'Chat is standalone')
  })
}
async function createProjectAndAssign() {
  if (!projectDraft.label.trim()) return
  savingProject.value = true
  try {
    const id = projectDraft.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `project-${Date.now()}`
    await saveProject({ id, label: `${projectDraft.emoji} ${projectDraft.label.trim()}`.trim(), directory: `/data/projects/${id}`, system_prompt: projectDraft.goal.trim() || null })
    await sessions.organizeSession(key.value, { projectId: id })
    projectOpen.value = false
    projectNew.value = false
    projectDraft.label = ''
    toast.success('Project created', 'This chat is now part of it.')
  } catch (e) { toast.error("Couldn't create the project", errMsg(e)) }
  finally { savingProject.value = false }
}

// One-shot reminder creation from this chat.
const reminderOpen = ref(false)
const checkpointsOpen = ref(false)

// Turn this chat into a routine (a scheduled follow-up in the same session).
const routineOpen = ref(false)
const routineDraft = reactive({ name: '', preset: 'daily', time: '09:00', every: 30, prompt: '' })
const savingRoutine = ref(false)
function openRoutine() {
  routineDraft.name = title.value.slice(0, 40)
  routineDraft.prompt = `Continue this conversation with a useful check-in about: ${title.value}`
  routineOpen.value = true
}
async function createRoutine() {
  savingRoutine.value = true
  try {
    const schedule = routineDraft.preset === 'interval'
      ? { kind: 'every', every_ms: routineDraft.every * 60_000 }
      : { kind: 'cron', expr: cronExpr(routineDraft.preset, routineDraft.time), tz: Intl.DateTimeFormat().resolvedOptions().timeZone }
    if (schedule.kind === 'every' && !schedule.every_ms) throw new Error('Pick an interval first')
    await routines.createForChat({
      name: routineDraft.name.trim() || `Routine for ${title.value}`,
      schedule,
      prompt: routineDraft.prompt.trim(),
      originSessionKey: key.value,
      sandbox: { enabled: false, image: null },
    })
    routineOpen.value = false
    toast.success(
      'Routine created',
      key.value === 'main'
        ? 'It runs in its own routine chat; a summary appears on Launchpad.'
        : 'It reports back in this chat and keeps a copy in its routine chat.',
    )
  } catch (e) { toast.error("Couldn't create the routine", errMsg(e)) }
  finally { savingRoutine.value = false }
}
function applyModel(base: string | null, e: string) {
  chat.setModel(base ? withReasoning(base, e) : '', key.value).catch((err) => toast.error("Couldn't switch model", errMsg(err)))
}

/** Explicit "Save to memory": writes the fact (with chat provenance) to the memory timeline file. */
async function remember(raw: string) {
  const fact = raw.trim()
  if (!fact) return
  try {
    const entry = await memory.addTimelineEntry({ text: fact, chat: { key: key.value, title: title.value }, at: Date.now() })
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
function quoteInto(quotedText: string, kind: 'reply' | 'ask' | 'memory') {
  if (kind === 'memory') { void remember(quotedText); return }
  const quoted = quotedText.split('\n').map((l) => `> ${l}`).join('\n')
  const prefix = kind === 'ask' ? `${quoted}\n\nQuestion: ` : `${quoted}\n\n`
  text.value = prefix + text.value
  nextTick(() => composer.value?.focus?.())
}
async function copyCard(raw: string) {
  const body = (raw ?? '').trim()
  if (!body) return
  try {
    const outcome = await copyTextAsCard(body, { title: title.value, subtitle: agentName.value })
    if (outcome === 'copied') toast.success('Card copied', 'Pasted as an image.')
    else toast.success('Card downloaded', 'Clipboard images are unavailable here, so it was saved as a PNG.')
  } catch (e) {
    toast.error("Couldn't make a card", errMsg(e))
  }
}
const action = useChatAction()
async function quickSend(text: string) {
  if (!text.trim()) return
  list.value?.toBottom()
  await action.handleAction(text, {
    sessionKey: key.value,
    beforeSend: bindAgent,
    agentId: mentionAgent.value || undefined,
    onOfflineSession: (k) => { crew.stamp(k, crew.sessionAgentId(key.value)) },
  })
  nextTick(() => list.value?.toBottom())
}

// `?q=` / `?prompt=` carries a first-turn prompt (e.g. from a new-chat chip): send once, then
// strip it from the URL so reload/back never repeats it.
let lastPromptConsumed = ''
async function consumePromptQuery() {
  const prompt = promptFromQuery(route.query)
  if (!prompt) return
  const k = key.value
  const stamp = `${route.fullPath}|${prompt}`
  if (lastPromptConsumed === stamp) return
  lastPromptConsumed = stamp
  await navigateTo({ path: route.path, query: stripPromptQuery(route.query), hash: route.hash }, { replace: true })
  await opening
  list.value?.toBottom()
  const sent = await action.sendToChat(prompt, { sessionKey: k, beforeSend: bindAgent })
  if (sent) nextTick(() => list.value?.toBottom())
}
const COMPOSER_RESTORE_PREFIX = 'moltis:composer-restore:'
function stashComposerRestore(sessionKey: string, t: string) {
  try { sessionStorage.setItem(COMPOSER_RESTORE_PREFIX + sessionKey, t) } catch { /* private mode */ }
}
function takeComposerRestore(sessionKey: string): string | null {
  try {
    const k = COMPOSER_RESTORE_PREFIX + sessionKey
    const v = sessionStorage.getItem(k)
    if (v !== null) { sessionStorage.removeItem(k); return v }
  } catch { /* private mode */ }
  return null
}
onMounted(() => {
  void consumePromptQuery()
  // Route keys include the chat id, so a rewind/undo replacement mounts a fresh page instance.
  const restored = takeComposerRestore(key.value)
  if (restored !== null) {
    text.value = restored
    nextTick(() => composer.value?.focus?.())
  }
})
watch(() => route.query.q ?? route.query.prompt, () => {
  if (!promptFromQuery(route.query)) { lastPromptConsumed = ''; return }
  void consumePromptQuery()
})
async function send() {
  const payload = {
    text: text.value.trim(),
    files: files.value.map((f) => f.file),
  }
  files.value.forEach((f) => URL.revokeObjectURL(f.url))
  text.value = ''
  files.value = []
  list.value?.toBottom()
  try {
    if (!await bindAgent()) return
    let sent: ChatMessage | undefined
    const outcome = await chat.send({ ...payload, onMessage: (m) => { sent = m } })
    if (outcome !== 'failed' && sent) offerUndo(sent, payload.text, key.value)
    if (pendingProject.value) {
      await sessions.organizeSession(key.value, { projectId: pendingProject.value })
      pendingProject.value = ''
      const rest = { ...route.query }; delete rest.project
      await navigateTo({ path: route.path, query: rest }, { replace: true })
    }
  } catch (e) {
    toast.error("Couldn't send that", errMsg(e))
  }
}
async function steer() {
  const payload = {
    text: text.value.trim(),
    files: files.value.map((f) => f.file),
  }
  if (!payload.text && !payload.files.length) return
  files.value.forEach((f) => URL.revokeObjectURL(f.url))
  text.value = ''
  files.value = []
  list.value?.toBottom()
  try {
    if (!await bindAgent()) return
    await chat.steer(payload)
  } catch (e) {
    toast.error("Couldn't steer that", errMsg(e))
  }
}
async function voice(blob: Blob) {
  voiceState.value = 'transcribing'
  try {
    if (!await bindAgent()) return
    await chat.sendVoice(blob)
  } catch (e) {
    if (sttUnavailable(e)) requestDictation()
    else toast.error('Voice message failed', errMsg(e))
  } finally {
    voiceState.value = 'idle'
  }
}

// ── actions ──
async function run(label: string, fn: () => Promise<unknown>) {
  try {
    await fn()
  } catch (e) {
    toast.error(label, errMsg(e))
  }
}
async function clearChat() {
  if (await confirm({ title: 'Clear this chat?', text: 'All messages here will be erased.', confirmLabel: 'Clear', danger: true })) run("Couldn't clear", () => chat.clear())
}
async function splitSession() {
  run("Couldn't split the chat", async () => {
    const k = await sessions.fork(key.value, { label: `${title.value.slice(0, 50)} (split)` })
    toast.success('Split into a new chat', 'This chat stays as it is; the new chat is open now.')
    await navigateTo(`/c/${encodeURIComponent(k)}`)
  })
}
async function splitFrom(m: ChatMessage) {
  const forkPoint = rewindPoint(m)
  if (forkPoint === null) return
  run("Couldn't split the chat", async () => {
    const k = await sessions.fork(key.value, { forkPoint, label: `${title.value.slice(0, 50)} (split)` })
    toast.success('Chat split', 'A new chat continues from this message. This chat is unchanged.')
    await navigateTo(`/c/${encodeURIComponent(k)}`)
  })
}
async function applyFork(oldKey: string, newKey: string, label: string, old = session.value) {
  let patched = false
  let patchError = ''
  try {
    await sessions.patch(newKey, rewindPatch(old, label))
    patched = true
  } catch (e) {
    patchError = errMsg(e)
  }
  let deleted = false
  let deleteError = ''
  if (patched) {
    try {
      await sessions.remove(oldKey)
      deleted = true
    } catch (e) {
      deleteError = errMsg(e)
    }
  }
  await variants.copySession(oldKey, newKey)
  await variants.removeSession(oldKey)
  await sessions.refresh({ silent: true })
  await navigateTo(`/c/${encodeURIComponent(newKey)}`, { replace: true })
  return { patched, deleted, deleteError, patchError }
}

async function rewindTo(m: ChatMessage) {
  const localTotal = chat.messages.reduce((n, x) => Math.max(n, (x.historyIndex ?? -1) + 1), 0)
  const plan = rewindPlan(m, chat.view.total ?? session.value?.messageCount ?? (localTotal || null))
  if (!plan) return
  const busy = status.value.replying
  const media = m.historyIndex === undefined ? false : retainedHasMedia(chat.messages, m.historyIndex)
  if (!await confirm({
    title: 'Rewind to here?',
    text: rewindConfirmText(plan.dropped, { busy, media }),
    confirmLabel: busy ? 'Stop & rewind' : 'Rewind',
    danger: true,
  })) return
  run("Couldn't rewind", async () => {
    const oldKey = key.value
    const old = session.value
    const label = old?.label?.trim() || title.value
    const newKey = await chat.rewindTo(m, label)
    const res = await applyFork(oldKey, newKey, label, old)
    nextTick(() => window.dispatchEvent(new CustomEvent('moltis:focus-composer')))
    if (res.patchError) toast.error("Rewound, but settings didn't carry over", `The old chat was kept. ${res.patchError}`)
    if (res.deleted) toast.success('Rewound', `${plan.dropped} later message${plan.dropped === 1 ? '' : 's'} deleted.`)
    else if (res.patched) toast.error("The old chat couldn't be deleted", `${res.deleteError}. Both chats are still available; your rewound copy is open.`)
  })
}

function restoreComposer(t: string) {
  text.value = t
  nextTick(() => composer.value?.focus?.())
}

function offerUndo(msg: ChatMessage, restore: string, sessionKey: string) {
  if (lastUndoToast !== null) toast.dismiss(lastUndoToast)
  if (undoToastTimer) clearTimeout(undoToastTimer)
  const id = toast.push({
    title: 'Message sent',
    text: 'Undo within 5 seconds.',
    duration: 5000,
    action: { label: 'Undo', onSelect: () => { void undoSend(msg, restore, sessionKey) } },
  })
  lastUndoToast = id
  undoToastTimer = setTimeout(() => { if (lastUndoToast === id) lastUndoToast = null }, 5000)
}

async function undoSend(msg: ChatMessage, restore: string, sessionKey: string) {
  const decision = undoDecision(msg, chat.views[sessionKey]?.messages ?? [])
  if (decision === 'cancel-outbox') {
    if (msg.outboxId) chat.cancelOutbox(msg.outboxId)
    restoreComposer(restore)
    return
  }
  if (decision === 'cancel-queued') {
    try {
      await chat.cancelQueued(sessionKey)
    } catch (e) {
      toast.error("Couldn't undo", errMsg(e))
      return
    }
    restoreComposer(restore)
    return
  }
  if (decision === 'stop') {
    try {
      await chat.abort(sessionKey)
    } catch (e) {
      toast.error("Couldn't stop the reply", errMsg(e))
      return
    }
    toast.info('Stopped', 'The reply had already started, so your message stays in the chat.')
    return
  }
  try {
    await chat.abort(sessionKey).catch(() => {})
    let idx = undoForkPoint(msg)
    if (idx === null) {
      const page = await fetchHistory(sessionKey, { limit: 120 })
      idx = findUndoHistoryIndex(page.history, { seq: msg.seq, runId: msg.runId, text: msg.text })
    }
    if (idx === null) {
      chat.removeLocal(sessionKey, msg.id)
      restoreComposer(restore)
      toast.success('Message undone', 'Your text is back in the composer.')
      return
    }
    const old = session.value
    const label = old?.label?.trim() || title.value
    const newKey = await chat.rewindAt(idx, label)
    stashComposerRestore(newKey, restore)
    const res = await applyFork(sessionKey, newKey, label, old)
    if (res.patchError) toast.error("Undone, but settings didn't carry over", `The old chat was kept. ${res.patchError}`)
    if (res.deleted) toast.success('Message undone', 'Your text is back in the composer.')
    else if (res.patched) toast.error("The old chat couldn't be deleted", `${res.deleteError}. Both chats are still available; your undone copy is open.`)
  } catch (e) {
    toast.error("Couldn't undo the send", errMsg(e))
  }
}

function retryMessage(m: ChatMessage) {
  if (m.role === 'assistant') return regenerate(m)
  return run(`Couldn't retry`, () => chat.retry('again'))
}

async function waitForRegeneratedReply(sessionKey: string, afterIndex: number, timeoutMs = 60_000): Promise<ChatMessage | null> {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    const v = chat.views[sessionKey]
    const msgs = v?.messages ?? []
    const reply = msgs.findLast((x) => x.role === 'assistant' && !x.streaming && x.historyIndex !== undefined && x.historyIndex > afterIndex && x.text.trim())
    if (reply && !chat.statusOf(sessionKey).replying) return reply
    const last = msgs.at(-1)
    if (!chat.statusOf(sessionKey).replying && last?.role === 'error') return null
    await new Promise((r) => setTimeout(r, 100))
  }
  return null
}

async function regenerate(m: ChatMessage) {
  const k = key.value
  if (status.value.replying) return
  const msgs = chat.messages
  const idx = msgs.findIndex((x) => x.id === m.id)
  const user = idx > 0 ? msgs.slice(0, idx).findLast((x) => x.role === 'user') : undefined
  const forkPoint = user?.historyIndex
  // No persisted user turn to fork from: fall back to the plain canned retry.
  if (!user || forkPoint === undefined || m.historyIndex === undefined) {
    run(`Couldn't retry`, () => chat.retry('again'))
    return
  }
  const oldText = variants.display(k, m)
  const prev = variants.get(k, m)?.variants ?? [oldText]
  const old = session.value
  const label = old?.label?.trim() || title.value
  run("Couldn't regenerate", async () => {
    const newKey = await chat.rewindAt(forkPoint, label)
    await applyFork(k, newKey, label, old)
    await nextTick()
    await opening
    if (!await bindAgent()) return
    const ok = await action.sendToChat(user.text, { sessionKey: newKey })
    if (!ok) return
    const reply = await waitForRegeneratedReply(newKey, forkPoint)
    if (!reply) return
    await variants.regenerate(newKey, reply, prev, reply.text)
  })
}
async function shareChat(visibility: 'public' | 'private' = 'public') {
  run("Couldn't share", async () => {
    const res = await sessions.share(key.value, visibility)
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: title.value, url: res.url }).catch(() => {})
    else {
      await navigator.clipboard?.writeText(res.url)
      toast.success('Link copied', visibility === 'public' ? 'Anyone with the link can read this chat.' : 'Only people with the secret link can read it.')
    }
  })
}
async function deleteChat() {
  if (!await confirm({ title: `Delete “${title.value}”?`, text: "This can't be undone.", confirmLabel: 'Delete', danger: true })) return
  run("Couldn't delete", async () => {
    await sessions.remove(key.value)
    await navigateTo('/')
  })
}
async function exportChat() {
  run("Couldn't export", async () => {
    const md = await sessions.exportMarkdown(key.value, title.value)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }))
    a.download = `${title.value.replace(/[^\w\- ]+/g, '').trim() || 'chat'}.md`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  })
}
function command(action: string) {
  if (action === 'new') navigateTo('/')
  else if (action === 'clear') clearChat()
  else if (action === 'compact') run("Couldn't compact", () => chat.compact())
  else if (action === 'split') splitSession()
  else if (action === 'abort') run("Couldn't stop", () => chat.abort())
}
function edit(t: string) {
  text.value = t
  composer.value?.focus()
}

const renameOpen = ref(false)
const newLabel = ref('')
const savingName = ref(false)
const suggesting = ref(false)
function startRename() {
  newLabel.value = session.value?.label || title.value
  renameOpen.value = true
}
async function saveRename() {
  savingName.value = true
  try {
    await sessions.rename(key.value, newLabel.value.trim())
    renameOpen.value = false
    toast.success('Renamed')
  } catch (e) { toast.error("Couldn't rename", errMsg(e)) }
  finally { savingName.value = false }
}
async function suggestName() {
  suggesting.value = true
  try { newLabel.value = await sessions.generateTitle(key.value) || newLabel.value }
  catch (e) { toast.error("Couldn't suggest a name", errMsg(e)) }
  finally { suggesting.value = false }
}

const openQuickAsk = () => window.dispatchEvent(new CustomEvent('moltis:open-quick-ask'))
const menu = computed(() => [
  { label: needsCount.value ? `Needs you · ${needsCount.value}` : 'Needs you', icon: 'lucide:inbox', onSelect: openInbox },
  { label: 'Quick ask', icon: 'lucide:sparkles', onSelect: openQuickAsk },
  'divider' as const,
  { label: 'Rename chat', icon: 'lucide:pencil', onSelect: startRename },
  { label: projectOf.value ? 'Change project' : 'Add to project', icon: 'lucide:folder-kanban', onSelect: () => { projectOpen.value = true } },
  { label: 'Remind me', icon: 'lucide:bell-ring', onSelect: () => { reminderOpen.value = true } },
  { label: 'File checkpoints', icon: 'lucide:history', onSelect: () => { checkpointsOpen.value = true } },
  { label: 'Make a routine', icon: 'lucide:alarm-clock', onSelect: openRoutine },
  { label: 'Split chat', icon: 'lucide:split', onSelect: splitSession },
  { label: 'Share link', icon: 'lucide:share', onSelect: () => shareChat('public') },
  { label: 'Share privately', icon: 'lucide:lock', onSelect: () => shareChat('private') },
  { label: 'Summarise to save memory', icon: 'lucide:shrink', onSelect: () => run("Couldn't compact", () => chat.compact()) },
  { label: 'Export as Markdown', icon: 'lucide:download', onSelect: exportChat },
  { label: 'Export as PDF', icon: 'lucide:printer', onSelect: () => navigateTo({ path: `/export/${encodeURIComponent(key.value)}`, query: { print: '1' } }) },
  'divider' as const,
  { label: 'Clear messages', icon: 'lucide:eraser', danger: true, onSelect: clearChat },
  ...(key.value !== 'main' ? [{ label: 'Delete chat', icon: 'lucide:trash-2', danger: true, onSelect: deleteChat }] : []),
])

// ── lightbox ──
const lightbox = reactive({ open: false, index: 0, images: [] as { url: string; name?: string }[] })
// Every surface in the chat (frames, markdown, galleries, Canvas, Chat info) opens the one viewer
// with the chat's whole media list, so swiping crosses the conversation instead of one bubble.
function openImage(url: string, all?: { url: string; name?: string }[]) {
  const list = mediaList(url, chatMedia(chat.messages), all)
  lightbox.images = list
  lightbox.index = Math.max(0, list.findIndex((i) => i.url === url))
  lightbox.open = true
}
</script>

<template>
  <div class="relative flex h-full flex-col transition-[padding] duration-300 ease-out" :class="canvasOpen ? 'md:pr-[var(--canvas-w)]' : ''" :style="{ '--canvas-w': `${canvasWidth}px` }">
    <header class="shrink-0 border-b border-line pt-safe">
      <div class="flex h-12 items-center gap-1.5 px-2 sm:gap-2 sm:px-5">
        <UiIconButton icon="lucide:menu" label="Your chats" class="lg:hidden" @click="openDrawer" />
        <div class="flex min-w-0 flex-1 items-center gap-2">
          <h1 class="min-w-0 truncate text-[15px] font-semibold text-fg">{{ title }}</h1>
          <ChatAgentSwitcher :session-key="key" class="shrink-0" />
          <div v-if="cacheStale" class="hidden flex-col rounded-pill bg-surface-2 px-2.5 py-1 text-[10px] leading-tight text-faint sm:flex" role="status" aria-live="polite">
            <span class="font-semibold text-muted">Saved</span><span>updating…</span>
          </div>
          <div class="hidden items-center gap-2 lg:flex">
            <UiBadge v-if="session?.kind === 'channel'" tone="info" icon="lucide:messages-square">Channel</UiBadge>
            <UiBadge v-else-if="session?.kind === 'cron'" tone="warning" icon="lucide:alarm-clock">Routine</UiBadge>
            <UiBadge v-if="pendingProject" tone="accent" icon="lucide:folder-plus">New in {{ pendingProjectLabel }}</UiBadge>
            <UiBadge v-if="chatMode" tone="info" icon="lucide:layers">{{ chatMode.name }}</UiBadge>
            <button v-if="projectOf" type="button" class="press" @click="projectOpen = true">
              <UiBadge tone="accent" icon="lucide:folder-kanban">{{ projectOf.label }}</UiBadge>
            </button>
          </div>
        </div>
        <template v-if="chat.contextUsage && chat.contextUsage.percent > 60">
          <UiTooltip :text="`Memory used: ${chat.contextUsage.percent}% of what I can hold`" side="bottom" class="max-lg:hidden">
            <span class="flex h-8 items-center gap-1.5 rounded-pill px-2 text-[12px] text-faint tabular-nums" tabindex="0">
              <svg viewBox="0 0 20 20" class="size-4 -rotate-90" aria-hidden="true">
                <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-opacity="0.2" stroke-width="3" />
                <circle
                  cx="10" cy="10" r="8" fill="none" stroke-width="3" stroke-linecap="round"
                  :stroke="chat.contextUsage.percent > 85 ? 'var(--c-danger)' : 'var(--c-warning)'"
                  :stroke-dasharray="`${(chat.contextUsage.percent / 100) * 50.3} 50.3`"
                />
              </svg>
              {{ chat.contextUsage.percent }}%
            </span>
          </UiTooltip>
          <span class="flex h-11 items-center rounded-pill px-1.5 text-meta text-muted tabular-nums lg:hidden" :title="`Memory used: ${chat.contextUsage.percent}%`">{{ chat.contextUsage.percent }}%</span>
        </template>
        <button
          type="button"
          :class="['press relative flex h-11 shrink-0 items-center gap-1.5 rounded-pill px-2 text-[13px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg', canvasOpen && 'bg-surface-2 text-fg']"
          aria-controls="canvas-dock"
          :aria-expanded="canvasOpen"
          :aria-label="sideCount ? `${canvasOpen ? 'Close' : 'Open'} side panel (${sideCount} artifacts)` : `${canvasOpen ? 'Close' : 'Open'} side panel`"
          @click="canvasOpen = !canvasOpen"
        >
          <Icon name="lucide:panel-right" class="size-4" aria-hidden="true" />
          <span class="tabular-nums max-sm:hidden">{{ sideCount }}</span>
        </button>
        <UiIconButton icon="lucide:sparkles" label="Quick ask (⌘.)" @click="openQuickAsk" />
        <UiMenu :items="menu" label="Chat options" />
      </div>
    </header>

    <div v-if="key === 'main'" class="chat-col chat-pad shrink-0 pt-2">
      <HomeTodayCard class="w-full" origin-session-key="main" />
    </div>

    <UiDialog v-model:open="renameOpen" title="Rename chat" description="This name shows in your chat list.">
      <form id="rename-chat" class="flex flex-col gap-3" @submit.prevent="saveRename">
        <UiField label="Name">
          <UiInput v-model="newLabel" placeholder="Chat name" autofocus aria-label="Chat name">
            <template #trailing>
              <UiIconButton icon="lucide:sparkles" label="Suggest a name" size="sm" :loading="suggesting" @click="suggestName" />
            </template>
          </UiInput>
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="renameOpen = false">Cancel</UiButton>
        <UiButton variant="solid" :loading="savingName" form="rename-chat" type="submit">Save</UiButton>
      </template>
    </UiDialog>

    <UiSheet v-model:open="projectOpen" side="right" title="Project" description="Group this chat with an ongoing effort so context carries over.">
      <div class="flex flex-col gap-2">
        <UiListItem v-if="session?.projectId" title="No project" subtitle="Keep this chat standalone" icon="lucide:unlink" interactive @click="assignProject(null)" />
        <UiListItem v-for="p in projects" :key="p.id" :title="p.label" :subtitle="p.directory || 'Chats only'" icon="lucide:folder-kanban" :class="session?.projectId === p.id ? 'border-accent' : ''" interactive @click="assignProject(p.id)" />
        <UiEmpty v-if="!projects.length && !projectNew" icon="lucide:folder-kanban" title="No projects yet" text="Create one to collect related chats and their context." />
        <UiButton v-if="!projectNew" variant="soft" icon="lucide:plus" block @click="projectNew = true">New project</UiButton>
        <div v-else class="flex flex-col gap-2 rounded-2xl border border-line bg-surface-2/60 p-3">
          <UiField label="Name"><UiInput v-model="projectDraft.label" placeholder="Launch campaign" autofocus aria-label="Project name" /></UiField>
          <UiField label="What should it know?" hint="Optional context every chat in this project gets"><UiTextarea v-model="projectDraft.goal" :rows="3" placeholder="Audience, goals, links, tone…" /></UiField>
          <p class="text-[12px] text-faint">Creates a scratch folder on the server: <code class="font-mono">/data/projects/{{ projectDraft.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'new' }}</code></p>
          <div class="flex justify-end gap-2"><UiButton variant="ghost" size="sm" @click="projectNew = false">Cancel</UiButton><UiButton variant="solid" size="sm" :loading="savingProject" @click="createProjectAndAssign">Create &amp; add</UiButton></div>
        </div>
      </div>
    </UiSheet>
    <UiSheet v-model:open="routineOpen" side="right" title="Make a routine" description="A scheduled check-in that continues this chat for you.">
      <div class="flex flex-col gap-3">
        <UiField label="Name"><UiInput v-model="routineDraft.name" placeholder="Morning follow-up" aria-label="Routine name" /></UiField>
        <UiField label="Repeat">
          <UiSelect v-model="routineDraft.preset" :options="[...TIMED_PRESETS.map((p) => ({ value: p, label: SCHEDULE_PRESETS.find((sp) => sp.value === p)?.label || p })), { value: 'interval', label: 'Every N minutes' }]" />
        </UiField>
        <UiField v-if="TIMED_PRESETS.includes(routineDraft.preset)" label="At"><UiInput :model-value="routineDraft.time" type="time" aria-label="Time" @update:model-value="(v) => (routineDraft.time = String(v ?? '09:00'))" /></UiField>
        <UiField v-else label="Minutes between runs"><UiInput :model-value="routineDraft.every" type="number" min="5" aria-label="Interval minutes" @update:model-value="(v) => (routineDraft.every = Number(v ?? 30) || 30)" /></UiField>
        <UiField label="What should I say?" hint="This is the message I will get when the routine fires"><UiTextarea v-model="routineDraft.prompt" :rows="4" /></UiField>
        <UiButton variant="solid" icon="lucide:alarm-clock" :loading="savingRoutine" @click="createRoutine">Create routine</UiButton>
        <p class="text-[12px] text-faint">Manage all routines in Settings → Assistant → Routines.</p>
      </div>
    </UiSheet>

    <SideDock
      ref="dock"
      v-model:open="canvasOpen"
      v-model:width="canvasWidth"
      :messages="chat.messages"
      :session-key="key"
      :status="{ replying: chat.status.replying, thinking: chat.status.thinking }"
      @action="quickSend"
      @image="openImage"
      @jump="jumpTo"
    />

    <!-- Browser handoff opened as a full-screen overlay in this tab. -->
    <UiOverlay :open="browserOverlay.open" :z="90" @close="closeBrowserOverlay">
      <section
        v-if="browserOverlay.open && browserOverlay.request"
        role="dialog"
        aria-modal="true"
        :aria-label="browserOverlay.request.title || 'Solve this page'"
        class="pointer-events-auto flex h-full w-full flex-col overflow-hidden bg-bg pt-safe pb-safe"
      >
        <BrowserControl
          :session-key="key"
          :url="browserOverlay.request.url"
          :reason="browserOverlay.request.reason"
          @continue="(e) => { closeBrowserOverlay(); quickSend(e.message) }"
          @done="onBrowserOverlayDone"
        />
      </section>
    </UiOverlay>

    <div v-if="view?.loading && !chat.messages.length" class="chat-col chat-pad-msg flex flex-1 flex-col gap-5 pt-8">
      <UiSkeleton class="ml-auto h-12 w-2/3 rounded-3xl" />
      <UiSkeleton class="h-24 w-full" />
      <UiSkeleton class="ml-auto h-10 w-1/2 rounded-3xl" />
      <UiSkeleton class="h-32 w-5/6" />
    </div>
    <div v-else-if="view?.error && !chat.messages.length" class="grid flex-1 place-items-center px-6">
      <UiEmpty icon="lucide:cloud-off" title="Couldn't load this chat" :text="view.error">
        <template #action><UiButton icon="lucide:rotate-ccw" @click="chat.reload()">Try again</UiButton></template>
      </UiEmpty>
    </div>
    <div v-else-if="empty" class="scroll-y flex flex-1 flex-col py-8">
      <div class="chat-col chat-pad my-auto">
        <ChatEmptyState :orb-state="voiceState === 'recording' ? 'listening' : 'idle'" :level="voiceLevel" :agent-name="agentName" :agent-id="crew.sessionAgentId(key)" :user-name="(conn.identity as { user_name?: string }).user_name" @pick="(s) => { text = s; composer?.focus() }" />
      </div>
    </div>
    <ChatMessageList
      v-else
      ref="list"
      :messages="chat.messages"
      :queue="chat.queue"
      :session-key="key"
      :status="status"
      :agent-emoji="agentEmoji"
      :has-more="view?.hasMore"
      :loading-older="view?.loadingOlder"
      :feedback="chat.feedbackEnabled"
      @load-older="chat.loadOlder()"
      @retry="retryMessage"
      @continue="run(`Couldn't continue`, () => chat.continueRun())"
      @share="shareChat()"
      @rewind="rewindTo"
      @split="splitFrom"
      @speak="(m, t) => run(`Couldn't read it aloud`, () => chat.voiceIt(m, t))"
      @rate="(m, s) => run(`Couldn't save feedback`, () => chat.rate(m, s))"
      @edit="edit"
      @dismiss="chat.dismiss"
      @image="openImage"
      @cancel-queued="(m) => chat.cancelOutbox(m.outboxId!)"
          @action="quickSend"
          @quote="quoteInto"
          @card="copyCard"
    />

    <div class="chat-col chat-pad shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-5">
      <ChatRoutineStrip v-if="key === 'main'" />
      <div class="mb-1.5 flex items-center gap-1.5 px-1">
        <button
          type="button"
          class="press inline-flex h-7 items-center gap-1.5 rounded-pill border border-line bg-surface/70 px-2.5 text-[12px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg"
          aria-label="Remind me"
          @click="reminderOpen = true"
        >
          <Icon name="lucide:bell-ring" class="size-3.5" aria-hidden="true" />Remind me
        </button>
      </div>
      <ChatOutboxLine :session-key="key" />
      <Transition name="rise">
        <div v-if="chat.queue.length" class="mb-2 flex items-center justify-between gap-2 rounded-2xl bg-accent-soft px-3.5 py-2 text-[13px] text-accent">
          <span class="flex items-center gap-1.5"><Icon name="lucide:clock" class="size-4" />{{ chat.queue.length }} message{{ chat.queue.length === 1 ? '' : 's' }} waiting for this reply</span>
          <button type="button" class="press rounded-pill px-2.5 py-1 font-semibold hover:bg-accent/15" @click="run(`Couldn't cancel`, () => chat.cancelQueued())">Cancel</button>
        </div>
      </Transition>
      <ChatComposer
        ref="composer"
        v-model="text"
        v-model:files="files"
        v-model:model="modelBase"
        v-model:reasoning="effort"
        v-model:agentId="mentionAgent"
        :agents="roster"
        :session-key="key"
        :models="choices"
        :busy="status.replying"
        :disabled="conn.status === 'unauthorized'"
        :transcribing="voiceState === 'transcribing'"
        :placeholder="view?.commandMode ? 'Shell command…' : `Message ${currentAgentName}`"
        :disabled-hint="'Sign in to send'"
        autofocus
        @send="send"
        @steer="steer"
        @abort="run(`Couldn't stop`, () => chat.abort())"
        @voice="voice"
        @voice-level="voiceLevel = $event"
        @voice-state="voiceState = $event"
        @command="command"
      />
    </div>

    <ReminderSheet v-model:open="reminderOpen" :origin-session-key="key" :prefill="text" />
    <ChatCheckpointsSheet v-model:open="checkpointsOpen" :session-key="key" @restored="(r) => r.ok ? toast.success('Files restored', r.text) : toast.error('Some files were not restored', r.text)" />
    <ChatApprovalSheet :approvals="chat.activeApprovals" @resolve="(id, ok) => run(`Couldn't answer`, () => chat.resolveApproval(id, ok ? 'approved' : 'denied'))" />
    <ChatLightbox v-model:open="lightbox.open" v-model:index="lightbox.index" :images="lightbox.images" />
  </div>
</template>