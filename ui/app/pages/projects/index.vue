<script setup lang="ts">
import { useProjects, type Project, type ProjectContext } from '~/api/projects'
import { useSessions } from '~/api/sessions'
import { errMsg } from '~/api/shared'
import { isChatsOnly, projectWorkspace, sameProjectFolder } from '~/utils/project'

const toast = useToast()
const { confirm } = useConfirm()
const sessionApi = useSessions()
const { projects, loading, error, refresh, save, remove, detect, clearAll, completePath, context, cachedImages } = useProjects()

type Workspace = 'scratch' | 'notes' | 'folder'

interface ProjectDraft {
  id: string
  isNew: boolean
  label: string
  emoji: string
  workspace: string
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
    id: '', isNew: true, label: '', emoji: '✨', workspace: 'scratch', directory: '', systemPrompt: '',
    setup: '', teardown: '', branchPrefix: '', autoWorktree: false,
    codeIndex: false, sandboxImage: '',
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

const slugify = (text: string) =>
  text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project'

// Emoji is a client-side label preference; the server only stores the name.
const EMOJI_KEY = 'moltis-project-emojis'
const emojis = ref<Record<string, string>>({})
try {
  const saved = JSON.parse(localStorage.getItem(EMOJI_KEY) || '{}')
  if (saved && typeof saved === 'object') emojis.value = saved
} catch { /* private mode */ }

function projectEmoji(p: Project) {
  return emojis.value[p.id] || (isChatsOnly(p) ? '📝' : '📁')
}

function rememberEmoji(id: string, emoji: string) {
  emojis.value = { ...emojis.value, [id]: emoji }
  try { localStorage.setItem(EMOJI_KEY, JSON.stringify(emojis.value)) } catch { /* private mode */ }
}

const workspaceOf = (p: Project): Workspace => projectWorkspace(p)

const resolvedId = computed(() => {
  const d = editing.value
  return d ? (d.id.trim() || slugify(d.label)) : ''
})
const scratchPath = computed(() => `/data/projects/${slugify(resolvedId.value)}`)

const workspaceOptions = [
  { value: 'scratch', label: 'Scratch', icon: 'lucide:server' },
  { value: 'notes', label: 'Chats only', icon: 'lucide:notebook-pen' },
  { value: 'folder', label: 'Folder', icon: 'lucide:folder' },
]
const workspaceHint = computed(() => {
  const w = editing.value?.workspace
  if (w === 'notes') return 'Chats only — no folder needed. You can attach one later.'
  if (w === 'folder') return 'Use an existing folder on this machine.'
  return 'A fresh folder on the server, created for this project.'
})

const EMOJIS = ['✨', '📣', '🌱', '🔬', '🎯', '🧑‍💻', '📚', '🧩']
const emojiOptions = EMOJIS.map((e) => ({ value: e, label: e }))

interface Preset { value: string; emoji: string; label: string; goal: string; folder?: boolean }
const presets: Preset[] = [
  { value: 'launch', emoji: '📣', label: 'Launch campaign', goal: "We're launching something. Keep positioning, audience, copy drafts and deadlines in mind." },
  { value: 'audience', emoji: '🌱', label: 'Audience growth', goal: 'Help me grow an audience. Keep channels, experiments and what worked in mind.' },
  { value: 'research', emoji: '🔬', label: 'Research', goal: 'This is a research effort. Keep sources, open questions and findings together.' },
  { value: 'personal', emoji: '🎯', label: 'Personal goals', goal: 'Help me with personal goals. Keep the plan, progress and obstacles in mind.' },
  { value: 'coding', emoji: '🧑‍💻', label: 'Software project', goal: "A codebase I'm building. Keep conventions, decisions and setup in mind.", folder: true },
  { value: 'custom', emoji: '✨', label: '', goal: '' },
]
const presetOf = ref('')
const labelTouched = ref(false)
const goalTouched = ref(false)

function applyPreset(p: Preset) {
  presetOf.value = p.value
  const d = editing.value
  if (!d) return
  if (!labelTouched.value && p.label) d.label = p.label
  if (!goalTouched.value && p.goal) d.systemPrompt = p.goal
  d.emoji = p.emoji
  if (p.folder) { d.workspace = 'folder'; d.codeIndex = true; d.autoWorktree = false }
}

watch(() => editing.value?.directory, (dir) => {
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
  presetOf.value = ''
  labelTouched.value = false
  goalTouched.value = false
  formError.value = ''
}

function openEdit(p: Project) {
  editing.value = blankProject({
    id: p.id, isNew: false, label: p.label, emoji: projectEmoji(p),
    workspace: workspaceOf(p), directory: p.directory ?? '',
    systemPrompt: p.system_prompt ?? '',
    setup: p.setup_command ?? '',
    teardown: p.teardown_command ?? '',
    branchPrefix: p.branch_prefix ?? '',
    autoWorktree: !!p.auto_worktree,
    codeIndex: p.code_index_enabled !== false,
    sandboxImage: p.sandbox_image ?? '',
  })
  presetOf.value = ''
  labelTouched.value = true
  goalTouched.value = true
  formError.value = ''
}

async function saveProject() {
  const d = editing.value
  if (!d) return
  const label = d.label.trim()
  if (!label) { formError.value = 'Give your project a name.'; return }
  const id = resolvedId.value
  let directory = ''
  if (d.workspace === 'folder') {
    directory = d.directory.trim().replace(/\/+$/, '')
    if (!directory) { formError.value = 'Pick an existing folder, or switch to a scratch workspace on the server.'; return }
  } else if (d.workspace === 'scratch') {
    directory = scratchPath.value
  }
  formError.value = ''

  const clash = projects.value.find((p) => (d.isNew || p.id !== d.id)
    && (d.workspace === 'folder' ? sameProjectFolder(p, directory) : p.id === id))
  if (clash) {
    editing.value = null
    toast.info('Already added', d.workspace === 'folder' ? 'That folder is already one of your projects.' : `A project with the id "${id}" already exists — pick another id under Details.`)
    return
  }

  saving.value = true
  try {
    const detectedNow = d.isNew && d.workspace === 'folder' && (await detect([directory])).length > 0
    if (!detectedNow) {
      await save({
        id,
        label,
        directory,
        system_prompt: d.systemPrompt.trim() || null,
        setup_command: d.setup.trim() || null,
        teardown_command: d.teardown.trim() || null,
        branch_prefix: d.branchPrefix.trim() || null,
        auto_worktree: d.workspace === 'folder' && d.autoWorktree,
        code_index_enabled: d.workspace === 'folder' && d.codeIndex,
        sandbox_image: d.sandboxImage.trim() || null,
        detected: d.isNew ? false : undefined,
      })
      rememberEmoji(id, d.emoji)
    }
    toast.success(d.isNew ? 'Project added' : 'Saved')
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
    toast.success(found.length ? `Found ${found.length} folder${found.length === 1 ? '' : 's'}` : 'Nothing new found')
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

const warningCount = (p: ProjectContext) =>
  p.context_files.reduce((n, f) => n + (f.warnings ?? []).filter((w) => w.severity === 'warning').length, 0)
</script>

<template>
  <UiPage title="Projects" subtitle="Ongoing efforts your assistant keeps context for." icon="lucide:folder-kanban">
    <template #actions>
      <UiIconButton icon="lucide:wand-sparkles" label="Auto-detect folders" :loading="detecting" @click="autoDetect" />
      <UiButton variant="solid" icon="lucide:plus" @click="openNew">New project</UiButton>
    </template>

    <div v-if="loading && !projects.length" class="flex flex-col gap-3">
      <UiSkeleton v-for="i in 4" :key="i" class="h-24" />
    </div>
    <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load projects" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>
    <UiEmpty v-else-if="!projects.length" icon="lucide:folder-kanban" title="No projects yet" text="Projects are ongoing efforts — a launch, growing an audience, research. Each keeps its own scratch folder on the server, notes only, or an existing folder on your machine.">
      <template #action>
        <UiButton variant="solid" icon="lucide:plus" @click="openNew">Create a project</UiButton>
        <UiButton icon="lucide:wand-sparkles" :loading="detecting" @click="autoDetect">Auto-detect</UiButton>
      </template>
    </UiEmpty>

    <template v-else>
      <UiSection title="Your projects" :description="`${projects.length} project${projects.length === 1 ? '' : 's'} · context files load automatically when a chat is bound`">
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
                <UiAvatar :emoji="projectEmoji(p)" :name="p.label || p.id" :size="46" />
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="truncate text-[17px] font-semibold text-fg">{{ p.label || p.id }}</h3>
                    <UiBadge v-if="p.auto_worktree" tone="info">Worktree</UiBadge>
                    <UiBadge v-if="p.detected" tone="neutral">Auto</UiBadge>
                  </div>
                  <p v-if="p.system_prompt" class="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-muted">{{ p.system_prompt }}</p>
                  <p v-else class="mt-0.5 text-[13px] text-faint">No goal yet</p>
                </div>
                <UiMenu
                  class="shrink-0"
                  :items="[
                    { label: 'New chat in this project', icon: 'lucide:message-circle-plus', onSelect: () => navigateTo(`/?project=${encodeURIComponent(p.id)}`) },
                    { label: 'Edit', icon: 'lucide:pencil', onSelect: () => openEdit(p) },
                    { label: 'Chats', icon: 'lucide:messages-square', onSelect: () => (sessionsFor = p) },
                    { label: 'Context files', icon: 'lucide:file-text', onSelect: () => showContext(p) },
                    { label: 'Remove', icon: 'lucide:trash-2', danger: true, onSelect: () => deleteProject(p) },
                  ]"
                />
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <UiBadge v-if="isChatsOnly(p)" tone="neutral" icon="lucide:notebook-pen">Chats only</UiBadge>
                <UiBadge v-else-if="projectWorkspace(p) === 'scratch'" tone="accent" icon="lucide:server">Scratch</UiBadge>
                <span v-else class="min-w-0 max-w-full truncate font-mono text-[11px] text-faint" :title="p.directory ?? ''">{{ p.directory }}</span>
                <UiBadge v-if="p.setup_command" tone="neutral" icon="lucide:play">Setup</UiBadge>
                <UiBadge v-if="p.teardown_command" tone="neutral" icon="lucide:square">Teardown</UiBadge>
                <UiBadge v-if="p.branch_prefix" tone="accent">{{ p.branch_prefix }}/*</UiBadge>
                <UiBadge v-if="p.sandbox_image" tone="info" icon="lucide:container">Image</UiBadge>
                <UiBadge v-if="p.code_index_enabled !== false" tone="success" icon="lucide:search">Indexed</UiBadge>
                <UiBadge v-if="projectCounts.get(p.id)" tone="neutral" icon="lucide:messages-square">
                  {{ projectCounts.get(p.id) }} chats
                </UiBadge>
                <UiButton variant="ghost" size="sm" icon="lucide:message-circle" :to="`/?project=${encodeURIComponent(p.id)}`" @click.stop>New chat</UiButton>
              </div>
            </div>
          </UiCard>
        </div>
      </UiSection>
    </template>

    <!-- Create / edit project -->
    <UiSheet v-model:open="open" :title="editing?.isNew ? 'New project' : `Edit ${editing?.label}`" description="Name it, say what it's for, and choose where it lives.">
      <form v-if="editing" id="project-form" class="flex flex-col gap-4" @submit.prevent="saveProject">
        <div class="flex flex-col gap-2">
          <p class="text-[13px] text-faint">Not sure where to start? Pick a template.</p>
          <div class="flex flex-wrap gap-2">
            <UiButton
              v-for="t in presets"
              :key="t.value"
              size="sm"
              :variant="presetOf === t.value ? 'solid' : 'soft'"
              @click="applyPreset(t)"
            >
              <span class="mr-1" aria-hidden="true">{{ t.emoji }}</span>{{ t.label || 'Custom' }}
            </UiButton>
          </div>
        </div>

        <UiField label="Name" required>
          <UiInput v-model="editing.label" placeholder="e.g. Launch campaign" autofocus @input="labelTouched = true" />
        </UiField>
        <UiField label="Goal" hint="What should every chat in this project know?">
          <UiTextarea v-model="editing.systemPrompt" :rows="3" autoresize placeholder="We're launching in October — keep the audience, positioning and deadlines in mind." @input="goalTouched = true" />
        </UiField>
        <UiField label="Workspace" :hint="workspaceHint">
          <UiSegmented v-model="editing.workspace" :options="workspaceOptions" size="sm" block label="Workspace mode" />
        </UiField>
        <div v-if="editing.workspace === 'scratch'" class="rounded-xl border border-line bg-surface-2 px-3.5 py-3 font-mono text-[13px] text-muted">
          {{ scratchPath }}
        </div>
        <UiField v-else-if="editing.workspace === 'folder'" label="Folder" hint="Absolute path to the folder">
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

        <UiField label="Emoji" hint="Shown next to the name">
          <UiSegmented v-model="editing.emoji" :options="emojiOptions" size="sm" block label="Project emoji" />
        </UiField>

        <details class="rounded-xl border border-line">
          <summary class="cursor-pointer select-none px-3.5 py-2.5 text-[13px] font-medium text-muted">Details</summary>
          <div class="flex flex-col gap-4 border-t border-line p-3.5">
            <UiField label="Id" hint="Defaults to the name, lowercased. Used in URLs and the scratch folder.">
              <UiInput v-model="editing.id" :disabled="!editing.isNew" :placeholder="slugify(editing.label)" class="font-mono" />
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
            <UiSwitch v-if="editing.workspace === 'folder'" v-model="editing.autoWorktree" label="Auto worktree" description="Give each chat its own git branch, isolated from your working tree." />
            <UiSwitch v-if="editing.workspace === 'folder'" v-model="editing.codeIndex" label="Index this codebase" description="Make the code searchable to the assistant." />
          </div>
        </details>
        <p v-if="formError" class="text-[13px] text-danger" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="editing = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="project-form" :loading="saving">{{ editing?.isNew ? 'Create' : 'Save' }}</UiButton>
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
        <UiButton variant="solid" icon="lucide:message-circle-plus" :to="`/?project=${encodeURIComponent(sessionsFor.id)}`">New chat in this project</UiButton>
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
            <template #trailing><UiBadge :tone="s.replying ? 'success' : 'neutral'" :dot="s.replying">{{ s.replying ? 'Working…' : 'Idle' }}</UiBadge></template>
          </UiListItem>
        </UiCard>
      </div>
    </UiSheet>
  </UiPage>
</template>
