<script setup lang="ts">
// Crew tab: who answers this chat, how each agent was used here, live delegations, and who can take over.
import type { ChatMessage } from '~/api/chat'
import { useSessions } from '~/api/sessions'
import { TEAM_MODES, crewColor } from '~/utils/crew'
import { SIDECHAT_PREFIX } from '~/utils/ephemeral'

const props = defineProps<{ sessionKey: string; messages: ChatMessage[] }>()

const crew = useCrew()
const current = computed(() => crew.sessionAgent(props.sessionKey))
const busy = computed(() => {
  const last = props.messages.at(-1)
  return !!last && (!!last.streaming || last.tool?.status === 'running')
})
// Plain-text excerpt of the soul: headings and markdown marks are dropped so it reads as a sentence, not source.
const brief = computed(() => {
  const strip = (l: string) => l
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/(^|\s)[*_]([^*_\n]+)[*_](?=\s|[.,;:!?]|$)/g, '$1$2')
    .replace(/^\s*(?:[-*+>]|\d+\.)\s+/, '')
  const lines = (current.value?.soul ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  const body = lines.filter((l) => !/^#{1,6}\s/.test(l))
  const s = (body.length ? body : lines.map((l) => l.replace(/^#{1,6}\s+/, ''))).map(strip).join(' ').replace(/\s+/g, ' ').trim()
  return s.length > 140 ? `${s.slice(0, 140).trimEnd()}…` : s
})

// ── usage ──
const usage = computed(() => crew.usage(props.sessionKey, props.messages))
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
onMounted(() => { tick = setInterval(() => { now.value = Date.now() }, 30_000) })
onBeforeUnmount(() => clearInterval(tick))
function ago(at: number) {
  const s = Math.max(0, (now.value - at) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
function counts(u: { replies: number; tools: number; delegated: number }) {
  return [
    u.replies && plural(u.replies, 'reply', 'replies'),
    u.tools && plural(u.tools, 'tool call', 'tool calls'),
    u.delegated && `asked ${u.delegated}×`,
  ].filter(Boolean).join(' · ')
}

// ── recent chats with the on-duty agent (lead's own only) ──
const sessions = useSessions()
const recent = computed(() => {
  const id = current.value?.id
  if (!id) return []
  return sessions.sessions.value
    .filter((s) => s.key !== props.sessionKey && !s.archived && s.kind !== 'cron'
      && !(s.label || '').startsWith(SIDECHAT_PREFIX) && crew.sessionAgentId(s.key) === id)
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
})
const oneLine = (s: string | null) => (s || '').replace(/\s+/g, ' ').trim()

// ── team + live delegations ──
const team = computed(() => current.value?.team ?? null)
const modeLabel = computed(() => TEAM_MODES.find((m) => m.value === team.value?.mode)?.label ?? '')
const delegations = computed(() => props.messages
  .filter((m) => m.tool?.name === 'spawn_agent' && typeof m.tool.args?.preset === 'string')
  .map((m) => {
    const t = m.tool!
    const task = String(t.args.task ?? '').replace(/\s+/g, ' ').trim()
    return {
      id: t.id || m.id,
      agentId: t.args.preset as string,
      task: task.length > 80 ? `${task.slice(0, 80).trimEnd()}…` : task,
      status: t.status,
      hasResult: t.result != null,
    }
  })
  .slice(-12))
const STATUS = {
  running: { dot: 'bg-accent animate-pulse', label: 'Working' },
  ok: { dot: 'bg-success', label: 'Done' },
  error: { dot: 'bg-danger', label: 'Failed' },
  rejected: { dot: 'bg-danger', label: 'Rejected' },
} as const

// ── switch ──
const others = computed(() => crew.all.value.filter((m) => m.id !== current.value?.id))
const switching = ref<string | null>(null)
async function switchTo(id: string) {
  if (switching.value) return
  switching.value = id
  try { await crew.switchSession(props.sessionKey, id) } finally { switching.value = null }
}
</script>

<template>
  <div class="flex flex-col">
    <!-- loading -->
    <div v-if="crew.loading.value && !crew.all.value.length" class="divide-y divide-line" aria-busy="true">
      <div v-for="i in 4" :key="i" class="flex items-center gap-3 px-4 py-3">
        <UiSkeleton class="size-9 shrink-0 !rounded-full" />
        <div class="flex flex-1 flex-col gap-2">
          <UiSkeleton class="h-3 w-1/3" />
          <UiSkeleton class="h-3 w-2/3" />
        </div>
      </div>
    </div>

    <UiEmpty v-else-if="!crew.all.value.length" compact icon="lucide:users-round" title="No crew yet" text="Create agents with their own instructions, model and tools, then bring them into any chat.">
      <template #action><UiButton size="sm" to="/agents" icon="lucide:plus">Set up crew</UiButton></template>
    </UiEmpty>

    <template v-else>
      <!-- on duty -->
      <section v-if="current" aria-labelledby="crew-duty" class="border-b border-line px-4 py-4">
        <h3 id="crew-duty" class="sr-only">On duty</h3>
        <div class="flex items-start gap-3">
          <UiAgentAvatar :id="current.id" :name="current.name" :size="44" accent :busy="busy" />
          <div class="min-w-0 flex-1">
            <div class="flex items-baseline gap-2">
              <span class="truncate text-[15px] font-semibold" :style="{ color: current.color }">{{ current.name }}</span>
              <span v-if="busy" class="text-[12px] text-faint">replying…</span>
              <NuxtLink to="/agents" class="ml-auto shrink-0 rounded-md text-[13px] text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent">Edit</NuxtLink>
            </div>
            <p v-if="current.role" class="truncate text-[13px] text-muted">{{ current.role }}</p>
            <div v-if="current.caps.length || current.preset.model" class="mt-2 flex flex-wrap gap-1.5">
              <span v-for="c in current.caps" :key="c.key" class="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-[12px] text-muted">
                <Icon :name="c.icon" class="size-3.5" aria-hidden="true" />{{ c.label }}
              </span>
              <span v-if="current.preset.model && !current.caps.some((c) => c.key === 'model')" class="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-[12px] text-muted">
                <Icon name="lucide:cpu" class="size-3.5" aria-hidden="true" />{{ current.preset.model }}
              </span>
            </div>
            <p v-if="brief" class="mt-2 line-clamp-2 text-[13px] leading-snug text-faint">{{ brief }}</p>
          </div>
        </div>
      </section>

      <!-- recent chats with this agent -->
      <section v-if="current" aria-labelledby="crew-recent" class="border-b border-line">
        <h3 id="crew-recent" class="px-4 pt-3 pb-1 text-[13px] font-medium text-fg">
          Recent chats with {{ current.name }} <span v-if="recent.length" class="text-faint">{{ recent.length }}</span>
        </h3>
        <p v-if="!recent.length" class="px-4 pb-3 text-[13px] text-muted">No other chats with {{ current.name }} yet.</p>
        <ul v-else class="divide-y divide-line">
          <li v-for="s in recent.slice(0, 6)" :key="s.key">
            <NuxtLink
              :to="`/c/${encodeURIComponent(s.key)}`"
              class="flex min-h-11 flex-col justify-center px-4 py-2 hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
            >
              <span class="flex items-center gap-2">
                <span class="min-w-0 flex-1 truncate text-[13px] text-fg" :class="s.unread && 'font-semibold'">{{ s.title }}</span>
                <span v-if="s.unread" class="size-2 shrink-0 rounded-full bg-accent" aria-label="Unread" role="img" />
                <time class="shrink-0 text-[12px] text-faint tabular-nums" :datetime="new Date(s.updatedAt || s.createdAt).toISOString()">{{ ago(s.updatedAt || s.createdAt) }}</time>
              </span>
              <span v-if="oneLine(s.preview) && oneLine(s.preview) !== s.title" class="truncate text-[12px] text-muted">{{ oneLine(s.preview) }}</span>
            </NuxtLink>
          </li>
        </ul>
        <div class="flex px-4 py-2">
          <NuxtLink
            :to="{ path: '/', query: { agent: current.id } }"
            class="inline-flex min-h-8 items-center gap-1.5 rounded-md text-[13px] text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <Icon name="lucide:square-pen" class="size-3.5" aria-hidden="true" />New chat with {{ current.name }}
          </NuxtLink>
        </div>
      </section>

      <!-- team -->
      <section v-if="team" aria-labelledby="crew-team" class="border-b border-line px-4 py-3">
        <h3 id="crew-team" class="flex items-baseline gap-2 text-[13px] font-medium text-fg">
          Team <span class="text-faint">{{ modeLabel }}</span>
        </h3>
        <p v-if="team.goal" class="mt-1 text-[13px] text-muted">{{ team.goal }}</p>
        <ul class="mt-2 flex flex-wrap gap-1.5" aria-label="Team members">
          <li v-for="mid in team.members" :key="mid">
            <UiTooltip :text="crew.byId(mid)?.name || mid">
              <UiAgentAvatar :id="mid" :name="crew.byId(mid)?.name || mid" :size="28" accent />
            </UiTooltip>
          </li>
        </ul>
      </section>

      <!-- delegations -->
      <section v-if="delegations.length" aria-labelledby="crew-acts" class="border-b border-line">
        <h3 id="crew-acts" class="px-4 pt-3 pb-1 text-[13px] font-medium text-fg">
          Delegated work <span class="text-faint">{{ delegations.length }}</span>
        </h3>
        <ul class="divide-y divide-line" aria-live="polite">
          <li v-for="d in delegations" :key="d.id" class="flex min-h-11 items-center gap-3 px-4 py-2">
            <UiAgentAvatar :id="d.agentId" :name="crew.byId(d.agentId)?.name || d.agentId" :size="28" :busy="d.status === 'running'" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[13px] font-medium" :style="{ color: crewColor(d.agentId) }">{{ crew.byId(d.agentId)?.name || d.agentId }}</p>
              <p v-if="d.task" class="truncate text-[12px] text-muted">{{ d.task }}</p>
            </div>
            <span class="flex shrink-0 items-center gap-1.5 text-[12px] text-faint">
              <span :class="['size-2 rounded-full', STATUS[d.status].dot]" aria-hidden="true" />
              {{ d.status === 'ok' && d.hasResult ? 'Result in' : STATUS[d.status].label }}
            </span>
          </li>
        </ul>
      </section>

      <!-- usage -->
      <section v-if="usage.length" aria-labelledby="crew-used" class="border-b border-line">
        <h3 id="crew-used" class="px-4 pt-3 pb-1 text-[13px] font-medium text-fg">
          Used in this chat <span class="text-faint">{{ usage.length }}</span>
        </h3>
        <ul class="divide-y divide-line">
          <li v-for="u in usage" :key="u.agentId" class="flex min-h-11 items-center gap-3 px-4 py-2">
            <UiAgentAvatar :id="u.agentId" :name="crew.byId(u.agentId)?.name || u.agentId" :size="28" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[13px] font-medium text-fg">{{ crew.byId(u.agentId)?.name || u.agentId }}</p>
              <p class="truncate text-[12px] text-muted">
                <template v-if="u.delegated && u.agentId !== current?.id">Asked by the lead<template v-if="counts(u)"> · </template></template>{{ counts(u) }}
              </p>
            </div>
            <time v-if="u.lastAt" class="shrink-0 text-[12px] text-faint tabular-nums" :datetime="new Date(u.lastAt).toISOString()">{{ ago(u.lastAt) }}</time>
          </li>
        </ul>
      </section>

      <!-- switch -->
      <section v-if="others.length" aria-labelledby="crew-switch" class="border-b border-line">
        <h3 id="crew-switch" class="px-4 pt-3 pb-1 text-[13px] font-medium text-fg">
          Switch to <span class="text-faint">{{ others.length }}</span>
        </h3>
        <ul class="divide-y divide-line">
          <li v-for="m in others" :key="m.id">
            <button
              type="button"
              class="press flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none disabled:opacity-60"
              :disabled="!!switching"
              :aria-busy="switching === m.id || undefined"
              :aria-label="`Switch this chat to ${m.name}`"
              @click="switchTo(m.id)"
            >
              <UiAgentAvatar :id="m.id" :name="m.name" :size="28" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-[13px] font-medium text-fg">{{ m.name }}</span>
                <span v-if="m.role" class="block truncate text-[12px] text-muted">{{ m.role }}</span>
              </span>
              <span class="hidden shrink-0 gap-1 min-[400px]:flex">
                <span v-for="c in m.caps.slice(0, 2)" :key="c.key" class="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] text-muted">
                  <Icon :name="c.icon" class="size-3" aria-hidden="true" />{{ c.label }}
                </span>
              </span>
              <UiSpinner v-if="switching === m.id" :size="14" />
              <Icon v-else name="lucide:arrow-right-left" class="size-4 shrink-0 text-faint" aria-hidden="true" />
            </button>
          </li>
        </ul>
      </section>

      <div class="flex flex-wrap gap-2 px-4 py-4">
        <UiButton size="sm" variant="soft" to="/agents" icon="lucide:users-round">Manage crew</UiButton>
        <UiButton size="sm" variant="soft" to="/agents?team=new" icon="lucide:plus">New team</UiButton>
      </div>
    </template>
  </div>
</template>
