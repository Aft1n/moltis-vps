<script setup lang="ts">
// Timeline: this chat turn by turn, newest first. The live/newest turn is open; older ones fold to one line.
import type { TurnGroup, TurnStep } from '~/utils/overview'

const props = defineProps<{ turns: TurnGroup[] }>()
const emit = defineEmits<{ jump: [msgId: string] }>()

const ICONS: Array<[RegExp, string]> = [
  [/exec|shell|bash|terminal|command|process/, 'lucide:terminal'],
  [/search/, 'lucide:search'],
  [/fetch|web|http|url/, 'lucide:globe'],
  [/browser/, 'lucide:app-window'],
  [/memory|remember|recall/, 'lucide:brain'],
  [/write|edit|patch|create_file/, 'lucide:file-pen'],
  [/read|file|cat|ls/, 'lucide:file-text'],
  [/spawn|agent|delegate|crew/, 'lucide:users-round'],
  [/location|map|geo|place/, 'lucide:map-pin'],
  [/image|draw|screenshot|generate/, 'lucide:image'],
  [/mcp|connector|webhook/, 'lucide:plug-zap'],
]
const iconFor = (s: TurnStep) => ICONS.find(([re]) => re.test(s.toolName.toLowerCase()))?.[1] ?? 'lucide:wrench'

const PAGE = 5
const shown = ref(PAGE)
const visible = computed(() => props.turns.slice(0, shown.value))
const open = ref<Record<string, boolean>>({})
const isOpen = (t: TurnGroup, i: number) => open.value[t.id] ?? (i === 0 || t.running)
function toggle(t: TurnGroup, i: number) { open.value[t.id] = !isOpen(t, i) }

const clock = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
onMounted(() => { tick = setInterval(() => { clock.value = Date.now() }, 30_000) })
onBeforeUnmount(() => clearInterval(tick))
function ago(at: number) {
  const s = Math.max(0, (clock.value - at) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}
function dur(ms: number) {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}
const stepTotal = (t: TurnGroup) => t.steps.reduce((n, s) => n + s.count, 0)
const node = (t: TurnGroup) => (t.running ? 'bg-accent animate-pulse' : t.failed ? 'bg-danger' : t.reply ? 'bg-success' : 'bg-faint')
</script>

<template>
  <section aria-labelledby="overview-timeline" class="border-b border-line pb-1">
    <h3 id="overview-timeline" class="px-4 pt-3 pb-1.5 text-[13px] font-medium text-fg">
      This chat, turn by turn <span class="text-faint tabular-nums">{{ turns.length }}</span>
    </h3>
    <TransitionGroup tag="ol" name="fade">
      <li v-for="(t, i) in visible" :key="t.id" class="relative pr-4 pl-9">
        <!-- rail: continues to the next turn; the last visible turn ends at its node -->
        <span v-if="i < visible.length - 1" class="absolute top-3 bottom-0 left-[19.5px] w-px bg-line" aria-hidden="true" />
        <span v-if="i > 0" class="absolute top-0 left-[19.5px] h-3 w-px bg-line" aria-hidden="true" />
        <span :class="['absolute top-[9px] left-4 size-2 rounded-full ring-2 ring-surface', node(t)]" aria-hidden="true" />

        <!-- folded: one line, expands on click -->
        <button
          v-if="!isOpen(t, i)"
          type="button"
          class="press flex w-full min-w-0 items-center gap-2 py-1.5 text-left hover:text-fg"
          :aria-expanded="false"
          @click="toggle(t, i)"
        >
          <span class="min-w-0 flex-1 truncate text-[13px] text-muted">{{ t.ask || 'Untitled ask' }}</span>
          <span class="shrink-0 text-[12px] tabular-nums text-faint">
            <template v-if="stepTotal(t)">{{ stepTotal(t) }} step{{ stepTotal(t) === 1 ? '' : 's' }} · </template>{{ ago(t.at) }}
          </span>
        </button>

        <div v-else class="pt-1 pb-3">
          <div class="flex min-w-0 items-start gap-2">
            <button type="button" class="press min-w-0 flex-1 text-left text-[13px] font-medium text-fg hover:underline" :title="t.ask" @click="emit('jump', t.msgId)">
              <span class="line-clamp-2">{{ t.ask || 'Untitled ask' }}</span>
            </button>
            <time class="shrink-0 pt-px text-[12px] tabular-nums text-faint" :datetime="new Date(t.at).toISOString()">{{ ago(t.at) }}</time>
            <button v-if="i > 0 || !t.running" type="button" class="press -mr-1 shrink-0 rounded-md p-0.5 text-faint hover:text-fg" aria-label="Fold this turn" :aria-expanded="true" @click="toggle(t, i)">
              <Icon name="lucide:chevron-up" class="size-3.5" aria-hidden="true" />
            </button>
          </div>

          <ul v-if="t.steps.length" class="mt-1.5 space-y-1">
            <li
              v-for="s in t.steps"
              :key="s.id"
              :class="['flex min-w-0 items-center gap-2 text-[12.5px]', s.status === 'error' || s.status === 'rejected' ? 'text-danger' : s.status === 'running' ? 'text-fg' : 'text-muted']"
            >
              <Icon :name="iconFor(s)" :class="['size-3.5 shrink-0', s.status === 'running' && 'animate-pulse text-accent']" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">{{ s.label }}</span>
              <span v-if="s.count > 1" class="shrink-0 tabular-nums text-faint">×{{ s.count }}</span>
              <span v-if="s.status === 'running'" class="sr-only">running</span>
              <span v-else-if="s.status === 'error'" class="sr-only">failed</span>
              <span v-else-if="s.status === 'rejected'" class="sr-only">rejected</span>
            </li>
          </ul>

          <button
            v-if="t.reply"
            type="button"
            class="press mt-2 block w-full text-left text-[12.5px] leading-snug text-muted hover:text-fg"
            @click="emit('jump', t.replyMsgId || t.msgId)"
          >
            <span class="line-clamp-2">{{ t.reply }}</span>
          </button>
          <p v-if="t.running || t.failed || t.durationMs" class="mt-1 text-[12px] tabular-nums" :class="t.failed ? 'text-danger' : 'text-faint'">
            {{ t.running ? 'Working…' : t.failed ? 'Did not finish' : `Took ${dur(t.durationMs!)}` }}
          </p>
        </div>
      </li>
    </TransitionGroup>
    <button
      v-if="turns.length > shown"
      type="button"
      class="press ml-9 rounded-md py-1.5 text-[12.5px] text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent"
      @click="shown += PAGE"
    >
      Show earlier · {{ turns.length - shown }}
    </button>
  </section>
</template>
