<script setup lang="ts">
import { useModels, withReasoning } from '~/api/models'
import { useSessions } from '~/api/sessions'
import { useProjects } from '~/api/projects'
import { useRoutines, cronExpr } from '~/api/routines'
import { errMsg } from '~/api/shared'
import { hasShareQuery, promptFromQuery, shareFromQuery, stripPromptQuery, stripShareQuery } from '~/utils/chatAction'
import ReminderSheet from '~/components/reminders/ReminderSheet.vue'

useHead({ title: 'New chat' })
const chat = useChatStore()
const conn = useConnection()
const online = useOnline()
const toast = useToast()
const { choices } = useModels()
const crew = useCrew()
const { agents: roster } = crew
const mentionAgent = ref('')
const route = useRoute()
// Create-with-the-crew links arrive as /?agent=<id> or /?team=<id>. Watched, not read on mount: this page is
// reused when you pick another crew member (or plain New chat) while already on `/`.
watch(() => route.query.agent ?? route.query.team, (q) => { mentionAgent.value = typeof q === 'string' ? q : '' }, { immediate: true })
// What a chat started here answers with: the explicit pick, else what a new chat inherits from Launchpad.
const baseAgent = computed(() => mentionAgent.value || crew.sessionAgentId('main'))
// "New chat in this project" arrives as /?project=<id>: start a fresh session there.
onMounted(() => {
  const pid = typeof route.query.project === 'string' ? route.query.project : ''
  if (!pid || promptFromQuery(route.query)) return
  const key = `session:${crypto.randomUUID()}`
  navigateTo(`/c/${encodeURIComponent(key)}?project=${encodeURIComponent(pid)}`)
})

const text = ref('')
const files = ref<{ id: string; file: File; url: string; kind: 'image' | 'file' }[]>([])
const model = ref<string | null>(null)
const reasoning = ref('')
const voiceState = ref<'idle' | 'recording' | 'transcribing'>('idle')
const voiceLevel = ref(0)
const sending = ref(false)
const composer = useTemplateRef<{ focus: () => void }>('composer')

const tourDone = useLocalStorage('moltis-tour-done', false)
onMounted(() => { if (!tourDone.value && !promptFromQuery(route.query) && !hasShareQuery(route.query)) navigateTo('/welcome') })

// ── default-chat actions ──
// These only exist on "/", the entry surface of the pinned Assistant chat.
const sessions = useSessions()
const { createForChat: createRoutine } = useRoutines()
const { save: saveProject } = useProjects()

const themedOpen = ref(false)
const themedName = ref('')
const startingThemed = ref(false)
function openThemed() {
  themedName.value = 'New themed chat'
  themedOpen.value = true
}
async function startThemed() {
  const label = themedName.value.trim()
  if (!label) return
  startingThemed.value = true
  try {
    // Fork at 0: the new thread is linked to the Assistant but starts with a clean context.
    const k = await sessions.fork('main', { forkPoint: 0, label: label.slice(0, 60) })
    themedOpen.value = false
    await navigateTo(`/c/${encodeURIComponent(k)}`)
  } catch (e) {
    toast.error("Couldn't start that chat", errMsg(e))
  } finally { startingThemed.value = false }
}

const routineOpen = ref(false)
const routineDraft = reactive({ name: '', time: '09:00', prompt: '' })
const savingRoutine = ref(false)
function openRoutine() {
  routineDraft.name = 'Weekly check-in'
  routineDraft.prompt = 'Look back over Launchpad and tell me what deserves attention this week.'
  routineOpen.value = true
}
async function createWeekly() {
  savingRoutine.value = true
  try {
    await createRoutine({
      name: routineDraft.name.trim() || 'Weekly check-in',
      schedule: { kind: 'cron', expr: cronExpr('weekly', routineDraft.time), tz: Intl.DateTimeFormat().resolvedOptions().timeZone },
      prompt: routineDraft.prompt.trim(),
      originSessionKey: 'main',
      deliverToOrigin: false,
      sandbox: { enabled: false, image: null },
    })
    routineOpen.value = false
    toast.success('Weekly routine created', 'It runs in its own routine chat; a summary appears on Launchpad.')
  } catch (e) {
    toast.error("Couldn't create the routine", errMsg(e))
  } finally { savingRoutine.value = false }
}

const reminderOpen = ref(false)

