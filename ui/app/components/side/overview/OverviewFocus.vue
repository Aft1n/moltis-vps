<script setup lang="ts">
// Focus: the one thing that matters right now, in priority order — something needs you, the agent is
// working, a plan is under way, a piece of work just finished, or a fresh chat waiting for its first ask.
import type { OverviewModel } from '~/utils/overview'
import { duration, relTime } from '~/utils/overview'
import { errMsg } from '~/api/shared'
import OverviewNeeds from './OverviewNeeds.vue'

const props = defineProps<{ model: OverviewModel; sessionKey: string; clock: number }>()
const emit = defineEmits<{ jump: [msgId: string]; action: [text: string]; tab: [tab: 'crew']; btw: [] }>()

const chat = useChatStore()
const toast = useToast()
const crew = useCrew()

const focus = computed(() => props.model.guide.focus)
const now = computed(() => props.model.now)
const agent = computed(() => crew.byId(now.value.agentId) ?? crew.sessionAgent(props.sessionKey) ?? null)

// Working: the live run's last few steps; repeats are already merged (×n).
const run = computed(() => props.model.turns[0])
const steps = computed(() => (run.value?.running ? run.value.steps.slice(-3) : []))
const stopping = ref(false)
async function stop() {
  if (stopping.value) return
  stopping.value = true
  try { await chat.abort(props.sessionKey) } catch (e) { toast.error("Couldn't stop the reply", errMsg(e)) } finally { stopping.value = false }
}

// Plan: where it stands and the step it is on.
const plan = computed(() => props.model.plan)
const current = computed(() => plan.value?.items.find((i) => i.status === 'current') ?? plan.value?.items.find((i) => i.status === 'todo'))
const allSteps = ref(false)

// Fresh: what this agent is good at, and a first ask.
const FALLBACK_STARTERS = ['What can you help me with?', 'Help me plan something', 'Research a topic for me']
const starters = computed(() => (agent.value?.starters.length ? agent.value.starters : FALLBACK_STARTERS).slice(0, 3))
const noTools = computed(() => props.model.guide.gaps.some((g) => g.id === 'tools'))

const announce = computed(() => {
  switch (focus.value) {
    case 'needs': return 'Waiting for you'
    case 'working': return now.value.label || 'Working'
    case 'plan': return plan.value ? `${plan.value.done} of ${plan.value.total} done` : ''
    case 'wrapup': return 'Finished'
    default: return 'Ready'
  }
})
</script>

