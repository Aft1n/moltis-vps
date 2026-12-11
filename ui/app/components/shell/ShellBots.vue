<script setup lang="ts">
// Sidebar bots row: All, each persona, each team, then Manage crew. Picking one filters the chat list to that
// bot's chats and makes New chat start with it; a team also opens a one-level tree of its members.
// Keyboard: a roving-tabindex toolbar (arrows, Home/End).
import type { CrewMember } from '~/composables/useCrew'
import { useSessions } from '~/api/sessions'
import { useBotFilter, botScope } from '~/composables/useBotFilter'

const crew = useCrew()
const { members, teams, loading, defaultId } = crew
const { botId, select, clear } = useBotFilter()
const { sessions } = useSessions()
const route = useRoute()

const roster = computed(() => [...members.value, ...teams.value])
const bot = computed(() => crew.byId(botId.value))
const roleOf = (m: CrewMember) => m.role || (m.team ? `Team of ${m.team.members.length}` : '')

// The team whose tree is open stays open while you move between its members.
const teamCtx = ref<string | null>(null)
watch(bot, (b) => { if (b?.team) teamCtx.value = b.id }, { immediate: true })
const tree = computed(() => {
  const t = crew.byId(teamCtx.value)
  return t?.team && bot.value && botScope(t).includes(bot.value.id) ? t : null
})
const treeMembers = computed(() => (tree.value?.team?.members ?? []).map((id) => crew.byId(id)).filter((m): m is CrewMember => !!m).slice(0, 8))

// Agent id → whether one of its chats is replying (present = its chat is open or replying).
const activeKey = computed(() => (route.path.startsWith('/c/') ? decodeURIComponent(String(route.params.key ?? '')) : ''))
const live = computed(() => {
  const out = new Map<string, boolean>()
  for (const s of sessions.value) {
    if (!s.replying && s.key !== activeKey.value) continue
    const id = s.agentId || s.agent_id || defaultId.value
    out.set(id, !!out.get(id) || s.replying)
  }
  return out
})

// Roving tabindex: All = 0, roster = 1…n, Manage crew = n + 1.
const bar = useTemplateRef<HTMLElement>('bar')
const focusAt = ref(-1)
watch(botId, () => { focusAt.value = -1 })
const tab = (i: number) => (i === (focusAt.value < 0 ? (bot.value ? roster.value.indexOf(bot.value) + 1 : 0) : focusAt.value) ? 0 : -1)
function onKey(e: KeyboardEvent) {
  const els = [...(bar.value?.querySelectorAll<HTMLElement>('[data-bot]') ?? [])]
  const i = els.indexOf(document.activeElement as HTMLElement)
  if (i < 0) return
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: els.length - 1 }[e.key]
  if (next === undefined) return
  e.preventDefault()
  focusAt.value = (next + els.length) % els.length
  els[focusAt.value]?.focus()
}
</script>