const projectOpen = ref(false)
const projectDraft = reactive({ label: '', goal: '' })
const savingProject = ref(false)
const openProject = () => (projectOpen.value = true)
async function createProject() {
  const label = projectDraft.label.trim()
  if (!label) return
  savingProject.value = true
  try {
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `project-${Date.now()}`
    await saveProject({ id, label, directory: `/data/projects/${id}`, system_prompt: projectDraft.goal.trim() || null })
    projectOpen.value = false
    projectDraft.label = ''
    projectDraft.goal = ''
    toast.success('Project created', 'Assign chats to it from any chat’s menu.')
  } catch (e) {
    toast.error("Couldn't create the project", errMsg(e))
  } finally { savingProject.value = false }
}

const orbState = computed(() => {
  if (conn.status === 'unauthorized') return 'error'
  if (conn.status !== 'connected') return 'sleep'
  if (voiceState.value === 'recording') return 'listening'
  if (sending.value || voiceState.value === 'transcribing') return 'thinking'
  return text.value ? 'listening' : 'idle'
})
const userName = computed(() => (conn.identity as { user_name?: string }).user_name)
const agentName = computed(() => conn.identity.name || 'Moltis')

async function start(run: (key: string) => Promise<unknown>) {
  sending.value = true
  try {
    const key = await chat.newSession()
    const pending = run(key)
    await navigateTo(`/c/${encodeURIComponent(key)}`)
    await pending
  } catch (e) {
    toast.error("Couldn't send that", errMsg(e))
  } finally {
    sending.value = false
  }
}

// Bind the pre-picked agent to the new chat and record who answers its first turn.
async function useAgentOnce(key: string) {
  const id = mentionAgent.value
  if (id) await crew.switchSession(key, id, { quiet: true })
  crew.stamp(key, baseAgent.value)
}
function send() {
  const payload = {
    text: text.value.trim(),
    files: files.value.map((f) => f.file),
    model: model.value ? withReasoning(model.value, reasoning.value) : undefined,
  }
  files.value.forEach((f) => URL.revokeObjectURL(f.url))
  text.value = ''
  files.value = []
  if (!online.value || conn.status !== 'connected') {
    // Offline first prompt: queue it as a fresh session, open that chat, and let the outbox
    // create the session and send it once the assistant is back.
    const key = `session:${crypto.randomUUID()}`
    crew.stamp(key, baseAgent.value)
    sending.value = true
    void chat.send({ ...payload, sessionKey: key, newSession: true, agentId: mentionAgent.value })
      .then(() => navigateTo(`/c/${encodeURIComponent(key)}`))
      .finally(() => { sending.value = false })
    return
  }
  start(async (k) => { await useAgentOnce(k); await chat.send(payload) })
}
// First-turn paths can arrive before the socket finishes connecting on a cold load: wait briefly so the
// turn goes through the normal send instead of being treated as offline.
async function socketReady(timeoutMs = 4000): Promise<boolean> {
  if (!online.value) return false
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (conn.status === 'connected') return true
    if (conn.status === 'unauthorized') return false
    await new Promise((r) => setTimeout(r, 100))
  }
  return conn.status === 'connected'
}

