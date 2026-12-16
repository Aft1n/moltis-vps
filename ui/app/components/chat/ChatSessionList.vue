<script setup lang="ts">
import { useSessions, groupByDate, canRename, canArchive, type SessionItem } from '~/api/sessions'
// Explicit import: Nuxt auto-imports this file as ChatDefaultChatCard because of its directory.
import ChatDefaultChatCard from '~/components/chat/DefaultChatCard.vue'
import { errMsg } from '~/api/shared'
import { useProjects } from '~/api/projects'
// Explicit import: directory components otherwise auto-import as ChatChatMessageMenu.
import ChatMessageMenu from '~/components/chat/ChatMessageMenu.vue'
import { useBotFilter, botScope } from '~/composables/useBotFilter'
import { messageProse } from '~/utils/genui'

const emit = defineEmits<{ navigate: [] }>()
const route = useRoute()
const toast = useToast()
const { confirm } = useConfirm()
const { sessions, loading, error, stale, hasMore, refresh, loadMore, search, rename, archive, remove, share, generateTitle, organizeSession, exportMarkdown } = useSessions()

const online = useOnline()
const activeKey = computed(() => (route.path.startsWith('/c/') ? decodeURIComponent(String(route.params.key ?? '')) : ''))
const showArchived = ref(false)
const query = ref('')
/** The search field shows only while searching (the parent's search button or ⌘K opens it). */
const searchOpen = defineModel<boolean>('searching', { default: false })
const searchInput = useTemplateRef<{ focus: () => void }>('searchInput')
watch(searchOpen, async (open) => {
  if (!open) { query.value = ''; return }
  await nextTick()
  searchInput.value?.focus()
}, { immediate: true })
useEventListener(window, 'moltis:focus-search', () => {
  searchOpen.value = true
  nextTick(() => searchInput.value?.focus())
})
const debounced = refDebounced(query, 250)
const hits = shallowRef<Awaited<ReturnType<typeof search>>>([])
const searchBusy = ref(false)

watch(debounced, async (q) => {
  if (!q.trim()) {
    hits.value = []
    return
  }
  searchBusy.value = true
  try {
    hits.value = await search(q.trim(), { includeArchived: true, limit: 30 })
  } catch (e) {
    toast.error('Search failed', errMsg(e))
  } finally {
    searchBusy.value = false
  }
})

// `main` lives in the pinned Assistant card above, never in the dated list.
const isBtwSession = (s: { label: string | null }) => (s.label || '').startsWith('↳ btw · ') || (s.label || '').startsWith('↳ Elaborate · ') || (s.label || '').startsWith('↳ Elaborate')
const crew = useCrew()
const agentIdOf = (s: SessionItem) => s.agentId || s.agent_id || crew.defaultId.value
const agentName = (id: string) => crew.byId(id)?.name || id
// The sidebar bots row filters the list to one bot (a team also shows its members' chats).
const { botId } = useBotFilter()
const bot = computed(() => crew.byId(botId.value))
const scope = computed(() => (bot.value ? botScope(bot.value) : null))
const inScope = (s: SessionItem) => !scope.value || scope.value.includes(agentIdOf(s))
const visible = computed(() => sessions.value.filter((s) => s.archived === showArchived.value && s.kind !== 'main' && s.kind !== 'cron' && !isBtwSession(s) && inScope(s)))
const archivedCount = computed(() => sessions.value.filter((s) => s.archived && s.kind !== 'main' && s.kind !== 'cron' && !isBtwSession(s) && inScope(s)).length)
const groups = computed(() => {
  const pinned = visible.value.filter((s) => s.pinned)
  const dated = groupByDate(visible.value.filter((s) => !s.pinned))
  return pinned.length ? [{ label: 'Pinned', items: pinned }, ...dated] : dated
})

function go(key: string) {
  emit('navigate')
  navigateTo(`/c/${encodeURIComponent(key)}`)
}

