<script setup lang="ts">
import { useProjects, type Project, type ProjectContext } from '~/api/projects'
import { useSessions } from '~/api/sessions'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const chat = useChatStore()
const sessionApi = useSessions()
const { projects, loading, error, refresh, save, remove, detect, clearAll, completePath, context, cachedImages } = useProjects()

interface ProjectDraft {
  id: string
  isNew: boolean
  label: string
  directory: string
  systemPrompt: string
  setup: string
  teardown: string
  branchPrefix: string
  autoWorktree: boolean
  codeIndex: boolean
  sandboxImage: string
}

function blankProject(overrides: Partial<ProjectDraft> = {}): ProjectDraft {
  return {
    id: '', isNew: true, label: '', directory: '', systemPrompt: '',
    setup: '', teardown: '', branchPrefix: '', autoWorktree: false,
    codeIndex: true, sandboxImage: '',
    ...overrides,
  }
}

const editing = ref<ProjectDraft | null>(null)
const open = computed({ get: () => !!editing.value, set: (v) => { if (!v) editing.value = null } })
const saving = ref(false)
const formError = ref('')
const completions = ref<string[]>([])
const detecting = ref(false)
const clearing = ref(false)
const images = ref<string[]>([])
let completionTimer: ReturnType<typeof setTimeout> | undefined

const contextFor = ref<Project | null>(null)
const contextData = ref<ProjectContext | null>(null)
const contextLoading = ref(false)
const contextError = ref('')
const contextOpen = computed({ get: () => !!contextFor.value, set: (v) => { if (!v) contextFor.value = null } })

const sessionsFor = ref<Project | null>(null)
const sessionsOpen = computed({ get: () => !!sessionsFor.value, set: (v) => { if (!v) sessionsFor.value = null } })
const projectSessions = computed(() => {
  const id = sessionsFor.value?.id
  return id ? sessionApi.sessions.value.filter((s) => s.projectId === id) : []
})
const projectCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const s of sessionApi.sessions.value) {
    if (s.projectId) counts.set(s.projectId, (counts.get(s.projectId) ?? 0) + 1)
  }
  return counts
})

const slugify = (dir: string) => {
  const base = dir.replace(/\/+$/, '').split('/').filter(Boolean).pop() || 'project'
  return base.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'project'
}

watch(() => editing.value?.directory, (dir) => {
  if (editing.value?.isNew && dir) onDirectoryInput(dir)
  if (!editing.value || !dir || dir.trim().length < 2) {
    completions.value = []
    clearTimeout(completionTimer)
    return
  }
  clearTimeout(completionTimer)
  completionTimer = setTimeout(async () => {
    try { completions.value = await completePath(dir.trim()) } catch { completions.value = [] }
  }, 200)
})

onMounted(() => {
  cachedImages().then((tags) => { images.value = tags }).catch(() => { /* hint only */ })
  if (sessionApi.entries.value.length === 0) sessionApi.refresh({ silent: true }).catch(() => { /* sheet will be empty */ })
})
onBeforeUnmount(() => clearTimeout(completionTimer))

function pickCompletion(path: string) {
  if (!editing.value) return
  editing.value.directory = `${path}/`
  completions.value = []
}

function openNew() {
  editing.value = blankProject()
  formError.value = ''
}

function openEdit(p: Project) {
  editing.value = blankProject({
    id: p.id, isNew: false, label: p.label, directory: p.directory,
    systemPrompt: p.system_prompt ?? '',
    setup: p.setup_command ?? '',
    teardown: p.teardown_command ?? '',
    branchPrefix: p.branch_prefix ?? '',
    autoWorktree: !!p.auto_worktree,
    codeIndex: p.code_index_enabled !== false,
    sandboxImage: p.sandbox_image ?? '',
  })
  formError.value = ''
}

