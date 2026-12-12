<script setup lang="ts">
// Overview: a calm helper for this chat. One Focus at the top (the thing that matters right now), then only
// what earns its place: suggested next steps, what was made, earlier turns, quiet gaps — and the chat's
// setup and vitals behind a single "This chat" disclosure (its controls arrive through the default slot).
import type { GuideAction, OverviewModel } from '~/utils/overview'
import { duration } from '~/utils/overview'
import { errMsg } from '~/api/shared'
import OverviewFocus from './OverviewFocus.vue'
import OverviewNext from './OverviewNext.vue'
import OverviewMade from './OverviewMade.vue'
import OverviewRecent from './OverviewRecent.vue'
import OverviewGaps from './OverviewGaps.vue'

const props = defineProps<{ model: OverviewModel; sessionKey: string }>()
const emit = defineEmits<{
  jump: [msgId: string]
  tab: [tab: 'crew' | 'artifacts' | 'threads' | 'plans']
  action: [text: string]
  image: [url: string]
  btw: []
  /** Show the sources list (it lives in "This chat"). */
  sources: []
}>()

const chat = useChatStore()
const toast = useToast()

// One clock for every relative time: 1s while a run is live (elapsed), 30s otherwise.
const live = computed(() => props.model.now.state === 'working' || props.model.now.state === 'thinking')
const clock = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
watch(live, (on) => {
  clearInterval(tick)
  clock.value = Date.now()
  tick = setInterval(() => { clock.value = Date.now() }, on ? 1000 : 30_000)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(tick))

// Dismissed suggestions / gaps, remembered per chat.
const DISMISS_KEY = 'moltis:overview-dismissed'
function loadDismissed(): Record<string, string[]> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(DISMISS_KEY) || '{}')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, string[]>) : {}
  } catch { return {} }
}
const dismissed = ref(loadDismissed())
const hidden = computed(() => new Set(dismissed.value[props.sessionKey] ?? []))
function dismiss(id: string) {
  const list = [...(dismissed.value[props.sessionKey] ?? []).filter((x) => x !== id), id].slice(-30)
  // Keep the newest 50 chats so the store cannot grow without bound.
  const entries = Object.entries({ ...dismissed.value, [props.sessionKey]: list }).slice(-50)
  dismissed.value = Object.fromEntries(entries)
  try { localStorage.setItem(DISMISS_KEY, JSON.stringify(dismissed.value)) } catch { /* private mode / quota */ }
}

const focus = computed(() => props.model.guide.focus)
// The plan Focus already offers "Continue"; never say the same thing twice.
const next = computed(() => props.model.guide.next
  .filter((s) => !hidden.value.has(s.id) && !(focus.value === 'plan' && s.id === 'plan'))
  .slice(0, 3))
const gaps = computed(() => {
  const shown = new Set(next.value.map((s) => s.id))
  return props.model.guide.gaps.filter((g) => !shown.has(g.id) && !hidden.value.has(`gap:${g.id}`))
})
const hasMade = computed(() => {
  const p = props.model.produced
  return p.thumbs.length > 0 || p.total > 0 || p.siteCount > 0 || p.files.some((f) => f.action === 'wrote')
})
// The Focus already tells the newest turn's story while it runs or right after it finished.
const earlier = computed(() => (focus.value === 'working' || focus.value === 'wrapup' ? props.model.turns.slice(1) : props.model.turns))