// `?q=` / `?prompt=` opens a fresh chat and sends its first turn once, then the chat page takes over.
let promptTaken = ''
async function consumePromptQuery() {
  const prompt = promptFromQuery(route.query)
  if (!prompt) return
  const stamp = `${route.fullPath}|${prompt}`
  if (promptTaken === stamp) return
  promptTaken = stamp
  await navigateTo({ path: '/', query: stripPromptQuery(route.query), hash: route.hash }, { replace: true })
  if (await socketReady()) {
    await start(async (k) => { await useAgentOnce(k); await chat.send({ text: prompt, sessionKey: k }) })
    return
  }
  // Offline first prompt: queue it as a fresh session and open that chat; the outbox creates it on flush.
  const key = `session:${crypto.randomUUID()}`
  crew.stamp(key, baseAgent.value)
  sending.value = true
  try {
    const outcome = await chat.send({ text: prompt, sessionKey: key, newSession: true, agentId: mentionAgent.value || undefined })
    if (outcome === 'failed') { toast.error("Couldn't send that", 'The message was not queued.'); return }
    await navigateTo(`/c/${encodeURIComponent(key)}`)
  } finally { sending.value = false }
}
// PWA share target lands on `/?title=&text=&url=`: prefill the composer instead of auto-sending,
// unless the local setting `moltis-share-autosend` is on. `?q=` keeps its auto-send first-turn flow.
const SHARE_AUTOSEND_KEY = 'moltis-share-autosend'
let shareTaken = ''
async function consumeShareQuery() {
  if (!hasShareQuery(route.query)) return
  const content = shareFromQuery(route.query)
  const stamp = `${route.fullPath}|${content}`
  if (shareTaken === stamp) return
  shareTaken = stamp
  await navigateTo({ path: '/', query: stripShareQuery(route.query), hash: route.hash }, { replace: true })
  if (!content) return
  let autosend = false
  try { autosend = localStorage.getItem(SHARE_AUTOSEND_KEY) === '1' } catch { /* private mode */ }
  text.value = content
  if (!autosend) {
    nextTick(() => composer.value?.focus?.())
    return
  }
  if (await socketReady()) {
    await start(async (k) => { await useAgentOnce(k); await chat.send({ text: content, sessionKey: k }) })
    text.value = ''
    return
  }
  const key = `session:${crypto.randomUUID()}`
  crew.stamp(key, baseAgent.value)
  sending.value = true
  try {
    const outcome = await chat.send({ text: content, sessionKey: key, newSession: true, agentId: mentionAgent.value || undefined })
    if (outcome === 'failed') { toast.error("Couldn't send it", 'The shared content was not queued.'); return }
    text.value = ''
    await navigateTo(`/c/${encodeURIComponent(key)}`)
  } finally { sending.value = false }
}
onMounted(() => { void consumePromptQuery(); void consumeShareQuery() })
watch(() => route.query.q ?? route.query.prompt, () => {
  if (!promptFromQuery(route.query)) { promptTaken = ''; return }
  void consumePromptQuery()
})
watch(() => [route.query.title, route.query.text, route.query.url], () => {
  if (!hasShareQuery(route.query)) { shareTaken = ''; return }
  void consumeShareQuery()
})

function steer() {
  const payload = {
    text: text.value.trim(),
    files: files.value.map((f) => f.file),
    model: model.value ? withReasoning(model.value, reasoning.value) : undefined,
  }
  if (!payload.text && !payload.files.length) return
  files.value.forEach((f) => URL.revokeObjectURL(f.url))
  text.value = ''
  files.value = []
  start(async (k) => { await useAgentOnce(k); await chat.steer(payload) })
}
function voice(blob: Blob) {
  voiceState.value = 'transcribing'
  // Server transcription unavailable: switch to the browser's own dictation instead of failing.
  start(async (k) => {
    try {
      await useAgentOnce(k)
      await chat.sendVoice(blob)
    } catch (e) {
      if (!sttUnavailable(e)) throw e
      requestDictation()
    }
  }).finally(() => (voiceState.value = 'idle'))
}
function pick(s: string) {
  text.value = s
  composer.value?.focus()
}
function command(action: string) {
  if (action === 'new') text.value = ''
  else toast.info('Start chatting first', 'That command works inside a conversation.')
}
</script>

