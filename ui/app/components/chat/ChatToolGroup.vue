<script setup lang="ts">
// Consecutive tool steps folded into one card; click (or Enter) to expand each step.
import type { ChatMessage } from '~/api/chat'
import { isHiddenTool } from '~/utils/tool-filter'

const props = defineProps<{
  msgs: ChatMessage[]
  sessionKey: string
  agentEmoji?: string
  live?: boolean
}>()
const emit = defineEmits<{
  image: [url: string, all: { url: string; name?: string }[]]
  dismiss: [id: string]
}>()

// Browser steps are filtered here too, so a group can never count or expand them.
const visible = computed(() => props.msgs.filter((m) => !(m.role === 'tool' && isHiddenTool(m.tool?.name))))
// Always folded: a run is a quiet line, not a card. The user expands it when they care.
const open = ref(false)
const running = computed(() => visible.value.some((m) => m.tool?.status === 'running'))
const lastLabel = computed(() => visible.value.at(-1)?.tool?.summary || visible.value.at(-1)?.tool?.name || 'step')
const allImages = computed(() => visible.value.flatMap((m) => (m.images ?? []).map((i) => ({ url: i.url, name: i.name }))))

// Two or more delegations in one run = the team at work: show who, stacked, instead of "N steps".
const crew = useCrew()
const spawns = computed(() => visible.value.filter((m) => m.tool?.name === 'spawn_agent'))
const team = computed(() => {
  const out = new Map<string, boolean>()
  for (const m of spawns.value) {
    const id = typeof m.tool?.args?.preset === 'string' ? m.tool.args.preset : ''
    if (id) out.set(id, (out.get(id) ?? false) || m.tool?.status === 'running')
  }
  return [...out].map(([id, busy]) => ({ id, busy, name: crew.byId(id)?.name || id }))
})
const isTeam = computed(() => spawns.value.length > 1 && team.value.length > 0)
</script>

<template>
  <div v-if="visible.length" class="min-w-0">
    <button
      type="button"
      :aria-expanded="open"
      class="press flex min-h-9 w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[13px] font-medium transition-colors hover:bg-surface-2"
      :class="running ? 'text-muted hover:text-fg' : 'text-faint hover:text-muted'"
      @click="open = !open"
    >
      <span v-if="isTeam" class="flex shrink-0 -space-x-2">
        <UiAgentAvatar v-for="m in team.slice(0, 4)" :key="m.id" :id="m.id" :name="m.name" :size="22" :busy="m.busy" ring />
      </span>
      <span v-else class="grid size-4 shrink-0 place-items-center">
        <UiSpinner v-if="running" :size="12" />
        <Icon v-else name="lucide:layers" class="size-3.5" aria-hidden="true" />
      </span>
      <span v-if="isTeam" class="min-w-0 flex-1 truncate">
        Team at work
        <span class="opacity-80">· {{ team.length }} member{{ team.length === 1 ? '' : 's' }}</span>
      </span>
      <span v-else class="min-w-0 flex-1 truncate">
        {{ running ? 'Working' : `${visible.length} ${visible.length === 1 ? 'step' : 'steps'}` }}
        <span class="opacity-80">· {{ lastLabel }}</span>
      </span>
      <Icon :name="open ? 'lucide:chevron-up' : 'lucide:chevron-down'" class="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
    </button>
    <div v-if="open" class="flex flex-col gap-0.5 pl-4">
      <ChatMessage
        v-for="m in visible"
        :key="m.id"
        :msg="m"
        :session-key="sessionKey"
        :agent-emoji="agentEmoji"
        :show-avatar="false"
        :can-retry="false"
        @image="(u, all) => emit('image', u, all ?? allImages)"
        @dismiss="emit('dismiss', m.id)"
      />
      <button
        v-if="allImages.length"
        type="button"
        class="text-left text-[12px] text-accent underline-offset-2 hover:underline"
        @click="emit('image', allImages[0]!.url, allImages)"
      >
        View {{ allImages.length }} screenshot{{ allImages.length === 1 ? '' : 's' }}
      </button>
    </div>
  </div>
</template>