<template>
  <div class="shrink-0">
    <div v-if="loading && !roster.length" class="flex gap-1.5 px-3 py-1.5" aria-hidden="true">
      <UiSkeleton v-for="i in 4" :key="i" class="size-[34px] !rounded-full" />
    </div>
    <NuxtLink v-else-if="!roster.length" to="/agents" class="press mx-3 mb-1 flex h-9 items-center gap-2 rounded-xl px-2 text-[13px] text-muted hover:bg-surface-2 hover:text-fg">
      <Icon name="lucide:users-round" class="size-4" aria-hidden="true" />Create your crew
    </NuxtLink>
    <div v-else ref="bar" role="toolbar" aria-label="Bots" class="flex items-center gap-1 py-1.5 pr-3 pl-3" @keydown="onKey">
      <div class="bots flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 pr-2">
      <UiTooltip text="All chats" side="bottom">
        <button
          data-bot
          type="button"
          :tabindex="tab(0)"
          :aria-pressed="!bot"
          aria-label="All chats"
          :class="['press grid size-[34px] shrink-0 place-items-center rounded-full border border-line bg-surface-2 transition-opacity', bot ? 'opacity-60 hover:opacity-100' : 'ring-2 ring-accent ring-offset-2 ring-offset-[var(--c-bg)]']"
          @click="clear()"
        >
          <UiOrb :size="24" state="idle" />
        </button>
      </UiTooltip>
      <UiTooltip v-for="(m, i) in roster" :key="m.id" :text="roleOf(m) ? `${m.name} · ${roleOf(m)}` : m.name" side="bottom">
        <button
          data-bot
          type="button"
          :tabindex="tab(i + 1)"
          :aria-pressed="bot?.id === m.id"
          :aria-label="m.team ? `${m.name}, team` : m.name"
          :class="['press relative grid size-[34px] shrink-0 place-items-center rounded-full transition-opacity', bot && bot.id !== m.id && 'opacity-60 hover:opacity-100']"
          @click="select(m.id)"
        >
          <UiAgentAvatar :id="m.id" :name="m.name" :size="34" :accent="bot?.id === m.id" />
          <span v-if="m.team" class="absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full bg-surface-3 text-muted ring-2 ring-[var(--c-bg)]" aria-hidden="true">
            <Icon name="lucide:users-round" class="size-2.5" />
          </span>
          <span
            v-if="live.has(m.id)"
            :class="['absolute -top-px -right-px size-2.5 rounded-full ring-2 ring-[var(--c-bg)]', live.get(m.id) && 'motion-safe:animate-pulse']"
            :style="{ background: m.color }"
            aria-hidden="true"
          />
        </button>
      </UiTooltip>
      </div>
      <UiTooltip text="Manage crew" side="bottom">
        <NuxtLink
          data-bot
          to="/agents"
          :tabindex="tab(roster.length + 1)"
          aria-label="Manage crew"
          class="press grid size-[34px] shrink-0 place-items-center rounded-full border border-dashed border-line-strong text-muted hover:border-accent hover:text-fg"
        >
          <Icon name="lucide:users-round" class="size-4" aria-hidden="true" />
        </NuxtLink>
      </UiTooltip>
    </div>

    <div v-if="bot" class="flex items-center gap-2 pr-2 pb-1 pl-4">
      <UiAgentAvatar :id="bot.id" :name="bot.name" :size="20" />
      <p class="min-w-0 flex-1 truncate text-[13px]">
        <span class="font-medium" :style="{ color: bot.color }">{{ bot.name }}</span><span v-if="roleOf(bot)" class="text-faint"> · {{ roleOf(bot) }}</span>
      </p>
      <NuxtLink to="/agents" class="shrink-0 rounded-md px-1 text-[12px] text-muted underline-offset-2 hover:text-fg hover:underline">Edit</NuxtLink>
      <button type="button" class="press grid size-7 shrink-0 place-items-center rounded-pill text-faint hover:bg-surface-2 hover:text-fg" aria-label="Show all chats" @click="clear()">
        <Icon name="lucide:x" class="size-3.5" aria-hidden="true" />
      </button>
    </div>
    <ul v-if="tree && treeMembers.length" class="mb-1 ml-[25px] flex flex-col gap-px border-l border-line pr-3 pl-2" :aria-label="`${tree.name} members`">
      <li v-for="m in treeMembers" :key="m.id" class="relative before:absolute before:top-1/2 before:-left-2 before:h-px before:w-1.5 before:bg-line">
        <button
          type="button"
          :aria-pressed="bot?.id === m.id"
          :class="['press flex h-8 w-full items-center gap-2 rounded-lg px-1.5 text-left text-[13px] transition-colors', bot?.id === m.id ? 'bg-surface-2 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg']"
          @click="select(bot?.id === m.id ? tree!.id : m.id)"
        >
          <UiAgentAvatar :id="m.id" :name="m.name" :size="18" :accent="bot?.id === m.id" />
          <span class="truncate">{{ m.name }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.bots {
  scrollbar-width: none;
  mask-image: linear-gradient(to right, #000 calc(100% - 14px), transparent);
}
.bots::-webkit-scrollbar { display: none; }
</style>