// ── rename ──
const renaming = ref<SessionItem | null>(null)
const renameOpen = computed({ get: () => !!renaming.value, set: (v) => { if (!v) renaming.value = null } })
const newLabel = ref('')
const savingName = ref(false)
const suggesting = ref(false)
function startRename(s: SessionItem) {
  renaming.value = s
  newLabel.value = s.label ?? s.title
}
async function saveRename() {
  if (!renaming.value) return
  savingName.value = true
  try {
    await rename(renaming.value.key, newLabel.value.trim())
    renaming.value = null
  } catch (e) {
    toast.error("Couldn't rename", errMsg(e))
  } finally {
    savingName.value = false
  }
}
async function suggest() {
  if (!renaming.value) return
  suggesting.value = true
  try {
    newLabel.value = await generateTitle(renaming.value.key)
  } catch (e) {
    toast.error("Couldn't think of a name", errMsg(e))
  } finally {
    suggesting.value = false
  }
}

async function toggleArchive(s: SessionItem) {
  try {
    await archive(s.key, !s.archived)
    toast.push({ title: s.archived ? 'Back in your chats' : 'Archived', tone: 'neutral', duration: 2500 })
  } catch (e) {
    toast.error("Couldn't archive", errMsg(e))
  }
}
async function togglePin(s: SessionItem) {
  try {
    await organizeSession(s.key, { pinned: !s.pinned })
    toast.push({ title: s.pinned ? 'Unpinned' : 'Pinned to top', tone: 'neutral', duration: 2000 })
  } catch (e) {
    toast.error(s.pinned ? "Couldn't unpin" : "Couldn't pin", errMsg(e))
  }
}
async function del(s: SessionItem) {
  if (!await confirm({ title: `Delete “${s.title}”?`, text: 'The whole conversation goes away. This can’t be undone.', confirmLabel: 'Delete', danger: true })) return
  try {
    await remove(s.key)
  } catch (e) {
    const msg = errMsg(e)
    if (/uncommitted changes/i.test(msg) && await confirm({ title: 'It has unsaved work', text: 'This chat has uncommitted file changes. Delete anyway?', confirmLabel: 'Delete anyway', danger: true })) {
      await remove(s.key, { force: true }).catch((e2) => toast.error("Couldn't delete", errMsg(e2)))
    } else toast.error("Couldn't delete", msg)
    return
  }
  if (activeKey.value === s.key) navigateTo('/')
}
async function shareLink(s: SessionItem) {
  try {
    const res = await share(s.key, 'public')
    await navigator.clipboard?.writeText(res.url)
    toast.success('Share link copied', 'Anyone with the link can read this chat.')
  } catch (e) {
    toast.error("Couldn't share", errMsg(e))
  }
}

function menuFor(s: SessionItem) {
  return [
    { label: s.pinned ? 'Unpin' : 'Pin to top', icon: s.pinned ? 'lucide:pin-off' : 'lucide:pin', onSelect: () => togglePin(s) },
    ...(canRename(s.key) ? [{ label: 'Rename', icon: 'lucide:pencil', onSelect: () => startRename(s) }] : []),
    { label: 'Copy share link', icon: 'lucide:link', onSelect: () => shareLink(s) },
    ...(canArchive(s) ? [{ label: s.archived ? 'Unarchive' : 'Archive', icon: s.archived ? 'lucide:archive-restore' : 'lucide:archive', onSelect: () => toggleArchive(s) }] : []),
    ...(s.key !== 'main' ? ['divider' as const, { label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => del(s) }] : []),
  ]
}

// ── multi-select ────────────────────────────────────────────
const mobile = useMediaQuery('(max-width: 639px)')
const { projects, save: saveProject } = useProjects()
const selecting = ref(false)
const selected = ref<string[]>([])
const selectedItems = computed(() => sessions.value.filter((s) => selected.value.includes(s.key)))
const deletable = computed(() => selectedItems.value.filter((s) => s.kind === 'chat' && !s.channelBinding))
const archivable = computed(() => selectedItems.value.filter((s) => canArchive(s)))
const isSelected = (key: string) => selected.value.includes(key)
const allVisibleSelected = computed(() => visible.value.length > 0 && visible.value.every((s) => isSelected(s.key)))
const projectName = (id: string | null) => (id ? projects.value.find((p) => p.id === id)?.label || id : '')
const selectMenu = shallowRef<{ x: number; y: number; key: string } | null>(null)
let selectMenuKey = ''
let pressTimer: ReturnType<typeof setTimeout> | null = null
let pressAt = { x: 0, y: 0 }
let suppressClick = false
let historyPushed = false

