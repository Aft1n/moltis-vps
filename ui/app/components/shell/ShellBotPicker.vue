<script setup lang="ts">
// One round button for the bot filter where the full row doesn't fit (phone drawer, folded sidebar). Shows the
// selected bot (the orb for All) and opens every bot with its recent-chat count: popover on ≥640px, sheet on phones.
import { createReusableTemplate } from '@vueuse/core'
import type { CrewMember } from '~/composables/useCrew'
import { useSessions } from '~/api/sessions'
import { useBotFilter, botScope } from '~/composables/useBotFilter'

const crew = useCrew()
const { members, teams, all, loading, defaultId } = crew
const { botId, select } = useBotFilter()
const { sessions } = useSessions()
const mobile = useMediaQuery('(max-width: 639px)')
const [DefineList, ReuseList] = createReusableTemplate()
const bot = computed(() => crew.byId(botId.value))

// Recent (loaded, not archived) chats per agent id.
const counts = computed(() => {
  const out = new Map<string, number>()
  for (const s of sessions.value) {
    if (s.kind === 'main' || s.archived) continue
    const id = s.agentId || s.agent_id || defaultId.value
    out.set(id, (out.get(id) ?? 0) + 1)
  }
  return out
})
const total = computed(() => [...counts.value.values()].reduce((a, b) => a + b, 0))
const countOf = (m: CrewMember) => botScope(m).reduce((n, id) => n + (counts.value.get(id) ?? 0), 0)
const teamMembers = (m: CrewMember) => (m.team?.members ?? []).map((id) => crew.byId(id)).filter((x): x is CrewMember => !!x).slice(0, 4)

const open = ref(false)
const trigger = useTemplateRef<HTMLButtonElement>('trigger')
const pop = useTemplateRef<HTMLElement>('pop')
const list = useTemplateRef<HTMLElement>('list')
const pos = reactive({ top: 0, left: 0, up: false })
const listId = useId()
const W = 320

function place() {
  const r = trigger.value?.getBoundingClientRect()
  if (!r) return
  pos.up = r.bottom + 420 > window.innerHeight && r.top > 420
  pos.top = pos.up ? r.top - 8 : r.bottom + 8
  pos.left = Math.max(8, Math.min(r.left, window.innerWidth - Math.min(W, window.innerWidth - 16) - 8))
}
const items = () => [...(list.value?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])]
async function show() {
  if (open.value) return close()
  if (!mobile.value) place()
  open.value = true
  await nextTick()
  // The sheet animates in; wait a frame so focus lands inside it.
  requestAnimationFrame(() => (items().find((el) => el.getAttribute('aria-checked') === 'true') ?? items()[0])?.focus())
}
function close(refocus = true) {
  open.value = false
  if (refocus) nextTick(() => trigger.value?.focus())
}
function onKey(e: KeyboardEvent) {
  const els = items()
  const i = els.indexOf(document.activeElement as HTMLElement)
  if (e.key === 'ArrowDown') { e.preventDefault(); els[(i + 1) % els.length]?.focus() }
  else if (e.key === 'ArrowUp') { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus() }
  else if (e.key === 'Home') { e.preventDefault(); els[0]?.focus() }
  else if (e.key === 'End') { e.preventDefault(); els[els.length - 1]?.focus() }
  else if (e.key === 'Escape') { e.preventDefault(); close() }
}
function pick(id: string | null) {
  close()
  if (id !== (bot.value?.id ?? null)) select(id)
}

onClickOutside(pop, () => { if (open.value && !mobile.value) close(false) }, { ignore: [trigger] })
useEventListener('resize', () => { if (open.value && !mobile.value) close(false) })
</script>