function onDirectoryInput(dir: string) {
  if (!editing.value || !editing.value.isNew) return
  if (!editing.value.label) editing.value.label = dir.replace(/\/+$/, '').split('/').filter(Boolean).pop() || ''
  if (!editing.value.id) editing.value.id = slugify(dir)
}

async function saveProject() {
  const d = editing.value
  if (!d) return
  const directory = d.directory.trim().replace(/\/+$/, '')
  if (!directory) { formError.value = 'Choose a folder first.'; return }
  formError.value = ''
  saving.value = true
  try {
    if (d.isNew) {
      if (projects.value.some((p) => p.directory.replace(/\/+$/, '') === directory)) {
        editing.value = null
        toast.info('Already added', 'That folder is already one of your projects.')
        return
      }
      const detected = await detect([directory])
      if (!detected.length) {
        const id = d.id.trim() || slugify(directory)
        await save({
          id,
          label: d.label.trim() || slugify(directory),
          directory,
          system_prompt: d.systemPrompt.trim() || null,
          setup_command: d.setup.trim() || null,
          teardown_command: d.teardown.trim() || null,
          branch_prefix: d.branchPrefix.trim() || null,
          auto_worktree: d.autoWorktree,
          code_index_enabled: d.codeIndex,
          sandbox_image: d.sandboxImage.trim() || null,
          detected: false,
        })
      }
      toast.success('Project added')
    } else {
      await save({
        id: d.id,
        label: d.label.trim() || d.id,
        directory,
        system_prompt: d.systemPrompt.trim() || null,
        setup_command: d.setup.trim() || null,
        teardown_command: d.teardown.trim() || null,
        branch_prefix: d.branchPrefix.trim() || null,
        auto_worktree: d.autoWorktree,
        code_index_enabled: d.codeIndex,
        sandbox_image: d.sandboxImage.trim() || null,
      })
      toast.success('Saved')
    }
    editing.value = null
  } catch (e) {
    toast.error("Couldn't save", errMsg(e))
  } finally {
    saving.value = false
  }
}

async function autoDetect() {
  detecting.value = true
  try {
    const found = await detect([])
    toast.success(found.length ? `Found ${found.length} project${found.length === 1 ? '' : 's'}` : 'Nothing new found')
  } catch (e) {
    toast.error("Couldn't scan folders", errMsg(e))
  } finally {
    detecting.value = false
  }
}

async function deleteProject(p: Project) {
  if (!await confirm({
    title: `Remove ${p.label || p.id}?`,
    text: 'Chats bound to it lose the project link. Nothing is deleted from disk.',
    confirmLabel: 'Remove',
    danger: true,
  })) return
  try {
    await remove(p.id)
    toast.success('Removed')
  } catch (e) {
    toast.error("Couldn't remove", errMsg(e))
  }
}

async function clearProjects() {
  if (!await confirm({
    title: 'Clear all projects?',
    text: `Removes ${projects.value.length} project entries from Moltis only. Your folders are untouched.`,
    confirmLabel: 'Clear all',
    danger: true,
  })) return
  clearing.value = true
  try {
    const n = await clearAll()
    toast.success(`${n} project${n === 1 ? '' : 's'} removed`)
  } catch (e) {
    toast.error("Couldn't clear projects", errMsg(e))
  } finally {
    clearing.value = false
  }
}

async function showContext(p: Project) {
  contextFor.value = p
  contextData.value = null
  contextError.value = ''
  contextLoading.value = true
  try {
    contextData.value = await context(p.id)
  } catch (e) {
    contextError.value = errMsg(e)
  } finally {
    contextLoading.value = false
  }
}

async function startChat(p: Project) {
  try {
    const key = await chat.newSession({ projectId: p.id })
    await navigateTo(`/c/${encodeURIComponent(key)}`)
  } catch (e) {
    toast.error("Couldn't start that chat", errMsg(e))
  }
}

const warningCount = (p: ProjectContext) =>
  p.context_files.reduce((n, f) => n + (f.warnings ?? []).filter((w) => w.severity === 'warning').length, 0)