function nativeTick() {
  try { navigator.vibrate?.(10) } catch { /* unsupported */ }
}

function enterSelection(key?: string) {
  if (!selecting.value) {
    selecting.value = true
    if (!historyPushed) {
      try { history.pushState({ ...(history.state || {}), moltisSelect: true }, ''); historyPushed = true } catch { /* no history */ }
    }
  }
  if (key) toggleSelected(key, true)
}

function exitSelection(fromHistory = false) {
  selecting.value = false
  selected.value = []
  selectMenu.value = null
  if (historyPushed && !fromHistory) {
    historyPushed = false
    try { history.back() } catch { /* no history */ }
  } else historyPushed = false
}

function toggleSelected(key: string, force?: boolean) {
  const on = force ?? !isSelected(key)
  selected.value = on ? [...selected.value, key] : selected.value.filter((k) => k !== key)
}

function cancelPress() {
  if (pressTimer) { clearTimeout(pressTimer); pressTimer = null }
}

function onPointerDown(e: PointerEvent, s: SessionItem) {
  if (e.pointerType === 'mouse' || selecting.value) return
  cancelPress()
  pressAt = { x: e.clientX, y: e.clientY }
  suppressClick = false
  pressTimer = setTimeout(() => {
    pressTimer = null
    suppressClick = true
    nativeTick()
    enterSelection(s.key)
  }, 450)
}

function onPointerMove(e: PointerEvent) {
  if (pressTimer && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 10) cancelPress()
}

function onRowClick(e: MouseEvent, s: SessionItem) {
  if ((e.target as HTMLElement).closest('[role="checkbox"]')) return
  if (suppressClick) { suppressClick = false; e.preventDefault(); return }
  if (selecting.value) { e.preventDefault(); toggleSelected(s.key); return }
  if (e.metaKey || e.ctrlKey) { e.preventDefault(); enterSelection(s.key) }
}

function openSelectMenu(e: MouseEvent, s: SessionItem) {
  selectMenuKey = s.key
  selectMenu.value = { x: e.clientX, y: e.clientY, key: s.key }
}

const selectMenuActions = computed(() => [{
  label: 'Select multiple',
  icon: 'lucide:check-square',
  onSelect: () => {
    const key = selectMenuKey
    selectMenu.value = null
    if (key) enterSelection(key)
  },
}])

function selectAll() {
  selected.value = [...new Set([...selected.value, ...visible.value.map((s) => s.key)])]
}

function cancelSelection() { exitSelection() }

function onKeys(e: KeyboardEvent) {
  if (e.key === 'Escape' && selecting.value) { e.preventDefault(); exitSelection() }
}
function onBack() {
  if (selecting.value) exitSelection(true)
}
onMounted(() => {
  document.addEventListener('keydown', onKeys)
  window.addEventListener('popstate', onBack)
})
onBeforeUnmount(() => {
  cancelPress()
  document.removeEventListener('keydown', onKeys)
  window.removeEventListener('popstate', onBack)
})

// ── bulk actions ───────────────────────────────────────────
const bulkBusy = ref(false)
const projectOpen = ref(false)
const projectNew = ref(false)
const savingProject = ref(false)
const projectDraft = reactive({ label: '', goal: '' })

function openMove() {
  if (!selected.value.length) return
  projectNew.value = false
  projectOpen.value = true
}

function reportBulk(title: string, ok: number, failed: string[], skipped = 0) {
  toast.push({
    title: `${title}: ${ok} chat${ok === 1 ? '' : 's'}`,
    text: failed.length ? `${failed.length} failed — ${failed[0]}` : skipped ? `${skipped} protected skipped` : undefined,
    tone: failed.length ? 'warning' : 'neutral',
    duration: 5000,
  })
}

