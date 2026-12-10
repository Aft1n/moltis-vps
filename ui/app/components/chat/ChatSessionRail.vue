<script setup lang="ts">
// Folded-sidebar chat list: one soft round avatar per recent chat, tooltip shows the title.
// Keeps the collapsed rail useful instead of empty space.
import { useSessions } from '~/api/sessions'
const emit = defineEmits<{ navigate: [] }>()
const { sessions, loading } = useSessions()
const route = useRoute()

const activeKey = computed(() => (route.path.startsWith('/c/') ? decodeURIComponent(String(route.params.key ?? '')) : route.path === '/' ? 'main' : ''))
const recent = computed(() => sessions.value.slice(0, 18))
function symbol(s: { title: string; kind: string }) {
  if (s.kind === 'main') return '✦'
  const first = s.title.trim()[0] ?? '•'
  return first.toUpperCase()
}
</script>

<template>
  <div class="scroll-y flex min-h-0 flex-1 flex-col items-center gap-1.5 py-2">
    <UiTooltip v-for="s in recent" :key="s.key" :text="s.title" side="right">
      <NuxtLink
        :to="s.key === 'main' ? '/' : `/c/${encodeURIComponent(s.key)}`"
        :aria-label="s.title"
        :aria-current="activeKey === s.key ? 'page' : undefined"
        :class="[
          'press grid size-9 place-items-center rounded-full border text-[13px] font-semibold transition-colors',
          activeKey === s.key ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface-2/70 text-muted hover:border-accent/50 hover:text-fg',
        ]"
        @click="emit('navigate')"
      >{{ symbol(s) }}</NuxtLink>
    </UiTooltip>
    <UiSpinner v-if="loading && !recent.length" class="mt-2 text-faint" />
  </div>
</template>