</script>

<template>
  <UiPage title="Projects" subtitle="Tie chats to a codebase — context files, branches and setup commands come along." icon="lucide:folder-kanban">
    <template #actions>
      <UiIconButton icon="lucide:wand-sparkles" label="Auto-detect projects" :loading="detecting" @click="autoDetect" />
      <UiButton variant="solid" icon="lucide:plus" @click="openNew">New project</UiButton>
    </template>

    <div v-if="loading && !projects.length" class="flex flex-col gap-3">
      <UiSkeleton v-for="i in 4" :key="i" class="h-24" />
    </div>
    <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load projects" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>
    <UiEmpty v-else-if="!projects.length" icon="lucide:folder-kanban" title="No projects yet" text="Add a folder your assistant can work in, or scan the usual places on your machine.">
      <template #action>
        <UiButton variant="solid" icon="lucide:plus" @click="openNew">Add a folder</UiButton>
        <UiButton icon="lucide:wand-sparkles" :loading="detecting" @click="autoDetect">Auto-detect</UiButton>
      </template>
    </UiEmpty>

    <template v-else>
      <UiSection title="Your projects" :description="`${projects.length} folder${projects.length === 1 ? '' : 's'} · context files load automatically when a chat is bound`">
        <template #actions>
          <UiIconButton icon="lucide:refresh-cw" label="Refresh" size="sm" :loading="loading" @click="refresh()" />
          <UiButton variant="ghost" size="sm" icon="lucide:eraser" :loading="clearing" @click="clearProjects">Clear all</UiButton>
        </template>
        <div class="grid gap-3 sm:grid-cols-2">
          <UiCard
            v-for="(p, i) in projects"
            :key="p.id"
            interactive
            :padded="false"
            class="animate-fade-up"
            :style="{ animationDelay: `${i * 45}ms` }"
            @click="openEdit(p)"
          >
            <div class="flex flex-col gap-3 p-4">
              <div class="flex items-start gap-3">
                <UiAvatar emoji="📁" :name="p.label || p.id" :size="46" />
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="truncate text-[17px] font-semibold text-fg">{{ p.label || p.id }}</h3>
                    <UiBadge v-if="p.auto_worktree" tone="info">Worktree</UiBadge>
                    <UiBadge v-if="p.detected" tone="neutral">Auto</UiBadge>
                  </div>
                  <p class="mt-0.5 truncate font-mono text-xs text-faint">{{ p.directory }}</p>
                </div>
                <UiMenu
                  class="shrink-0"
                  :items="[
                    { label: 'Edit', icon: 'lucide:pencil', onSelect: () => openEdit(p) },
                    { label: 'Chats', icon: 'lucide:messages-square', onSelect: () => (sessionsFor = p) },
                    { label: 'Context files', icon: 'lucide:file-text', onSelect: () => showContext(p) },
                    { label: 'Start a chat', icon: 'lucide:message-circle-plus', onSelect: () => startChat(p) },
                    { label: 'Remove', icon: 'lucide:trash-2', danger: true, onSelect: () => deleteProject(p) },
                  ]"
                />
              </div>
              <p v-if="p.system_prompt" class="line-clamp-2 text-[13px] leading-relaxed text-muted italic">
                {{ p.system_prompt }}
              </p>
              <div class="flex flex-wrap items-center gap-1.5">
                <UiBadge v-if="p.setup_command" tone="neutral" icon="lucide:play">Setup</UiBadge>
                <UiBadge v-if="p.teardown_command" tone="neutral" icon="lucide:square">Teardown</UiBadge>
                <UiBadge v-if="p.branch_prefix" tone="accent">{{ p.branch_prefix }}/*</UiBadge>
                <UiBadge v-if="p.sandbox_image" tone="info" icon="lucide:container">Image</UiBadge>
                <UiBadge v-if="p.code_index_enabled !== false" tone="success" icon="lucide:search">Indexed</UiBadge>
                <UiBadge v-if="projectCounts.get(p.id)" tone="neutral" icon="lucide:messages-square">
                  {{ projectCounts.get(p.id) }} chats
                </UiBadge>
                <UiButton variant="ghost" size="sm" icon="lucide:message-circle" @click.stop="startChat(p)">Chat</UiButton>
              </div>
            </div>
          </UiCard>
        </div>
      </UiSection>
    </template>

    <!-- Create / edit project -->
    <UiSheet v-model:open="open" :title="editing?.isNew ? 'New project' : `Edit ${editing?.label}`" description="A folder your chats can work in, with its own context and git conventions.">
      <form v-if="editing" id="project-form" class="flex flex-col gap-4" @submit.prevent="saveProject">
        <div class="grid gap-4 sm:grid-cols-[1fr_5.5rem]">
          <UiField label="Label" required>
            <UiInput v-model="editing.label" placeholder="Website" autofocus />
          </UiField>
          <UiField label="Id" hint="Can't change later">
            <UiInput v-model="editing.id" :disabled="!editing.isNew" placeholder="website" class="font-mono" />
          </UiField>
        </div>
        <UiField label="Folder" hint="Absolute path to the codebase">
          <div class="relative">
            <UiInput
              v-model="editing.directory"
              icon="lucide:folder"
              placeholder="/Users/you/Projects/site"
              class="font-mono"
            />
            <div v-if="completions.length" class="absolute inset-x-0 top-full z-30 mt-1 max-h-56 scroll-y overflow-hidden rounded-xl border border-line bg-surface shadow-lift">
              <button
                v-for="c in completions"
                :key="c"
                type="button"
                class="flex w-full items-center gap-2 px-3 py-2 text-left font-mono text-[13px] text-fg hover:bg-surface-2"
                @click="pickCompletion(c)"
              >
                <Icon name="lucide:folder" class="size-4 shrink-0 text-faint" aria-hidden="true" />
                <span class="truncate">{{ c }}</span>
              </button>
            </div>
          </div>
        </UiField>
        <UiField label="Project prompt" hint="Extra instructions added to every chat in this project">
          <UiTextarea v-model="editing.systemPrompt" :rows="4" autoresize placeholder="This project is a Nuxt app — keep components small and accessible…" />
        </UiField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UiField label="Setup command" hint="Runs when a chat starts">
            <UiInput v-model="editing.setup" placeholder="pnpm install" class="font-mono" />
          </UiField>
          <UiField label="Teardown command" hint="Runs when a chat ends">
            <UiInput v-model="editing.teardown" placeholder="pnpm stop" class="font-mono" />
          </UiField>
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <UiField label="Branch prefix" hint="Auto-worktree branches get this prefix">
            <UiInput v-model="editing.branchPrefix" placeholder="moltis/" class="font-mono" />
          </UiField>
          <UiField label="Sandbox image" :hint="images.length ? 'Pick a cached image or type one' : 'Optional container image'">
            <UiInput v-model="editing.sandboxImage" placeholder="node:22" class="font-mono" />
            <div v-if="images.length" class="mt-1 flex flex-wrap gap-1.5">
              <button
                v-for="tag in images"
                :key="tag"
                type="button"
                :class="['rounded-pill px-2 py-1 font-mono text-[11px] transition-colors', editing.sandboxImage === tag ? 'bg-accent-soft text-accent' : 'bg-surface-2 text-muted hover:text-fg']"
                @click="editing.sandboxImage = tag"
              >{{ tag }}</button>
            </div>
          </UiField>
        </div>
        <UiSwitch v-model="editing.autoWorktree" label="Auto worktree" description="Give each chat its own git branch, isolated from your working tree." />
        <UiSwitch v-model="editing.codeIndex" label="Index this codebase" description="Make the code searchable to the assistant." />
        <p v-if="formError" class="text-[13px] text-danger" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="editing = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="project-form" :loading="saving">{{ editing?.isNew ? 'Add' : 'Save' }}</UiButton>
      </template>
    </UiSheet>

    <!-- Context files -->
    <UiSheet v-model:open="contextOpen" :title="contextFor ? `Context for ${contextFor.label || contextFor.id}` : 'Context'" description="Files Moltis loads into every chat bound to this project.">
      <div v-if="contextLoading" class="flex flex-col gap-2">
        <UiSkeleton v-for="i in 3" :key="i" class="h-16" />
      </div>
      <UiEmpty v-else-if="contextError" icon="lucide:cloud-off" title="Couldn't load context files" :text="contextError" compact>
        <template #action><UiButton icon="lucide:rotate-ccw" @click="contextFor && showContext(contextFor)">Try again</UiButton></template>
      </UiEmpty>
      <UiEmpty v-else-if="contextData && !contextData.context_files.length" icon="lucide:file-text" title="No context files found" text="Add a CLAUDE.md, AGENTS.md or .cursorrules to the folder and it will show up here." compact />
      <div v-else-if="contextData" class="flex flex-col gap-3">
        <UiBadge v-if="warningCount(contextData)" tone="warning" icon="lucide:shield-alert">
          {{ warningCount(contextData) }} safety warning{{ warningCount(contextData) === 1 ? '' : 's' }}
        </UiBadge>
        <UiCard v-for="f in contextData.context_files" :key="f.path" :padded="false" class="overflow-hidden">
          <div class="flex flex-wrap items-center gap-2 p-3.5">
            <Icon name="lucide:file-text" class="size-4 shrink-0 text-muted" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-sm font-medium text-fg">{{ f.path }}</span>
            <UiBadge tone="neutral">{{ f.kind }}</UiBadge>
            <span class="text-xs tabular-nums text-faint">{{ f.content.length.toLocaleString() }} chars</span>
          </div>
          <div v-if="f.warnings?.length" class="flex flex-col gap-1.5 border-t border-line px-3.5 py-2.5">
            <p v-for="w in f.warnings" :key="w.code" :class="['text-[13px]', w.severity === 'warning' ? 'text-warning' : 'text-muted']">
              <Icon name="lucide:shield-alert" class="mr-1 inline size-3.5" aria-hidden="true" />{{ w.message }}
            </p>
          </div>
          <details class="border-t border-line">
            <summary class="cursor-pointer px-3.5 py-2 text-[13px] text-muted select-none">View content</summary>
            <div class="px-3.5 pb-3.5"><UiCode :code="f.content" lang="markdown" wrap max-height="18rem" /></div>
          </details>
        </UiCard>
      </div>
    </UiSheet>

    <!-- Project chats -->
    <UiSheet v-model:open="sessionsOpen" :title="sessionsFor ? `Chats in ${sessionsFor.label || sessionsFor.id}` : 'Chats'" description="Every conversation bound to this project.">
      <div v-if="sessionsFor" class="flex flex-col gap-4">
        <UiButton variant="solid" icon="lucide:message-circle-plus" @click="startChat(sessionsFor)">New chat in this project</UiButton>
        <UiEmpty v-if="!projectSessions.length" icon="lucide:messages-square" title="No chats yet" text="Start one and it will be bound to this project." compact />
        <UiCard v-else :padded="false" class="divide-y divide-line">
          <UiListItem
            v-for="s in projectSessions"
            :key="s.key"
            :title="s.title"
            :subtitle="s.preview || s.key"
            icon="lucide:message-circle"
            :to="`/c/${encodeURIComponent(s.key)}`"
          >
            <template #trailing><UiBadge :tone="s.replying ? 'success' : 'neutral'" :dot="s.replying">{{ s.replying ? 'Replying' : 'Idle' }}</UiBadge></template>
          </UiListItem>
        </UiCard>
      </div>
    </UiSheet>
  </UiPage>
</template>