async function bulkDelete() {
  if (!deletable.value.length || bulkBusy.value) return
  const skipped = selectedItems.value.length - deletable.value.length
  if (!await confirm({
    title: `Delete ${deletable.value.length} chat${deletable.value.length === 1 ? '' : 's'}?`,
    text: skipped ? `${skipped} protected chat${skipped === 1 ? '' : 's'} will be skipped.` : 'Messages and their saved copies are removed. This can’t be undone.',
    confirmLabel: 'Delete',
    danger: true,
  })) return
  const doomed = deletable.value.map((s) => s.key)
  bulkBusy.value = true
  const failed: string[] = []
  let ok = 0
  try {
    for (const s of deletable.value) {
      try { await remove(s.key); ok++ } catch (e) { failed.push(`${s.title}: ${errMsg(e)}`) }
    }
  } finally {
    bulkBusy.value = false
    exitSelection()
    await refresh({ silent: true }).catch(() => {})
  }
  if (doomed.includes(activeKey.value)) navigateTo('/')
  reportBulk('Deleted', ok, failed, skipped)
}

async function bulkArchive() {
  if (!archivable.value.length || bulkBusy.value) return
  if (!await confirm({
    title: `Archive ${archivable.value.length} chat${archivable.value.length === 1 ? '' : 's'}?`,
    text: 'They leave the main list and can be unarchived later.',
    confirmLabel: 'Archive',
  })) return
  bulkBusy.value = true
  const failed: string[] = []
  let ok = 0
  try {
    for (const s of archivable.value) {
      try { await archive(s.key, true); ok++ } catch (e) { failed.push(`${s.title}: ${errMsg(e)}`) }
    }
  } finally {
    bulkBusy.value = false
    exitSelection()
    await refresh({ silent: true }).catch(() => {})
  }
  reportBulk('Archived', ok, failed)
}

async function bulkSetPinned(pinned: boolean) {
  if (!selectedItems.value.length || bulkBusy.value) return
  bulkBusy.value = true
  const failed: string[] = []
  let ok = 0
  try {
    for (const s of selectedItems.value) {
      try { await organizeSession(s.key, { pinned }); ok++ } catch (e) { failed.push(`${s.title}: ${errMsg(e)}`) }
    }
  } finally {
    bulkBusy.value = false
    exitSelection()
    await refresh({ silent: true }).catch(() => {})
  }
  reportBulk(pinned ? 'Pinned' : 'Unpinned', ok, failed)
}

async function moveTo(projectId: string | null) {
  if (!selected.value.length || bulkBusy.value) return
  bulkBusy.value = true
  const failed: string[] = []
  let ok = 0
  try {
    for (const s of selectedItems.value) {
      try { await organizeSession(s.key, { projectId }); ok++ } catch (e) { failed.push(`${s.title}: ${errMsg(e)}`) }
    }
  } finally {
    bulkBusy.value = false
    projectOpen.value = false
    exitSelection()
    await refresh({ silent: true }).catch(() => {})
  }
  reportBulk(projectId ? 'Moved' : 'Removed from project', ok, failed)
}

async function createProjectAndMove() {
  const label = projectDraft.label.trim()
  if (!label || savingProject.value) return
  savingProject.value = true
  try {
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `project-${Date.now()}`
    await saveProject({ id, label, directory: `/data/projects/${id}`, system_prompt: projectDraft.goal.trim() || null })
    projectDraft.label = ''
    projectDraft.goal = ''
    projectNew.value = false
    await moveTo(id)
  } catch (e) {
    toast.error("Couldn't create the project", errMsg(e))
  } finally { savingProject.value = false }
}

// The server has no session-merge API: unite is an honest client-side transcript export.
async function uniteChats() {
  if (selectedItems.value.length < 2 || bulkBusy.value) return
  const count = selectedItems.value.length
  bulkBusy.value = true
  try {
    const parts: string[] = []
    for (const s of selectedItems.value) parts.push(await exportMarkdown(s.key, s.title))
    const md = unitedChatsMarkdown(parts)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }))
    a.download = unitedChatsFileName()
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    exitSelection()
    toast.success('United chats', `${count}-chat transcript saved as a Markdown file; no new chat was created.`)
  } catch (e) {
    toast.error("Couldn't unite chats", errMsg(e))
  } finally { bulkBusy.value = false }
}