// "This chat": setup + vitals, folded by default; remembered across chats.
const SETUP_KEY = 'moltis:overview-setup-open'
const setupOpen = ref(false)
onMounted(() => { try { setupOpen.value = localStorage.getItem(SETUP_KEY) === '1' } catch { /* private mode */ } })
watch(setupOpen, (v) => { try { localStorage.setItem(SETUP_KEY, v ? '1' : '0') } catch { /* private mode */ } })
const setupEl = useTemplateRef<HTMLElement>('setupEl')
function openSetup(focusId?: string) {
  setupOpen.value = true
  nextTick(() => {
    const target = (focusId && document.getElementById(focusId)) || setupEl.value
    target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    if (focusId) target?.focus()
  })
}
function showSources() {
  emit('sources')
  openSetup()
  nextTick(() => document.getElementById('canvas-sources')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
}

const context = computed(() => (chat.activeKey === props.sessionKey ? chat.contextUsage : null))
const contextWarn = computed(() => (context.value?.percent ?? 0) >= 80)
const facts = computed(() => {
  const s = props.model.stats
  if (!s.turns) return ''
  return [
    `${s.turns} turn${s.turns === 1 ? '' : 's'}`,
    s.toolCalls ? `${s.toolCalls} tool call${s.toolCalls === 1 ? '' : 's'}` : '',
    s.workMs ? `${duration(s.workMs)} worked` : '',
  ].filter(Boolean).join(' · ')
})

const compacting = ref(false)
async function compact() {
  // Compaction acts on the open chat only; anywhere else, ask for a summary instead.
  if (chat.activeKey !== props.sessionKey) {
    emit('action', 'Summarise this chat so far in a few bullet points.')
    return
  }
  if (compacting.value) return
  compacting.value = true
  try { await chat.compact() } catch (e) { toast.error("Couldn't free up context", errMsg(e)) } finally { compacting.value = false }
}

function run(a: GuideAction) {
  if (a.kind === 'send') emit('action', a.text)
  else if (a.kind === 'tab') emit('tab', a.tab)
  else if (a.kind === 'setup') openSetup('overview-mode')
  else if (a.kind === 'link') void navigateTo(a.to)
  else void compact()
}
</script>

<template>
  <div class="flex min-h-full flex-col pb-[env(safe-area-inset-bottom)]">
    <OverviewFocus
      :model="model"
      :session-key="sessionKey"
      :clock="clock"
      @jump="emit('jump', $event)"
      @action="emit('action', $event)"
      @tab="emit('tab', $event)"
      @btw="emit('btw')"
    />

    <Transition name="fade">
      <OverviewNext v-if="next.length" :items="next" @run="run($event.action)" @dismiss="dismiss" />
    </Transition>
    <OverviewMade v-if="hasMade" :produced="model.produced" @image="emit('image', $event)" @tab="emit('tab', $event)" @sites="showSources" />
    <OverviewRecent v-if="earlier.length" :turns="earlier" :clock="clock" @jump="emit('jump', $event)" />
    <Transition name="fade">
      <OverviewGaps v-if="gaps.length" :gaps="gaps" @run="run($event.action)" @dismiss="dismiss(`gap:${$event}`)" />
    </Transition>

    <!-- This chat: who answers, how, where it lives, and its vitals -->
    <section ref="setupEl" class="mt-auto border-t border-line">
      <button
        type="button"
        class="press flex w-full min-w-0 items-center gap-2.5 px-4 py-3.5 text-left hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
        :aria-expanded="setupOpen"
        aria-controls="overview-setup"
        @click="setupOpen = !setupOpen"
      >
        <span class="min-w-0 flex-1 text-[13px] font-medium text-fg">This chat</span>
        <span v-if="context" :class="['shrink-0 text-[12px] tabular-nums', contextWarn ? 'text-warning' : 'text-faint']">{{ context.percent }}% context</span>
        <Icon name="lucide:chevron-down" :class="['size-3.5 shrink-0 text-faint transition-transform', setupOpen && 'rotate-180']" aria-hidden="true" />
      </button>
      <div v-show="setupOpen" id="overview-setup" class="px-4 pb-5">
        <slot />
        <div v-if="context" class="mt-5" :title="`${context.used.toLocaleString()} of ${context.window.toLocaleString()} tokens`">
          <div class="flex items-baseline justify-between text-[12px]">
            <span class="text-faint">Context used</span>
            <span :class="['tabular-nums', contextWarn ? 'text-warning' : 'text-muted']">{{ context.percent }}%</span>
          </div>
          <div
            class="mt-1.5 h-1 overflow-hidden rounded-pill bg-line"
            role="meter"
            aria-label="Context used"
            :aria-valuenow="context.percent"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div :class="['h-full rounded-pill transition-[width] duration-500', contextWarn ? 'bg-warning' : 'bg-accent']" :style="{ width: `${context.percent}%` }" />
          </div>
          <button
            v-if="contextWarn"
            type="button"
            class="press mt-2 rounded-md text-[12px] text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
            :disabled="compacting || live"
            @click="compact"
          >
            {{ compacting ? 'Freeing up…' : 'Free up context' }}
          </button>
        </div>
        <p v-if="facts" class="mt-4 text-[12px] tabular-nums text-faint">{{ facts }}</p>
      </div>
    </section>
  </div>
</template>
