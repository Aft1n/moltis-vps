<script setup lang="ts">
// Folded-sidebar chat list: one soft round avatar per recent chat, tooltip shows the title.
// Keeps the collapsed rail useful instead of empty space.
import { useSessions } from '~/api/sessions'
const emit = defineEmits<{ navigate: [] }>()
const { sessions, loading, rename, archive, remove } = useSessions()
const { confirm } = useConfirm()
const toast = useToast()
const route = useRoute()
const menu = ref<{ x: number; y: number; session: (typeof sessions.value)[number] } | null>(null)
const renaming = ref<(typeof sessions.value)[number] | null>(null)
const newLabel = ref('')
const renameOpen = computed({ get: () => !!renaming.value, set: (v) => { if (!v) renaming.value = null } })
function openMenu(e: MouseEvent, s2: (typeof sessions.value)[number]) {
  e.preventDefault()
  menu.value = { x: e.clientX, y: e.clientY, session: s2 }
}
function actionsFor(s2: (typeof sessions.value)[number]) {
  return [
    { label: 'Open chat', icon: 'lucide:message-circle', onSelect: () => navigateTo(s2.key === 'main' ? '/' : `/c/${encodeURIComponent(s2.key)}`) },
    { label: 'Rename', icon: 'lucide:pencil', onSelect: () => { newLabel.value = s2.title; renaming.value = s2 } },
    { label: 'Archive', icon: 'lucide:archive', onSelect: () => { void archive(s2.key, true).catch((e) => toast.error("Couldn't archive", String(e))) } },
    { label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => { void (async () => { if (!await confirm({ title: `Delete “${s2.title}”?`, text: "This can't be undone.", confirmLabel: 'Delete', danger: true })) return; await remove(s2.key).catch((e) => toast.error("Couldn't delete", String(e))) })() } },
  ]
}
async function saveRename() {
  if (!renaming.value) return
  try { await rename(renaming.value.key, newLabel.value); renaming.value = null } catch (e) { toast.error("Couldn't rename", String(e)) }
}

const activeKey = computed(() => (route.path.startsWith('/c/') ? decodeURIComponent(String(route.params.key ?? '')) : route.path === '/' ? 'main' : ''))
const recent = computed(() => sessions.value.filter((s) => s.kind !== 'main').slice(0, 18))
function symbol(s: { title: string; kind: string }) {
  if (s.kind === 'main') return '✦'
  const first = s.title.trim()[0] ?? '•'
  return first.toUpperCase()
}
</script>

<template>
  <div class="scroll-y flex min-h-0 flex-1 flex-col items-center gap-1.5 py-2">
    <UiTooltip text="Default chat" side="right">
      <NuxtLink
        to="/"
        aria-label="Default chat"
        :aria-current="activeKey === 'main' ? 'page' : undefined"
        :class="[
          'press grid size-9 place-items-center rounded-full border transition-colors',
          activeKey === 'main' ? 'border-accent bg-accent-soft ring-2 ring-accent/30' : 'border-accent/50 bg-surface-2/70 ring-1 ring-accent/20 hover:border-accent',
        ]"
        @click="emit('navigate')"
      >
        <UiOrb :size="26" state="idle" />
      </NuxtLink>
    </UiTooltip>
    <UiTooltip v-for="s in recent" :key="s.key" :text="s.title" side="right">
      <NuxtLink
        :to="s.key === 'main' ? '/' : `/c/${encodeURIComponent(s.key)}`"
        :aria-label="s.title"
        :aria-current="activeKey === s.key ? 'page' : undefined"
        @contextmenu="(e) => openMenu(e, s)"
        :class="[
          'press grid size-9 place-items-center rounded-full border text-[13px] font-semibold transition-colors',
          activeKey === s.key ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface-2/70 text-muted hover:border-accent/50 hover:text-fg',
        ]"
        @click="emit('navigate')"
      >{{ symbol(s) }}</NuxtLink>
    </UiTooltip>
    <UiSpinner v-if="loading && !recent.length" class="mt-2 text-faint" />
  </div>
  <ChatMessageMenu v-if="menu" :x="menu.x" :y="menu.y" :actions="actionsFor(menu.session)" @close="menu = null" />
  <UiDialog v-model:open="renameOpen" title="Rename chat">
    <form id="rail-rename" @submit.prevent="saveRename"><UiField label="Name"><UiInput v-model="newLabel" autofocus aria-label="Chat name" /></UiField></form>
    <template #footer><UiButton variant="ghost" @click="renameOpen = false">Cancel</UiButton><UiButton variant="solid" form="rail-rename" type="submit">Save</UiButton></template>
  </UiDialog>
</template>