<template>
  <div class="dot-grid bg-aura relative flex h-full flex-col">
    <div class="scroll-y flex min-h-0 flex-1 flex-col py-4 sm:py-6">
      <div class="mx-auto w-full max-w-3xl shrink-0 px-3 sm:px-6">
        <HomeTodayCard origin-session-key="main" />
      </div>
      <div class="flex flex-1 flex-col justify-center py-4 sm:py-8">
        <ChatEmptyState :orb-state="orbState" :level="voiceLevel" :agent-name="agentName" :agent-id="baseAgent" :user-name="userName" @pick="pick">
          <template #extras>
            <div class="mt-5 flex max-w-xl flex-wrap justify-center gap-2">
              <button type="button" class="press inline-flex h-10 items-center gap-1.5 rounded-pill border border-line bg-surface/70 px-3.5 text-[13.5px] text-muted hover:border-line-strong hover:text-fg" @click="openThemed">
                <Icon name="lucide:sparkles" class="size-4" aria-hidden="true" />New themed chat
              </button>
              <button type="button" class="press inline-flex h-10 items-center gap-1.5 rounded-pill border border-line bg-surface/70 px-3.5 text-[13.5px] text-muted hover:border-line-strong hover:text-fg" @click="openRoutine">
                <Icon name="lucide:alarm-clock" class="size-4" aria-hidden="true" />Weekly routine
              </button>
              <button type="button" class="press inline-flex h-10 items-center gap-1.5 rounded-pill border border-line bg-surface/70 px-3.5 text-[13.5px] text-muted hover:border-line-strong hover:text-fg" @click="reminderOpen = true">
                <Icon name="lucide:bell-ring" class="size-4" aria-hidden="true" />Remind me
              </button>
              <button type="button" class="press inline-flex h-10 items-center gap-1.5 rounded-pill border border-line bg-surface/70 px-3.5 text-[13.5px] text-muted hover:border-line-strong hover:text-fg" @click="openProject">
                <Icon name="lucide:folder-kanban" class="size-4" aria-hidden="true" />New project
              </button>
            </div>
          </template>
        </ChatEmptyState>
      </div>
    </div>
    <div class="mx-auto w-full max-w-3xl shrink-0 px-3 pb-3 sm:px-6 sm:pb-6">
      <ChatComposer
        ref="composer"
        v-model="text"
        v-model:files="files"
        v-model:model="model"
        v-model:reasoning="reasoning"
        v-model:agentId="mentionAgent"
        :agents="roster"
        :models="choices"
        :disabled="conn.status === 'unauthorized' || sending"
        :transcribing="voiceState === 'transcribing'"
        :placeholder="`Message ${crew.byId(baseAgent)?.name || agentName}`"
        :disabled-hint="'Sign in to send'"
        autofocus
        @send="send"
        @steer="steer"
        @voice="voice"
        @voice-level="voiceLevel = $event"
        @voice-state="voiceState = $event"
        @command="command"
      />
      <ChatTips class="mt-2 hidden sm:flex" />
    </div>

    <UiSheet v-model:open="themedOpen" title="New themed chat" description="A new thread that stays linked to your Assistant chat.">
      <div class="flex flex-col gap-3">
        <UiField label="Name"><UiInput v-model="themedName" placeholder="Plan a trip to Cyprus" autofocus aria-label="Chat name" /></UiField>
        <p class="text-[12.5px] leading-relaxed text-faint">Starts with a clean context; your Assistant’s memory still applies.</p>
        <UiButton variant="solid" icon="lucide:sparkles" :loading="startingThemed" :disabled="!themedName.trim()" @click="startThemed">Start chat</UiButton>
      </div>
    </UiSheet>

    <UiSheet v-model:open="routineOpen" title="Weekly routine" description="A scheduled check-in that runs in its own routine chat and leaves a summary on Launchpad.">
      <div class="flex flex-col gap-3">
        <UiField label="Name"><UiInput v-model="routineDraft.name" placeholder="Weekly check-in" aria-label="Routine name" /></UiField>
        <UiField label="Every Monday at"><UiInput :model-value="routineDraft.time" type="time" aria-label="Time" @update:model-value="(v) => (routineDraft.time = String(v ?? '09:00'))" /></UiField>
        <UiField label="What should it say?" hint="The message you will get when it fires"><UiTextarea v-model="routineDraft.prompt" :rows="4" /></UiField>
        <UiButton variant="solid" icon="lucide:alarm-clock" :loading="savingRoutine" @click="createWeekly">Create routine</UiButton>
      </div>
    </UiSheet>

    <UiSheet v-model:open="projectOpen" title="New project" description="Group related chats under one effort so context carries over.">
      <div class="flex flex-col gap-3">
        <UiField label="Name"><UiInput v-model="projectDraft.label" placeholder="Launch campaign" autofocus aria-label="Project name" /></UiField>
        <UiField label="What should it know?" hint="Optional context every chat in this project gets"><UiTextarea v-model="projectDraft.goal" :rows="3" placeholder="Audience, goals, links, tone…" /></UiField>
        <p class="text-[12px] text-faint">Creates a scratch folder on the server: <code class="font-mono">/data/projects/…</code></p>
        <UiButton variant="solid" icon="lucide:folder-kanban" :loading="savingProject" :disabled="!projectDraft.label.trim()" @click="createProject">Create project</UiButton>
      </div>
    </UiSheet>

    <ReminderSheet v-model:open="reminderOpen" origin-session-key="main" :prefill="text" />
  </div>
</template>