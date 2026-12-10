<script setup lang="ts">
import { useSessions, groupByDate, canRename, canArchive, type SessionItem } from '~/api/sessions'
// Explicit import: Nuxt auto-imports this file as ChatDefaultChatCard because of its directory.
import ChatDefaultChatCard from '~/components/chat/DefaultChatCard.vue'
import { errMsg } from '~/api/shared'

const emit = defineEmits<{ navigate: [] }>()
const route = useRoute()
const toast = useToast()
const { confirm } = useConfirm()
const { sessions, loading, error, stale, hasMore, refresh, loadMore, search, rename, archive, remove, share, generateTitle } = useSessions()

const online = useOnline()
const activeKey = computed(() => (route.path.startsWith('/c/') ? decodeURIComponent(String(route.params.key ?? '')) : ''))
const showArchived = ref(false)
const query = ref('')
const searchInput = useTemplateRef<{ focus: () => void }>('searchInput')
onMounted(() => window.addEventListener('moltis:focus-search', () => searchInput.value?.focus()))
const debounced = refDebounced(query, 250)
const hits = shallowRef<Awaited<ReturnType<typeof search>>>([])
const searching = ref(false)

watch(debounced, async (q) => {
  if (!q.trim()) {
    hits.value = []
    return
  }
  searching.value = true
  try {
    hits.value = await search(q.trim(), { includeArchived: true, limit: 30 })
  } catch (e) {
    toast.error('Search failed', errMsg(e))
  } finally {
    searching.value = false
  }
})

// `main` lives in the pinned Assistant card above, never in the dated list.
const visible = computed(() => sessions.value.filter((s) => s.archived === showArchived.value && s.kind !== 'main'))
const archivedCount = computed(() => sessions.value.filter((s) => s.archived && s.kind !== 'main').length)
const groups = computed(() => groupByDate(visible.value))

const KIND_ICON: Record<string, string> = { main: 'lucide:house', chat: 'lucide:message-circle', channel: 'lucide:messages-square', cron: 'lucide:alarm-clock' }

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
    ...(canRename(s.key) ? [{ label: 'Rename', icon: 'lucide:pencil', onSelect: () => startRename(s) }] : []),
    { label: 'Copy share link', icon: 'lucide:link', onSelect: () => shareLink(s) },
    ...(canArchive(s) ? [{ label: s.archived ? 'Unarchive' : 'Archive', icon: s.archived ? 'lucide:archive-restore' : 'lucide:archive', onSelect: () => toggleArchive(s) }] : []),
    ...(s.key !== 'main' ? ['divider' as const, { label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => del(s) }] : []),
  ]
}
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
    <div class="shrink-0 px-3 pb-2">
      <UiInput ref="searchInput" v-model="query" icon="lucide:search" placeholder="Search chats" clearable aria-label="Search chats" class="!h-10" />
    </div>

    <ChatDefaultChatCard @navigate="emit('navigate')" />
    <div v-if="stale && online" class="flex shrink-0 items-start gap-1.5 px-3 pb-1 text-[11px] leading-tight text-faint" role="status" aria-live="polite">
      <Icon name="lucide:history" class="mt-px size-3" aria-hidden="true" />
      <span class="flex flex-col"><strong class="font-semibold text-muted">Saved</strong><span>updating…</span></span>
    </div>

    <div class="scroll-y min-h-0 flex-1 px-2 pb-3">
      <!-- search results -->
      <template v-if="query.trim()">
        <div v-if="searching" class="flex flex-col gap-2 px-1 pt-1">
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
            <UiBadge v-if="h.archived" class="!h-5">Archived</UiBadge>
          </span>
          <span class="line-clamp-2 text-[13px] text-muted">{{ h.snippet }}</span>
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
        <UiEmpty v-else-if="!visible.length" compact :icon="showArchived ? 'lucide:archive' : 'lucide:message-circle-dashed'" :title="showArchived ? 'No archived chats' : 'No chats yet'" :text="showArchived ? undefined : 'Say hi and it will show up here.'" />

        <section v-for="g in groups" :key="g.label" class="mb-2">
          <h3 class="sticky top-0 z-[1] bg-gradient-to-b from-[var(--c-surface)] to-transparent px-3 pt-2 pb-1 text-[11px] font-semibold tracking-[0.07em] text-faint uppercase">{{ g.label }}</h3>
          <TransitionGroup tag="ul" name="rise" class="flex flex-col gap-px">
            <li v-for="s in g.items" :key="s.key" class="group relative">
              <NuxtLink
                :to="`/c/${encodeURIComponent(s.key)}`"
                :aria-current="activeKey === s.key ? 'page' : undefined"
                :class="['row-link press flex min-h-11 items-center gap-1.5 rounded-xl py-2 pl-2 transition-colors', activeKey === s.key ? 'bg-surface-3' : 'hover:bg-surface-2']"
                @click="emit('navigate')"
              >
                <span class="relative grid size-4 shrink-0 place-items-center text-faint">
                  <Icon :name="KIND_ICON[s.kind] ?? 'lucide:message-circle'" class="size-3.5" aria-hidden="true" />
                  <span v-if="s.unread && !s.replying" class="absolute -top-1 -right-1 size-2 rounded-pill bg-accent ring-2 ring-surface" aria-label="Unread" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm font-semibold text-fg">{{ s.title }}</span>
                  <span v-if="s.replying" class="mt-0.5 flex items-center gap-1.5 text-[12px] text-accent"><UiDots :count="3" label="Replying" />replying</span>
                  <span v-else-if="s.preview" class="mt-0.5 block truncate text-[12px] text-faint">{{ s.preview }}</span>
                </span>
                <span class="row-time ml-auto w-11 shrink-0 text-right text-[11px] leading-none whitespace-nowrap text-faint">{{ rel(s.updatedAt) }}</span>
              </NuxtLink>

              <div class="row-actions absolute top-1/2 right-1 -translate-y-1/2">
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
  </div>
</template>
<style scoped>
/* Row hover behaviour lives here, not in Tailwind variants: fine pointers swap the time for the kebab,
   touch pointers show both side by side (the row reserves the kebab gutter below). */
.row-link { padding-right: 0.5rem; }
.row-time { transition: opacity 150ms ease; }
.row-actions { opacity: 0; transition: opacity 150ms ease; }
.group:hover .row-actions,
.group:focus-within .row-actions { opacity: 1; }
.group:hover .row-time,
.group:focus-within .row-time { opacity: 0; }

@media (hover: none), (pointer: coarse) {
  .row-link { padding-right: 2.5rem; }
  .row-actions { opacity: 1; }
  .row-time { transition: none; }
  .group:hover .row-time,
  .group:focus-within .row-time { opacity: 1; }
}
</style>