type BulkMenuItem = { label: string; icon: string; hint?: string; description?: string; disabled?: boolean; danger?: boolean; onSelect: () => void }

const moveMenuItem: BulkMenuItem = { label: 'Move to project', icon: 'lucide:folder-input', hint: 'Project', onSelect: openMove }
const bulkPinItem = computed<BulkMenuItem>(() => {
  const allPinned = selectedItems.value.length > 0 && selectedItems.value.every((s) => s.pinned)
  return {
    label: allPinned ? 'Unpin' : 'Pin to top',
    icon: allPinned ? 'lucide:pin-off' : 'lucide:pin',
    hint: allPinned ? undefined : 'Pinned',
    disabled: bulkBusy.value,
    onSelect: () => bulkSetPinned(!allPinned),
  }
})
const archiveMenuItem: BulkMenuItem = { label: 'Archive', icon: 'lucide:archive', hint: 'Hide', disabled: bulkBusy.value, onSelect: bulkArchive }
const uniteMenuItem: BulkMenuItem = {
  label: 'Unite chats',
  description: 'Create one combined transcript file (Moltis has no server chat-merge API)',
  icon: 'lucide:files',
  hint: 'Markdown',
  disabled: bulkBusy.value,
  onSelect: uniteChats,
}

// Overflow menu: only real actions, never empty rows for protected selections.
const bulkMenuItems = computed<(BulkMenuItem | 'divider')[]>(() => {
  const items: (BulkMenuItem | 'divider')[] = [bulkPinItem.value, moveMenuItem]
  if (archivable.value.length) items.push(archiveMenuItem)
  if (selected.value.length >= 2) {
    if (items.length > 1) items.push('divider')
    items.push(uniteMenuItem)
  }
  return items
})

const mobilePrimaryActions = computed(() => {
  const actions: { key: string; label: string; icon: string; danger?: boolean; run: () => void }[] = [
    { key: 'delete', label: 'Delete', icon: 'lucide:trash-2', danger: true, run: bulkDelete },
    { key: 'move', label: 'Move', icon: 'lucide:folder-input', run: openMove },
  ]
  if (archivable.value.length) actions.push({ key: 'archive', label: 'Archive', icon: 'lucide:archive', run: bulkArchive })
  return actions
})

const mobileOverflow = computed<BulkMenuItem[]>(() => (selected.value.length >= 2 ? [bulkPinItem.value, uniteMenuItem] : [bulkPinItem.value]))

function rel(ts: number) {
  const d = Date.now() - ts
  if (d < 60_000) return 'now'
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m`
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h`
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' })
}
</script>