<template>
  <span class="inline-flex">
    <DefineList>
      <div ref="list" :id="listId" role="menu" aria-label="Show chats with" class="flex flex-col gap-0.5" @keydown="onKey">
        <button
          type="button"
          role="menuitemradio"
          :aria-checked="!bot"
          :class="['flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors focus:outline-none', !bot ? 'bg-surface-2' : 'hover:bg-surface-2 focus:bg-surface-2']"
          @click="pick(null)"
        >
          <span class="grid size-8 shrink-0 place-items-center rounded-full border border-line bg-surface-2"><UiOrb :size="22" state="idle" /></span>
          <span class="min-w-0 flex-1 truncate text-[14px] font-medium text-fg">All chats</span>
          <span class="shrink-0 text-[12px] text-faint tabular-nums">{{ total }}</span>
          <Icon name="lucide:check" :class="['size-4 shrink-0 text-accent', bot && 'invisible']" aria-hidden="true" />
        </button>

        <template v-if="!all.length && loading">
          <div v-for="i in 3" :key="i" class="flex items-center gap-3 px-2.5 py-2">
            <UiSkeleton class="size-8 !rounded-full" />
            <div class="flex flex-1 flex-col gap-1.5"><UiSkeleton class="h-3 w-1/3" /><UiSkeleton class="h-2.5 w-2/3" /></div>
          </div>
        </template>
        <UiEmpty v-else-if="!all.length" compact icon="lucide:users-round" title="No crew yet" text="Add bots with their own voice, tools and model.">
          <template #action><UiButton variant="soft" size="sm" icon="lucide:plus" to="/agents" @click="close(false)">Create your crew</UiButton></template>
        </UiEmpty>

        <template v-for="group in [members, teams]" :key="group === teams ? 'teams' : 'crew'">
          <p v-if="group === teams && teams.length" class="mt-1 border-t border-line px-2.5 pt-2.5 pb-1 text-[12px] font-medium text-faint">Teams</p>
          <button
            v-for="m in group"
            :key="m.id"
            type="button"
            role="menuitemradio"
            :aria-checked="bot?.id === m.id"
            :class="['flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors focus:outline-none', bot?.id === m.id ? 'bg-surface-2' : 'hover:bg-surface-2 focus:bg-surface-2']"
            @click="pick(m.id)"
          >
            <UiAgentAvatar :id="m.id" :name="m.name" :size="32" :accent="bot?.id === m.id" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[14px] font-medium text-fg">{{ m.name }}</span>
              <span v-if="m.team" class="mt-0.5 flex items-center gap-1.5">
                <span class="flex -space-x-1">
                  <UiAgentAvatar v-for="p in teamMembers(m)" :key="p.id" :id="p.id" :name="p.name" :size="16" ring />
                </span>
                <span class="truncate text-[12.5px] text-muted">Team of {{ m.team.members.length }}</span>
              </span>
              <span v-else-if="m.role" class="block truncate text-[12.5px] text-muted">{{ m.role }}</span>
            </span>
            <span class="shrink-0 text-[12px] text-faint tabular-nums" :aria-label="`${countOf(m)} recent chats`">{{ countOf(m) }}</span>
            <Icon name="lucide:check" :class="['size-4 shrink-0 text-accent', bot?.id !== m.id && 'invisible']" aria-hidden="true" />
          </button>
        </template>

        <div class="mt-1 border-t border-line pt-1.5">
          <NuxtLink to="/agents" class="press flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[13px] text-muted hover:bg-surface-2 hover:text-fg" @click="close(false)">
            <Icon name="lucide:users-round" class="size-4" aria-hidden="true" />Manage crew
          </NuxtLink>
        </div>
      </div>
    </DefineList>

    <button
      ref="trigger"
      type="button"
      class="press relative grid size-11 shrink-0 place-items-center rounded-full border border-line bg-surface-2 hover:border-accent/60"
      :aria-label="bot ? `Showing chats with ${bot.name}. Choose a bot` : 'Showing all chats. Choose a bot'"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? listId : undefined"
      @click="show"
    >
      <UiAgentAvatar v-if="bot" :id="bot.id" :name="bot.name" :size="34" accent />
      <UiOrb v-else :size="28" state="idle" />
      <span class="absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center rounded-full bg-surface-3 text-muted ring-2 ring-[var(--c-bg)]" aria-hidden="true">
        <Icon name="lucide:chevron-down" class="size-3" />
      </span>
    </button>

    <UiSheet v-if="mobile" v-model:open="open" side="bottom" title="Show chats with">
      <ReuseList />
    </UiSheet>
    <Teleport v-else to="body">
      <Transition name="pop">
        <div
          v-if="open"
          ref="pop"
          class="fixed z-[var(--z-menu)] scroll-y max-h-[min(28rem,70dvh)] rounded-xl bg-surface p-1.5 shadow-lift"
          :style="{ top: `${pos.top}px`, left: `${pos.left}px`, width: `min(${W}px, calc(100vw - 16px))`, translate: pos.up ? '0 -100%' : undefined, transformOrigin: pos.up ? 'bottom left' : 'top left' }"
        >
          <ReuseList />
        </div>
      </Transition>
    </Teleport>
  </span>
</template>
