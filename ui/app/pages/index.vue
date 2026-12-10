<script setup lang="ts">
import { useModels, withReasoning } from '~/api/models'
import { useAgents } from '~/api/agents'
import { errMsg } from '~/api/shared'

useHead({ title: 'New chat' })
const chat = useChatStore()
const conn = useConnection()
const toast = useToast()
const { choices } = useModels()
const { agents: crew, setSession } = useAgents()
const mentionAgent = ref('')
// Create-with-the-crew links arrive as /?agent=<id>: pre-bind that agent for the next turn.
onMounted(() => {
  const aid = typeof route.query.agent === 'string' ? route.query.agent : ''
  if (aid) mentionAgent.value = aid
})
const route = useRoute()
// "New chat in this project" arrives as /?project=<id>: start a fresh session there.
onMounted(() => {
  const pid = typeof route.query.project === 'string' ? route.query.project : ''
  if (!pid) return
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
onMounted(() => { if (!tourDone.value) navigateTo('/welcome') })

const orbState = computed(() => {
  if (conn.status === 'unauthorized') return 'error'
  if (conn.status !== 'connected') return 'sleep'
  if (voiceState.value === 'recording') return 'listening'
  if (sending.value || voiceState.value === 'transcribing') return 'thinking'
  return text.value ? 'listening' : 'idle'
})
const userName = computed(() => (conn.identity as { user_name?: string }).user_name)
const agentName = computed(() => conn.identity.name || 'Moltis')

async function start(run: () => Promise<unknown>) {
  sending.value = true
  try {
    const key = await chat.newSession()
    const pending = run()
    await navigateTo(`/c/${encodeURIComponent(key)}`)
    await pending
  } catch (e) {
    toast.error("Couldn't send that", errMsg(e))
  } finally {
    sending.value = false
  }
}

async function useAgentOnce(key = 'main') {
  if (!mentionAgent.value) return
  try { await setSession(key, mentionAgent.value) } catch (e) { toast.error("Couldn't switch crew member", errMsg(e)) }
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
  start(async () => { await useAgentOnce(); await chat.send(payload) })
}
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
  start(async () => { await useAgentOnce(); await chat.steer(payload) })
}
function voice(blob: Blob) {
  voiceState.value = 'transcribing'
  // Server transcription unavailable: switch to the browser's own dictation instead of failing.
  start(async () => {
    try {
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
    <div class="scroll-y flex min-h-0 flex-1 flex-col justify-center py-8">
      <ChatEmptyState :orb-state="orbState" :level="voiceLevel" :agent-name="agentName" :user-name="userName" @pick="pick" />
    </div>
    <div class="mx-auto w-full max-w-3xl shrink-0 px-3 pb-3 sm:px-6 sm:pb-6">
      <ChatComposer
        ref="composer"
        v-model="text"
        v-model:files="files"
        v-model:model="model"
        v-model:reasoning="reasoning"
        v-model:agentId="mentionAgent"
        :agents="crew"
        :models="choices"
        :disabled="conn.status !== 'connected' || sending"
        :transcribing="voiceState === 'transcribing'"
        :placeholder="`Message ${agentName}`"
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
  </div>
</template>