<template>
  <div class="flex flex-col">
    <div v-if="selecting && !mobile" class="shrink-0 border-b border-line bg-surface/40 px-2 py-1.5" role="toolbar" aria-label="Bulk chat actions">
      <div class="flex items-center justify-between gap-1.5">
        <div class="flex min-w-0 items-center gap-0.5">
          <span class="truncate text-[14px] font-semibold text-fg" aria-live="polite">{{ selected.length }} selected</span>
          <button type="button" class="press min-h-11 shrink-0 rounded-lg px-1.5 text-[11px] text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-40" :disabled="allVisibleSelected" @click="selectAll">Select all</button>
          <button type="button" class="press min-h-11 shrink-0 rounded-lg px-1.5 text-[11px] text-muted hover:bg-surface-2 hover:text-fg" @click="cancelSelection">Clear</button>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <UiTooltip :text="deletable.length ? 'Delete selected chats' : 'Launchpad, channels and routines can’t be bulk-deleted.'" side="bottom">
            <button type="button" class="press inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-danger/30 px-2 text-[11px] font-semibold text-danger transition-colors hover:bg-danger-soft disabled:opacity-40" :disabled="!deletable.length || bulkBusy" @click="bulkDelete">
              <Icon name="lucide:trash-2" class="size-4" aria-hidden="true" /><span>Delete</span>
            </button>
          </UiTooltip>
          <UiMenu :items="bulkMenuItems" label="More bulk actions">
            <template #trigger>
              <UiIconButton icon="lucide:ellipsis" label="Actions" />
            </template>
          </UiMenu>
        </div>
      </div>
    </div>

    <div v-if="searchOpen" class="flex shrink-0 items-center gap-1 px-3 pb-2">
      <UiInput ref="searchInput" v-model="query" icon="lucide:search" placeholder="Search chats" aria-label="Search chats" autofocus class="!h-10 min-w-0 flex-1" @keydown.esc.stop="searchOpen = false" />
      <UiIconButton icon="lucide:x" label="Close search" size="sm" @click="searchOpen = false" />
    </div>

    <ChatDefaultChatCard v-if="!bot" @navigate="emit('navigate')" />
    <div v-if="stale && online" class="flex shrink-0 items-start gap-1.5 px-3 pb-1 text-[11px] leading-tight text-faint" role="status" aria-live="polite">
      <Icon name="lucide:history" class="mt-px size-3" aria-hidden="true" />
      <span class="flex flex-col"><strong class="font-semibold text-muted">Saved</strong><span>updating…</span></span>
    </div>

    <div class="scroll-y min-h-0 flex-1 px-2 pb-3">
      <!-- search results -->
      <template v-if="query.trim()">
        <div v-if="searchBusy" class="flex flex-col gap-2 px-1 pt-1">
          <UiSkeleton v-for="i in 4" :key="i" class="h-14" />
        </div>
        <UiEmpty v-else-if="!hits.length && debounced.trim()" compact icon="lucide:search-x" title="Nothing found" text="Try other words." />
        <button
          v-for="h in hits"
          v-else
          :key="`${h.sessionKey}-${h.messageIndex}`"
          type="button"
          class="press flex w-full flex-col gap-0.5 rounded-xl px-3 py-2.5 text-left hover:bg-surface-2"
          @click="go(h.sessionKey)"
        >
          <span class="flex items-center gap-1.5 truncate text-sm font-medium text-fg">
            {{ h.label || h.sessionKey }}
            <UiBadge v-if="h.pinned" class="!h-5" tone="accent">Pinned</UiBadge>
            <UiBadge v-if="h.archived" class="!h-5">Archived</UiBadge>
          </span>
          <span class="line-clamp-2 text-[13px] text-muted">{{ messageProse(h.snippet) }}</span>
        </button>
      </template>

      <!-- grouped list -->
      <template v-else>
        <div v-if="loading && !sessions.length" class="flex flex-col gap-2 px-1 pt-1">
          <UiSkeleton v-for="i in 6" :key="i" class="h-12" />
        </div>
        <div v-else-if="error && !sessions.length" class="px-2 py-6 text-center">
          <p class="text-sm text-muted">Couldn't load your chats.</p>
          <UiButton size="sm" variant="ghost" icon="lucide:rotate-ccw" class="mt-2" @click="refresh()">Retry</UiButton>
        </div>
        <UiEmpty v-else-if="!visible.length && bot && !showArchived" compact icon="lucide:message-circle-dashed" :title="`No chats with ${bot.name} yet`">
          <template #action>
            <UiButton size="sm" variant="soft" icon="lucide:square-pen" :to="`/?agent=${encodeURIComponent(bot.id)}`" @click="emit('navigate')">Start one</UiButton>
          </template>
        </UiEmpty>
        <UiEmpty v-else-if="!visible.length" compact :icon="showArchived ? 'lucide:archive' : 'lucide:message-circle-dashed'" :title="showArchived ? 'No archived chats' : 'No chats yet'" :text="showArchived ? undefined : 'Say hi and it will show up here.'" />

        <section v-for="g in groups" :key="g.label" class="mb-2">
          <h3 class="sticky top-0 z-[1] bg-gradient-to-b from-[var(--c-surface)] to-transparent px-3 pt-2 pb-1 text-[11px] font-semibold tracking-[0.07em] text-faint uppercase">{{ g.label }}</h3>
          <TransitionGroup tag="ul" name="rise" class="flex flex-col gap-px">
            <li v-for="s in g.items" :key="s.key" class="chat-row group relative" @contextmenu.prevent="openSelectMenu($event, s)">
              <NuxtLink
                :to="`/c/${encodeURIComponent(s.key)}`"
                :aria-current="!selecting && activeKey === s.key ? 'page' : undefined"
                :class="['chat-row-link press flex min-h-11 items-center gap-1.5 rounded-xl py-2 pl-2 transition-colors', selecting && isSelected(s.key) ? 'bg-accent-soft' : activeKey === s.key && !selecting ? 'bg-surface-3' : 'hover:bg-surface-2']"
                @pointerdown="onPointerDown($event, s)"
                @pointermove="onPointerMove"
                @pointerup="cancelPress"
                @pointercancel="cancelPress"
                @pointerleave="cancelPress"
                @click="onRowClick($event, s)"
              >
                <button
                  v-if="selecting"
                  type="button"
                  role="checkbox"
                  :aria-checked="isSelected(s.key)"
                  :aria-label="`Select ${s.title}`"
                  class="grid size-11 shrink-0 place-items-center rounded-full"
                  @click.stop.prevent="toggleSelected(s.key)"
                >
                  <span :class="['grid size-5 place-items-center rounded-full border-2 transition-colors', isSelected(s.key) ? 'border-accent bg-accent text-bg' : 'border-line-strong bg-surface-2']">
                    <Icon v-if="isSelected(s.key)" name="lucide:check" class="size-3" aria-hidden="true" />
                  </span>
                </button>
                <span class="min-w-0 flex-1">
                  <span class="flex min-w-0 items-center gap-1.5">
                    <Icon v-if="s.pinned" name="lucide:pin" class="size-3 shrink-0 text-accent" aria-hidden="true" />
                    <span v-if="s.unread && !s.replying" class="flex shrink-0 items-center gap-1" :aria-label="s.routine ? 'Routine update' : 'Unread'" role="img" :title="s.routine ? 'Routine update' : 'Unread'">
                      <span class="size-1.5 rounded-full bg-accent" aria-hidden="true" />
                      <Icon v-if="s.routine" name="lucide:repeat" class="size-3 text-accent" aria-hidden="true" />
                    </span>
                    <UiAgentAvatar v-if="agentIdOf(s) !== crew.defaultId.value" :id="agentIdOf(s)" :name="agentName(agentIdOf(s))" :size="16" />
                    <span class="min-w-0 truncate text-sm font-semibold text-fg">{{ s.title }}</span>
                  </span>
                  <span v-if="s.replying" class="mt-0.5 flex items-center gap-1.5 text-[12px] text-accent"><UiDots :count="3" label="Working" />Working…</span>
                  <span v-else-if="s.preview || s.projectId" class="mt-0.5 block truncate text-[12px] text-faint"><span v-if="s.projectId" class="text-accent">{{ projectName(s.projectId) }}<template v-if="s.preview"> · </template></span>{{ s.preview }}</span>
                </span>
                <span class="chat-row-time ml-auto w-11 shrink-0 text-right text-[11px] leading-none whitespace-nowrap text-faint">{{ rel(s.updatedAt) }}</span>
              </NuxtLink>

              <div class="chat-row-actions absolute top-1/2 right-1 -translate-y-1/2">
                <UiMenu :items="menuFor(s)" label="Chat actions">
                  <template #trigger>
                    <button type="button" class="press grid size-8 place-items-center rounded-pill bg-surface-3/90 text-muted shadow-soft hover:bg-surface-3 hover:text-fg" aria-label="Chat actions">
                      <Icon name="lucide:ellipsis" class="size-4" aria-hidden="true" />
                    </button>
                  </template>
                </UiMenu>
              </div>
            </li>
          </TransitionGroup>
        </section>

        <div v-if="hasMore" class="flex justify-center py-2">
          <UiButton size="sm" variant="ghost" @click="loadMore()">Show more</UiButton>
        </div>
        <button
          v-if="archivedCount || showArchived"
          type="button"
          class="press mt-1 flex h-10 w-full items-center gap-2 rounded-xl px-3 text-[13px] text-faint hover:bg-surface-2 hover:text-fg"
          @click="showArchived = !showArchived"
        >
          <Icon :name="showArchived ? 'lucide:arrow-left' : 'lucide:archive'" class="size-4" aria-hidden="true" />
          {{ showArchived ? 'Back to chats' : `Archived (${archivedCount})` }}
        </button>
      </template>
    </div>

    <div v-if="selecting && mobile" class="shrink-0 border-t border-line bg-surface px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]" role="toolbar" aria-label="Bulk chat actions">
      <div class="flex items-center justify-between gap-1">
        <span class="text-[15px] font-semibold text-fg" aria-live="polite">{{ selected.length }} selected</span>
        <div class="flex items-center gap-0.5">
          <button type="button" class="press min-h-11 rounded-xl px-2 text-[12px] text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-40" :disabled="allVisibleSelected" @click="selectAll">Select all</button>
          <button type="button" class="press min-h-11 rounded-xl px-2 text-[12px] font-medium text-fg hover:bg-surface-2" @click="cancelSelection">Clear</button>
          <UiMenu v-if="mobileOverflow.length" :items="mobileOverflow" label="More bulk actions">
            <template #trigger>
              <button type="button" class="press inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-[12px] text-muted hover:bg-surface-2 hover:text-fg">
                More<Icon name="lucide:chevron-down" class="size-3.5" aria-hidden="true" />
              </button>
            </template>
          </UiMenu>
        </div>
      </div>
      <div class="mt-1.5 grid grid-cols-3 gap-1.5">
        <button
          v-for="a in mobilePrimaryActions"
          :key="a.key"
          type="button"
          :disabled="bulkBusy"
          :class="['press flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl border border-line bg-surface-2/60 px-1 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg disabled:opacity-40', a.danger && '!border-danger/30 !text-danger hover:!bg-danger-soft']"
          @click="a.run()"
        >
          <Icon :name="a.icon" class="size-[18px]" aria-hidden="true" />
          <span class="whitespace-nowrap">{{ a.label }}</span>
        </button>
      </div>
    </div>

    <UiDialog v-model:open="renameOpen" title="Rename chat">
      <form id="rename-form" @submit.prevent="saveRename">
        <UiInput v-model="newLabel" placeholder="Chat name" autofocus aria-label="Chat name">
          <template #trailing>
            <UiIconButton icon="lucide:wand-sparkles" label="Suggest a name" size="sm" :loading="suggesting" class="mr-1" @click="suggest" />
          </template>
        </UiInput>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="renaming = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="rename-form" :loading="savingName">Save</UiButton>
      </template>
    </UiDialog>

    <UiSheet v-model:open="projectOpen" side="right" title="Move to project" description="Group the selected chats so their context carries over.">
      <div class="flex flex-col gap-2">
        <UiListItem title="No project" subtitle="Keep them standalone" icon="lucide:unlink" interactive @click="moveTo(null)" />
        <UiListItem v-for="p in projects" :key="p.id" :title="p.label" :subtitle="p.directory || 'Chats only'" icon="lucide:folder-kanban" interactive @click="moveTo(p.id)" />
        <UiEmpty v-if="!projects.length && !projectNew" icon="lucide:folder-kanban" title="No projects yet" text="Create one to collect related chats and their context." />
        <UiButton v-if="!projectNew" variant="soft" icon="lucide:plus" block @click="projectNew = true">New project</UiButton>
        <div v-else class="flex flex-col gap-2 rounded-2xl border border-line bg-surface-2/60 p-3">
          <UiField label="Name"><UiInput v-model="projectDraft.label" placeholder="Launch campaign" autofocus aria-label="Project name" /></UiField>
          <UiField label="What should it know?" hint="Optional context every chat in this project gets"><UiTextarea v-model="projectDraft.goal" :rows="3" placeholder="Audience, goals, links, tone…" /></UiField>
          <div class="flex justify-end gap-2">
            <UiButton variant="ghost" size="sm" @click="projectNew = false">Cancel</UiButton>
            <UiButton variant="solid" size="sm" :loading="savingProject" :disabled="!projectDraft.label.trim()" @click="createProjectAndMove">Create &amp; move</UiButton>
          </div>
        </div>
      </div>
    </UiSheet>

    <ChatMessageMenu v-if="selectMenu" :x="selectMenu.x" :y="selectMenu.y" :actions="selectMenuActions" @close="selectMenu = null" />
  </div>
</template>
