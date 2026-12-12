<script setup lang="ts">
// Overview board: Now + Needs you stay pinned while the plan, timeline, output, vitals and setup scroll beneath.
// Each section renders only when it has something real to show.
import type { OverviewModel } from '~/utils/overview'
import OverviewNow from './OverviewNow.vue'
import OverviewNeeds from './OverviewNeeds.vue'
import OverviewPlan from './OverviewPlan.vue'
import OverviewTimeline from './OverviewTimeline.vue'
import OverviewProduced from './OverviewProduced.vue'
import OverviewStats from './OverviewStats.vue'

const props = defineProps<{ model: OverviewModel; sessionKey: string }>()
const emit = defineEmits<{
  jump: [msgId: string]
  tab: [tab: 'crew' | 'artifacts' | 'threads' | 'plans']
  action: [text: string]
  image: [url: string]
  btw: []
}>()

const chat = useChatStore()
// Context usage is tracked for the open chat only.
const context = computed(() => (chat.activeKey === props.sessionKey ? chat.contextUsage : null))

const hasProduced = computed(() => {
  const p = props.model.produced
  return p.thumbs.length > 0 || p.files.length > 0 || p.sites.length > 0 || p.total > 0
})
const hasTurns = computed(() => props.model.turns.length > 0)
const busy = computed(() => props.model.now.state === 'working' || props.model.now.state === 'thinking')

const QUICK = [
  { label: 'Summarise so far', icon: 'lucide:list', text: 'Summarise this chat so far in a few bullet points.' },
  { label: "What's left?", icon: 'lucide:list-todo', text: "What's left to do here? List the open items." },
  { label: 'Save this to memory', icon: 'lucide:brain', text: 'Save the key facts and decisions from this chat to memory.' },
] as const
</script>

<template>
  <div class="flex flex-col">
    <div class="sticky top-0 z-10 border-b border-line bg-surface">
      <OverviewNow :now="model.now" :session-key="sessionKey" />
      <Transition name="fade">
        <OverviewNeeds v-if="model.needs.length" :needs="model.needs" :session-key="sessionKey" @jump="emit('jump', $event)" />
      </Transition>
    </div>

    <OverviewPlan v-if="model.plan" :plan="model.plan" @jump="emit('jump', $event)" />
    <OverviewTimeline v-if="hasTurns" :turns="model.turns" @jump="emit('jump', $event)" />
    <OverviewProduced v-if="hasProduced" :produced="model.produced" @image="emit('image', $event)" @tab="emit('tab', $event)" />
    <OverviewStats v-if="model.stats.turns" :stats="model.stats" :context="context" />

    <slot />

    <section v-if="hasTurns" aria-labelledby="overview-quick" class="px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <h3 id="overview-quick" class="text-[13px] font-medium text-fg">Quick actions</h3>
      <div class="mt-2 flex flex-wrap gap-1.5">
        <button
          v-for="q in QUICK"
          :key="q.label"
          type="button"
          :disabled="busy"
          class="press inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface-2 px-2.5 text-[12.5px] text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
          @click="emit('action', q.text)"
        >
          <Icon :name="q.icon" class="size-3.5" aria-hidden="true" />{{ q.label }}
        </button>
        <button
          type="button"
          class="press inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface-2 px-2.5 text-[12.5px] text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
          @click="emit('btw')"
        >
          <Icon name="lucide:messages-square" class="size-3.5" aria-hidden="true" />Ask on the side
        </button>
      </div>
      <p v-if="busy" class="mt-1.5 text-[12px] text-faint">Available once the current reply finishes. Side questions work any time.</p>
    </section>
  </div>
</template>
