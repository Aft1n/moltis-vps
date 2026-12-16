<script setup lang="ts">
import { useMemory } from '~/api/memory'
import { errMsg } from '~/api/shared'
import { chatHref, filterMemoryEntries, groupMemoryEntries, type MemoryEntry } from '~/utils/memoryTimeline'

const toast = useToast()
const {
  timeline, timelineLoading, timelineError, timelineLoaded,
  loadTimeline, updateTimelineEntry, removeTimelineEntry, restoreTimelineEntry,
} = useMemory()

const search = ref('')
const editing = ref<{ id: string; text: string } | null>(null)
const saving = ref(false)
const busyId = ref<string | null>(null)

onMounted(() => { if (!timelineLoaded.value) void loadTimeline() })

const filtered = computed(() => filterMemoryEntries(timeline.value, search.value))
const groups = computed(() => groupMemoryEntries(filtered.value, Date.now()))
const hasSearch = computed(() => search.value.trim().length > 0)
const timeLabel = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function startEdit(entry: MemoryEntry) {
  editing.value = { id: entry.id, text: entry.text }
}

async function saveEdit() {
  if (!editing.value) return
  const text = editing.value.text.trim()
  if (!text) { toast.error('Memory cannot be empty'); return }
  saving.value = true
  try {
    await updateTimelineEntry(editing.value.id, text)
    editing.value = null
    toast.success('Memory updated')
  } catch (e) {
    toast.error("Couldn't update memory", errMsg(e))
  } finally {
    saving.value = false
  }
}

async function remove(entry: MemoryEntry) {
  busyId.value = entry.id
  try {
    const removed = await removeTimelineEntry(entry.id)
    if (!removed) return
    if (editing.value?.id === entry.id) editing.value = null
    toast.push({
      title: 'Memory deleted',
      tone: 'success',
      duration: 7000,
      action: {
        label: 'Undo',
        onSelect: () => {
          void restoreTimelineEntry(removed)
            .then(() => toast.success('Restored'))
            .catch((e) => toast.error("Couldn't restore memory", errMsg(e)))
        },
      },
    })
  } catch (e) {
    toast.error("Couldn't delete memory", errMsg(e))
  } finally {
    busyId.value = null
  }
}

async function reload() {
  await loadTimeline()
  if (timelineError.value) toast.error("Couldn't load memories", timelineError.value)
}
</script>

<template>
  <UiSection title="Timeline" description="What you chose to remember, newest first. Edit or delete anything here.">
    <template #actions>
      <UiBadge v-if="timeline.length" tone="accent">{{ timeline.length }}</UiBadge>
      <UiIconButton icon="lucide:refresh-cw" label="Refresh timeline" size="sm" :loading="timelineLoading" @click="reload" />
    </template>

    <UiInput v-model="search" icon="lucide:search" type="search" placeholder="Search memories" aria-label="Search memories" clearable class="max-w-md" />

    <div v-if="timelineLoading && !timelineLoaded" class="flex flex-col gap-2">
      <UiSkeleton class="h-16" />
      <UiSkeleton class="h-16" />
    </div>
    <UiEmpty v-else-if="timelineError && !timeline.length" compact icon="lucide:cloud-off" title="Couldn't load your memories" :text="timelineError">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="reload">Try again</UiButton></template>
    </UiEmpty>
    <UiEmpty
      v-else-if="!timeline.length"
      compact
      icon="lucide:notebook-pen"
      title="Nothing remembered yet"
      text="Use “Save to memory” on any chat message, or tell your assistant “remember that…”. Saved facts appear here grouped by day with a link to the chat they came from."
    >
      <template #action><UiButton icon="lucide:message-circle" to="/">Open a chat</UiButton></template>
    </UiEmpty>
    <UiEmpty
      v-else-if="!filtered.length"
      compact
      icon="lucide:search-x"
      title="No memories match"
      :text="`Nothing saved matches “${search.trim()}”.`"
    >
      <template #action><UiButton variant="ghost" @click="search = ''">Clear search</UiButton></template>
    </UiEmpty>

    <template v-else>
      <div v-for="group in groups" :key="group.key" class="flex flex-col gap-2">
        <div class="flex items-center gap-2 px-1">
          <h3 class="text-[13px] font-semibold text-muted">{{ group.label }}</h3>
          <span class="text-[12px] text-faint">{{ group.entries.length }}</span>
        </div>
        <UiCard :padded="false" class="divide-y divide-line">
          <article v-for="entry in group.entries" :key="entry.id" class="flex items-start gap-3 px-4 py-3.5">
            <div class="min-w-0 flex-1">
              <form v-if="editing?.id === entry.id" class="flex flex-col gap-2" @submit.prevent="saveEdit">
                <UiTextarea v-model="editing.text" :rows="3" autoresize aria-label="Edit memory" />
                <div class="flex justify-end gap-2">
                  <UiButton type="button" variant="ghost" size="sm" @click="editing = null">Cancel</UiButton>
                  <UiButton type="submit" variant="solid" size="sm" :loading="saving">Save</UiButton>
                </div>
              </form>
              <template v-else>
                <p class="text-[14.5px] leading-relaxed break-words whitespace-pre-wrap text-fg">{{ entry.text }}</p>
                <div class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-faint">
                  <NuxtLink
                    v-if="entry.chat"
                    :to="chatHref(entry.chat.key)"
                    class="inline-flex max-w-full items-center gap-1 text-accent hover:underline"
                  >
                    <Icon name="lucide:message-circle" class="size-3.5 shrink-0" aria-hidden="true" />
                    <span class="truncate">from chat: {{ entry.chat.title }}</span>
                  </NuxtLink>
                  <span>{{ timeLabel(entry.at) }}</span>
                </div>
              </template>
            </div>
            <div v-if="editing?.id !== entry.id" class="flex shrink-0 items-center gap-0.5">
              <UiIconButton icon="lucide:pencil" label="Edit memory" size="sm" class="!size-8" @click="startEdit(entry)" />
              <UiIconButton icon="lucide:trash-2" label="Delete memory" size="sm" variant="danger" class="!size-8" :loading="busyId === entry.id" @click="remove(entry)" />
            </div>
          </article>
        </UiCard>
      </div>
    </template>
  </UiSection>
</template>