<template>
  <section aria-labelledby="overview-focus-title" class="px-4 pt-5 pb-6">
    <p class="sr-only" role="status" aria-live="polite">{{ announce }}</p>
    <Transition name="fade" mode="out-in">
      <!-- something needs you -->
      <OverviewNeeds v-if="focus === 'needs'" key="needs" :needs="model.needs" :session-key="sessionKey" @jump="emit('jump', $event)" />

      <!-- the agent is working -->
      <div v-else-if="focus === 'working'" key="working">
        <div class="flex min-w-0 items-center gap-3">
          <UiAgentAvatar v-if="agent" :id="agent.id" :name="agent.name" :size="32" accent busy />
          <span v-else class="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2"><span class="size-2 animate-pulse rounded-full bg-accent" /></span>
          <div class="min-w-0 flex-1">
            <h3 id="overview-focus-title" class="truncate text-[15px] font-medium text-fg">{{ now.label || 'Working' }}</h3>
            <p class="truncate text-[12px] tabular-nums text-faint">
              <template v-if="agent">{{ agent.name }} · </template>
              <time v-if="now.runStartedAt">{{ duration(clock - now.runStartedAt) }}</time>
              <template v-if="now.stepCount"> · {{ now.stepCount }} step{{ now.stepCount === 1 ? '' : 's' }}</template>
            </p>
          </div>
          <UiButton size="sm" variant="ghost" icon="lucide:square" :loading="stopping" @click="stop">Stop</UiButton>
        </div>
        <TransitionGroup v-if="steps.length" tag="ol" name="fade" class="mt-4 space-y-2 pl-11" aria-label="Latest steps">
          <li v-for="s in steps" :key="s.id" class="flex min-w-0 items-center gap-2.5 text-[13px]">
            <span class="grid size-3.5 shrink-0 place-items-center" aria-hidden="true">
              <span v-if="s.status === 'running'" class="size-1.5 animate-pulse rounded-full bg-accent" />
              <Icon v-else-if="s.status === 'ok'" name="lucide:check" class="size-3.5 text-faint" />
              <Icon v-else name="lucide:x" class="size-3.5 text-danger" />
            </span>
            <span :class="['min-w-0 flex-1 truncate', s.status === 'running' ? 'text-fg' : s.status === 'ok' ? 'text-muted' : 'text-danger']">{{ s.label }}</span>
            <span v-if="s.count > 1" class="shrink-0 text-[12px] tabular-nums text-faint">×{{ s.count }}</span>
            <span class="sr-only">{{ s.status === 'running' ? ', running' : s.status === 'ok' ? ', done' : ', failed' }}</span>
          </li>
        </TransitionGroup>
        <button type="button" class="press mt-4 ml-11 rounded-md text-[12px] text-faint hover:text-fg focus-visible:outline-2 focus-visible:outline-accent" @click="emit('btw')">
          Ask something on the side
        </button>
      </div>

      <!-- a plan is under way -->
      <div v-else-if="focus === 'plan' && plan" key="plan">
        <h3 id="overview-focus-title" class="text-[15px] font-medium text-fg">{{ plan.title }}</h3>
        <p class="mt-0.5 text-[12px] tabular-nums text-faint">{{ plan.done }} of {{ plan.total }} done</p>
        <div class="mt-3 h-1 overflow-hidden rounded-pill bg-line" aria-hidden="true">
          <div class="h-full rounded-pill bg-accent transition-[width] duration-500 ease-out" :style="{ width: `${(plan.done / plan.total) * 100}%` }" />
        </div>
        <div v-if="current" class="mt-4 flex min-w-0 items-start gap-2.5">
          <span class="mt-[7px] size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
          <div class="min-w-0">
            <p class="text-[13px] text-fg"><span class="text-faint">Next </span>{{ current.text }}</p>
            <p v-if="current.hint" class="mt-0.5 text-[12px] text-faint">{{ current.hint }}</p>
          </div>
        </div>
        <div class="mt-4 flex flex-wrap items-center gap-2">
          <UiButton v-if="current" size="sm" variant="solid" icon="lucide:play" @click="emit('action', `Continue with the next step: ${current.text}`)">Continue</UiButton>
          <UiButton size="sm" variant="ghost" @click="emit('jump', plan.msgId)">View in chat</UiButton>
          <button
            type="button"
            class="press ml-auto inline-flex items-center gap-1 rounded-md px-1 text-[12px] text-faint hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
            :aria-expanded="allSteps"
            aria-controls="overview-plan-steps"
            @click="allSteps = !allSteps"
          >
            All {{ plan.total }} steps
            <Icon name="lucide:chevron-down" :class="['size-3.5 transition-transform', allSteps && 'rotate-180']" aria-hidden="true" />
          </button>
        </div>
        <ol v-if="allSteps" id="overview-plan-steps" class="mt-3 space-y-1.5 border-t border-line pt-3">
          <li v-for="(it, i) in plan.items" :key="i" class="flex min-w-0 items-start gap-2.5 text-[13px]" :aria-current="it.status === 'current' ? 'step' : undefined">
            <span class="mt-[3px] grid size-3.5 shrink-0 place-items-center" aria-hidden="true">
              <Icon v-if="it.status === 'done'" name="lucide:check" class="size-3.5 text-success" />
              <span v-else-if="it.status === 'current'" class="size-1.5 rounded-full bg-accent" />
              <span v-else class="size-1.5 rounded-full border border-line-strong" />
            </span>
            <span :class="it.status === 'done' ? 'text-faint line-through' : it.status === 'current' ? 'text-fg' : 'text-muted'">{{ it.text }}</span>
            <span class="sr-only">{{ it.status === 'done' ? ', done' : it.status === 'current' ? ', next' : '' }}</span>
          </li>
        </ol>
      </div>

      <!-- a piece of work just finished -->
      <div v-else-if="focus === 'wrapup' && model.guide.wrapup" key="wrapup">
        <p class="flex min-w-0 items-center gap-2 text-[12px] tabular-nums text-faint">
          <UiAgentAvatar v-if="agent" :id="agent.id" :name="agent.name" :size="20" />
          <span class="truncate">
            {{ agent ? `${agent.name} finished` : 'Finished' }} {{ relTime(now.lastAt ?? model.guide.wrapup.at, clock) }}<template v-if="model.guide.wrapup.durationMs"> · took {{ duration(model.guide.wrapup.durationMs) }}</template>
          </span>
        </p>
        <button type="button" class="press mt-2.5 block w-full rounded-md text-left focus-visible:outline-2 focus-visible:outline-accent" @click="emit('jump', model.guide.wrapup.msgId)">
          <h3 id="overview-focus-title" class="line-clamp-2 text-[15px] font-medium text-fg">{{ model.guide.wrapup.ask || 'Your last ask' }}</h3>
          <p class="mt-1.5 line-clamp-4 text-[13px] leading-relaxed text-muted hover:text-fg">{{ model.guide.wrapup.reply }}</p>
        </button>
        <p v-if="model.guide.wrapup.made" class="mt-3 flex items-center gap-1.5 text-[12px] text-faint">
          <Icon name="lucide:package" class="size-3.5" aria-hidden="true" />Made {{ model.guide.wrapup.made }}
        </p>
      </div>

      <!-- fresh chat: who this is and a first ask -->
      <div v-else-if="focus === 'fresh'" key="fresh">
        <UiSkeleton v-if="!agent && crew.loading.value" class="h-10 w-full" />
        <div v-else class="flex min-w-0 items-center gap-3">
          <UiAgentAvatar v-if="agent" :id="agent.id" :name="agent.name" :size="40" accent />
          <div class="min-w-0 flex-1">
            <h3 id="overview-focus-title" class="truncate text-[15px] font-medium text-fg">{{ agent ? agent.name : 'Ready when you are' }}</h3>
            <p class="line-clamp-2 text-[13px] text-muted">{{ agent?.role || 'Ask anything to get started.' }}</p>
          </div>
        </div>
        <ul v-if="agent?.caps.length" class="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-faint" aria-label="Good at">
          <li v-for="c in agent.caps" :key="c.key" class="inline-flex items-center gap-1">
            <Icon :name="c.icon" class="size-3.5" aria-hidden="true" />{{ c.label }}
          </li>
        </ul>
        <p class="mt-6 text-[12px] text-faint">Try asking</p>
        <ul class="mt-1.5 -mx-2">
          <li v-for="s in starters" :key="s">
            <button
              type="button"
              class="press group flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-2 text-left text-[13px] text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
              @click="emit('action', s)"
            >
              <span class="min-w-0 flex-1">{{ s }}</span>
              <Icon name="lucide:arrow-up-right" class="size-3.5 shrink-0 text-faint group-hover:text-accent" aria-hidden="true" />
            </button>
          </li>
        </ul>
        <p v-if="noTools" class="mt-4 text-[12px] text-faint">
          No apps connected yet. <NuxtLink to="/tools" class="text-accent hover:underline">Connect a tool</NuxtLink>
        </p>
        <p v-else-if="!agent && !crew.loading.value" class="mt-4 text-[12px] text-faint">
          No crew member on this chat.
          <button type="button" class="text-accent hover:underline" @click="emit('tab', 'crew')">Pick one</button>
        </p>
      </div>

      <!-- idle, nothing to wrap up -->
      <div v-else key="idle" class="flex min-w-0 items-center gap-3">
        <UiAgentAvatar v-if="agent" :id="agent.id" :name="agent.name" :size="32" accent />
        <div class="min-w-0 flex-1">
          <h3 id="overview-focus-title" class="text-[15px] font-medium text-fg">Ready when you are</h3>
          <p v-if="now.lastAt" class="text-[12px] text-faint">Last reply {{ relTime(now.lastAt, clock) }}</p>
        </div>
      </div>
    </Transition>
  </section>
</template>
