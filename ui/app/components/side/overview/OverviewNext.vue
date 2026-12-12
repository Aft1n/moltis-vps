<script setup lang="ts">
// Next: up to three specific, one-tap steps computed from this chat. Each can be dismissed for this chat.
import type { Suggestion } from '~/utils/overview'

defineProps<{ items: Suggestion[] }>()
const emit = defineEmits<{ run: [s: Suggestion]; dismiss: [id: string] }>()
</script>

<template>
  <section aria-labelledby="overview-next" class="border-t border-line px-4 py-4">
    <h3 id="overview-next" class="text-[12px] text-faint">Suggested next</h3>
    <TransitionGroup tag="ul" name="fade" class="mt-1.5 -mx-2">
      <li v-for="s in items" :key="s.id" class="group flex min-w-0 items-center rounded-md hover:bg-surface-2">
        <button
          type="button"
          class="press flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-2 text-left text-[13px] text-fg focus-visible:outline-2 focus-visible:outline-accent"
          @click="emit('run', s)"
        >
          <Icon :name="s.icon" class="size-4 shrink-0 text-faint group-hover:text-accent" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">{{ s.label }}</span>
        </button>
        <button
          type="button"
          class="press mr-1 grid size-7 shrink-0 place-items-center rounded-md text-faint/60 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
          :aria-label="`Not now: ${s.label}`"
          title="Not now"
          @click="emit('dismiss', s.id)"
        >
          <Icon name="lucide:x" class="size-3.5" aria-hidden="true" />
        </button>
      </li>
    </TransitionGroup>
  </section>
</template>
