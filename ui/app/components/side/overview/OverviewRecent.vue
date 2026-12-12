<script setup lang="ts">
// Recent: the last few turns as a quiet story — what was asked, how it went. Tap to jump to it in the chat;
// "All activity" unfolds the rest inline.
import type { TurnGroup } from '~/utils/overview'
import { relTime } from '~/utils/overview'

const props = defineProps<{ turns: TurnGroup[]; clock: number }>()
const emit = defineEmits<{ jump: [msgId: string] }>()

const SHOWN = 4
const all = ref(false)
// The whole section folds; the choice is remembered on this device.
const open = useLocalStorage('moltis:overview-recent-open2', false)
const visible = computed(() => (all.value ? props.turns : props.turns.slice(0, SHOWN)))

function outcome(t: TurnGroup) {
  if (t.running) return 'Working…'
  if (t.failed) return "Didn't finish"
  if (t.reply) return t.reply
  const n = t.steps.reduce((sum, s) => sum + s.count, 0)
  return n ? `${n} step${n === 1 ? '' : 's'}, no reply` : 'No reply'
}
</script>

<template>
  <section aria-labelledby="overview-recent" class="border-t border-line px-4 py-4">
    <h3 id="overview-recent" class="text-[12px] text-faint">
      <button
        type="button"
        class="press -mx-1 flex w-[calc(100%+0.5rem)] items-center gap-1.5 rounded-md px-1 text-left hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
        :aria-expanded="open"
        aria-controls="overview-recent-list"
        @click="open = !open"
      >
        Earlier in this chat <span class="tabular-nums">· {{ turns.length }}</span>
        <Icon name="lucide:chevron-down" :class="['ml-auto size-3.5 transition-transform', !open && '-rotate-90']" aria-hidden="true" />
      </button>
    </h3>
    <TransitionGroup v-show="open" id="overview-recent-list" tag="ol" name="fade" class="mt-1.5 -mx-2">
      <li v-for="t in visible" :key="t.id">
        <button
          type="button"
          class="press flex w-full min-w-0 items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
          @click="emit('jump', t.msgId)"
        >
          <span
            :class="['mt-[7px] size-1.5 shrink-0 rounded-full', t.running ? 'animate-pulse bg-accent' : t.failed ? 'bg-danger' : t.reply ? 'bg-success' : 'bg-faint']"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[13px] text-fg">{{ t.ask || 'Untitled ask' }}</span>
            <span :class="['block truncate text-[12px]', t.failed ? 'text-danger' : 'text-faint']">{{ outcome(t) }}</span>
          </span>
          <time class="shrink-0 pt-px text-[12px] tabular-nums text-faint" :datetime="new Date(t.at).toISOString()">{{ relTime(t.at, clock) }}</time>
        </button>
      </li>
    </TransitionGroup>
    <button
      v-if="open && turns.length > SHOWN"
      type="button"
      class="press mt-1 rounded-md text-[12px] text-faint hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
      :aria-expanded="all"
      @click="all = !all"
    >
      {{ all ? 'Show less' : `All activity · ${turns.length}` }}
    </button>
  </section>
</template>
