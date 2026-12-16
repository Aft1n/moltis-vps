<script setup lang="ts">
// "Who answers" switcher. With `sessionKey` it rebinds that chat (agents.set_session) right away;
// without one it pre-binds an agent for a chat that doesn't exist yet via v-model.
import { createReusableTemplate } from '@vueuse/core'
import type { CrewMember } from '~/composables/useCrew'
import { TEAM_MODES } from '~/utils/crew'

const props = withDefaults(defineProps<{ sessionKey?: string; modelValue?: string; chip?: boolean }>(), { chip: false })
const emit = defineEmits<{ 'update:modelValue': [id: string] }>()

const crew = useCrew()
const { members, teams, all, loading } = crew
const mobile = useMediaQuery('(max-width: 639px)')
const [DefineList, ReuseList] = createReusableTemplate()

const activeId = computed(() => props.modelValue || (props.sessionKey ? crew.sessionAgentId(props.sessionKey) : crew.sessionAgentId('main')))
const active = computed(() => crew.byId(activeId.value))
const activeName = computed(() => active.value?.name || activeId.value || 'Agent')

const open = ref(false)
const switching = ref(false)
const trigger = useTemplateRef<HTMLButtonElement>('trigger')
const pop = useTemplateRef<HTMLElement>('pop')
const list = useTemplateRef<HTMLElement>('list')
const pos = reactive({ top: 0, left: 0, up: true })
const listId = useId()
const W = 340

function place() {
  const r = trigger.value?.getBoundingClientRect()
  if (!r) return
  // Above the trigger (composer); below when there's no room (header).
  pos.up = r.top > 360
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
async function pick(m: CrewMember) {
  close()
  if (m.id === activeId.value) return
  if (!props.sessionKey) return emit('update:modelValue', m.id)
  switching.value = true
  try { await crew.switchSession(props.sessionKey, m.id) } finally { switching.value = false }
}
const teamLine = (m: CrewMember) => `Team of ${m.team?.members.length ?? 0} · ${TEAM_MODES.find((t) => t.value === m.team?.mode)?.label ?? 'Delegate'}`

onClickOutside(pop, () => { if (open.value && !mobile.value) close(false) }, { ignore: [trigger] })
useEventListener('resize', () => { if (open.value && !mobile.value) close(false) })
defineExpose({ open: show, close })
</script>

<template>
  <span class="inline-flex min-w-0">
    <DefineList>
      <div ref="list" :id="listId" role="menu" aria-label="Who answers" class="flex flex-col gap-0.5" @keydown="onKey">
        <template v-if="!all.length && loading">
          <div v-for="i in 3" :key="i" class="flex items-center gap-3 px-2.5 py-2">
            <UiSkeleton class="size-8 !rounded-full" />
            <div class="flex flex-1 flex-col gap-1.5"><UiSkeleton class="h-3 w-1/3" /><UiSkeleton class="h-2.5 w-2/3" /></div>
          </div>
        </template>
        <UiEmpty v-else-if="!all.length" compact icon="lucide:users-round" title="No crew yet" text="Add agents with their own instructions, tools and model.">
          <template #action><UiButton variant="soft" size="sm" icon="lucide:plus" to="/agents" @click="close(false)">Set up crew</UiButton></template>
        </UiEmpty>
        <template v-for="group in (all.length ? [members, teams] : [])" :key="group === teams ? 'teams' : 'crew'">
          <p v-if="group === teams && teams.length" class="mt-1 border-t border-line px-2.5 pt-2.5 pb-1 text-[12px] font-medium text-faint">Teams</p>
          <button
            v-for="m in group"
            :key="m.id"
            type="button"
            role="menuitemradio"
            :aria-checked="m.id === activeId"
            :class="['flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors focus:outline-none', m.id === activeId ? 'bg-surface-2' : 'hover:bg-surface-2 focus:bg-surface-2']"
            @click="pick(m)"
          >
            <UiAgentAvatar :id="m.id" :name="m.name" :size="32" accent />
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-1.5">
                <Icon v-if="m.team" name="lucide:users-round" class="size-3.5 shrink-0" :style="{ color: m.color }" aria-hidden="true" />
                <span class="truncate text-[14px] font-medium text-fg">{{ m.name }}</span>
              </span>
              <span class="block truncate text-[12.5px] text-muted">{{ m.team ? teamLine(m) : m.role || (m.isDefault ? 'Default assistant' : '') }}</span>
              <span v-if="m.caps.length" class="mt-1 flex gap-1 overflow-hidden">
                <span v-for="c in m.caps.slice(0, 3)" :key="c.key" class="inline-flex h-5 shrink-0 items-center gap-1 rounded-pill bg-surface-3 px-1.5 text-[11px] text-muted">
                  <Icon :name="c.icon" class="size-3" aria-hidden="true" />{{ c.label }}
                </span>
              </span>
            </span>
            <Icon v-if="m.id === activeId" name="lucide:check" class="size-4 shrink-0 text-accent" aria-hidden="true" />
          </button>
        </template>
        <div class="mt-1 flex items-center gap-1 border-t border-line pt-1.5">
          <NuxtLink to="/agents" class="press flex h-9 flex-1 items-center gap-1.5 rounded-xl px-2.5 text-[13px] text-muted hover:bg-surface-2 hover:text-fg" @click="close(false)">
            <Icon name="lucide:settings-2" class="size-4" aria-hidden="true" />Manage crew
          </NuxtLink>
          <NuxtLink to="/agents?team=new" class="press flex h-9 flex-1 items-center gap-1.5 rounded-xl px-2.5 text-[13px] text-muted hover:bg-surface-2 hover:text-fg" @click="close(false)">
            <Icon name="lucide:users-round" class="size-4" aria-hidden="true" />New team
          </NuxtLink>
        </div>
      </div>
    </DefineList>

    <button
      ref="trigger"
      type="button"
      :class="['press flex h-11 min-w-0 items-center gap-1 rounded-pill text-[13px] font-medium text-muted hover:bg-surface-3 hover:text-fg', chip ? 'max-w-32 pr-1.5 pl-1' : 'max-w-44 gap-1.5 pr-2.5 pl-1.5']"
      :aria-label="`Answering: ${activeName}. Change who answers`"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? listId : undefined"
      @click="show"
    >
      <UiAgentAvatar :id="activeId" :name="activeName" :size="chip ? 18 : 22" accent :busy="switching" />
      <span :class="['min-w-0 truncate', !chip && 'max-sm:hidden']">{{ activeName }}</span>
      <Icon name="lucide:chevron-down" :class="['shrink-0 opacity-60', chip ? 'size-3' : 'size-3.5']" aria-hidden="true" />
    </button>

    <UiSheet v-if="mobile" v-model:open="open" side="bottom" title="Who answers">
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
