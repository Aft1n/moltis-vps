<script setup lang="ts">
import { useSettings, type ImportSource, type ImportResult, type ImportScan } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { detectImport, runImport } = useSettings()

interface CategoryDef { key: string; label: string; available: (s: ImportScan) => boolean; detail: (s: ImportScan) => string }
interface SourceDef { id: ImportSource; label: string; description: string; categories: CategoryDef[] }

const n = (value: unknown) => Number(value) || 0
const flag = (value: unknown) => value === true
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`

const sources: SourceDef[] = [
  {
    id: 'openclaw', label: 'OpenClaw', description: 'Identity, providers, skills, memory, channels and sessions from OpenClaw.',
    categories: [
      { key: 'identity', label: 'Identity', available: (s) => flag(s.identity_available), detail: () => '' },
      { key: 'providers', label: 'Providers', available: (s) => flag(s.providers_available), detail: () => '' },
      { key: 'skills', label: 'Skills', available: (s) => n(s.skills_count) > 0, detail: (s) => plural(n(s.skills_count), 'skill') },
      { key: 'memory', label: 'Memory', available: (s) => flag(s.memory_available), detail: (s) => plural(n(s.memory_files_count), 'file') },
      { key: 'channels', label: 'Channels', available: (s) => flag(s.channels_available), detail: () => '' },
      { key: 'sessions', label: 'Sessions', available: (s) => n(s.sessions_count) > 0, detail: (s) => plural(n(s.sessions_count), 'session') },
    ],
  },
  {
    id: 'claude', label: 'Claude Code', description: 'MCP servers, skills, commands and CLAUDE.md memory from Claude Code and Desktop.',
    categories: [
      { key: 'mcp_servers', label: 'MCP servers', available: (s) => flag(s.has_mcp_servers), detail: (s) => flag(s.has_desktop_config) ? 'Code + Desktop' : '' },
      { key: 'skills', label: 'Skills & commands', available: (s) => n(s.skills_count) + n(s.commands_count) > 0, detail: (s) => [n(s.skills_count) ? plural(n(s.skills_count), 'skill') : '', n(s.commands_count) ? plural(n(s.commands_count), 'command') : ''].filter(Boolean).join(', ') },
      { key: 'memory', label: 'Memory', available: (s) => flag(s.has_memory), detail: () => 'CLAUDE.md' },
    ],
  },
  {
    id: 'codex', label: 'Codex CLI', description: 'MCP servers and instruction files from Codex CLI.',
    categories: [
      { key: 'mcp_servers', label: 'MCP servers', available: (s) => n(s.mcp_servers_count) > 0, detail: (s) => plural(n(s.mcp_servers_count), 'server') },
      { key: 'memory', label: 'Instructions', available: (s) => flag(s.has_memory), detail: () => 'instructions.md' },
    ],
  },
  {
    id: 'hermes', label: 'Hermes', description: 'Provider credentials, skills and memory files from Hermes.',
    categories: [
      { key: 'credentials', label: 'Credentials', available: (s) => flag(s.has_credentials), detail: (s) => plural(n(s.credentials_count), 'provider') },
      { key: 'skills', label: 'Skills', available: (s) => n(s.skills_count) > 0, detail: (s) => plural(n(s.skills_count), 'skill') },
      { key: 'memory', label: 'Memory', available: (s) => flag(s.has_memory), detail: () => '' },
    ],
  },
]

interface SourceState {
  loading: boolean
  scan: ImportScan | null
  error: string | null
  selection: Record<string, boolean>
  importing: boolean
  result: ImportResult | null
}

const states = reactive<Record<ImportSource, SourceState>>({
  openclaw: { loading: true, scan: null, error: null, selection: {}, importing: false, result: null },
  claude: { loading: true, scan: null, error: null, selection: {}, importing: false, result: null },
  codex: { loading: true, scan: null, error: null, selection: {}, importing: false, result: null },
  hermes: { loading: true, scan: null, error: null, selection: {}, importing: false, result: null },
})

async function scan(source: SourceDef) {
  const state = states[source.id]
  state.loading = true
  state.error = null
  try {
    state.scan = await detectImport(source.id)
    state.selection = Object.fromEntries(source.categories.filter((c) => c.available(state.scan!)).map((c) => [c.key, true]))
  } catch (e) {
    state.error = errMsg(e)
  } finally {
    state.loading = false
  }
}

onMounted(() => { for (const source of sources) scan(source) })

async function importSource(source: SourceDef) {
  const state = states[source.id]
  state.importing = true
  try {
    const selection = Object.fromEntries(Object.entries(state.selection).filter(([, on]) => on))
    state.result = await runImport(source.id, selection)
    toast.success(`${source.label} import finished`, `${state.result.total_imported || 0} item(s) imported.`)
  } catch (e) {
    toast.error(`Couldn't import from ${source.label}`, errMsg(e))
  } finally {
    state.importing = false
  }
}

function reset(source: SourceDef) {
  const state = states[source.id]
  state.result = null
  scan(source)
}

const selectedAny = (source: SourceDef) => source.categories.some((c) => states[source.id].scan && c.available(states[source.id].scan!) && states[source.id].selection[c.key])
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <p class="text-[13px] leading-relaxed text-faint">Read-only copies from other agents. Your original files are never modified; you can keep using both side by side and re-import whenever you like.</p>

    <UiSection v-for="source in sources" :key="source.id" :title="source.label" :description="source.description">
      <template #actions>
        <UiBadge v-if="states[source.id].scan && !states[source.id].loading" :tone="states[source.id].scan?.detected ? 'success' : 'neutral'" dot>
          {{ states[source.id].scan?.detected ? 'Detected' : 'Not found' }}
        </UiBadge>
      </template>
      <UiCard>
        <div v-if="states[source.id].loading" class="flex flex-col gap-3"><UiSkeleton class="h-10 w-48" /><UiSkeleton class="h-10 w-64" /></div>
        <p v-else-if="states[source.id].error" class="text-[13px] text-danger">{{ states[source.id].error }}</p>
        <div v-else-if="!states[source.id].scan?.detected" class="flex flex-wrap items-center gap-3">
          <span class="text-[13px] text-muted">No {{ source.label }} installation detected.</span>
          <UiButton size="sm" icon="lucide:rotate-ccw" @click="scan(source)">Re-scan</UiButton>
        </div>
        <div v-else-if="states[source.id].result" class="flex flex-col gap-3">
          <p class="text-sm font-medium text-success">Import complete: {{ states[source.id].result?.total_imported || 0 }} item(s) imported.</p>
          <div v-if="states[source.id].result?.categories?.length" class="flex flex-col gap-1">
            <p v-for="cat in states[source.id].result?.categories" :key="cat.category" class="text-[13px] text-muted">
              <span class="font-mono">{{ cat.status === 'success' ? '✓' : cat.status === 'partial' ? '~' : cat.status === 'skipped' ? '-' : '!' }}</span>
              {{ cat.category }}: {{ cat.items_imported }} imported, {{ cat.items_skipped }} skipped
            </p>
          </div>
          <div><UiButton size="sm" icon="lucide:rotate-ccw" @click="reset(source)">Import again</UiButton></div>
        </div>
        <div v-else class="flex flex-col gap-4">
          <div class="grid gap-2 sm:grid-cols-2">
            <button
              v-for="cat in source.categories"
              :key="cat.key"
              type="button"
              :disabled="!cat.available(states[source.id].scan!)"
              :class="[
                'press flex items-start gap-3 rounded-2xl border p-3 text-left transition-colors',
                !cat.available(states[source.id].scan!) ? 'cursor-not-allowed border-line bg-surface-2/40 opacity-45'
                  : states[source.id].selection[cat.key] ? 'border-accent bg-accent-soft/20' : 'border-line bg-surface-2/60',
              ]"
              @click="states[source.id].selection[cat.key] = !states[source.id].selection[cat.key]"
            >
              <span class="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border" :class="states[source.id].selection[cat.key] && cat.available(states[source.id].scan!) ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong'">
                <Icon v-if="states[source.id].selection[cat.key] && cat.available(states[source.id].scan!)" name="lucide:check" class="size-3" aria-hidden="true" />
              </span>
              <span class="min-w-0">
                <span class="block text-sm font-medium text-fg">{{ cat.label }}</span>
                <span class="mt-0.5 block text-[12px] text-muted">{{ cat.available(states[source.id].scan!) ? cat.detail(states[source.id].scan!) || 'Available' : 'not found' }}</span>
              </span>
            </button>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <UiButton variant="solid" icon="lucide:download" :disabled="!selectedAny(source)" :loading="states[source.id].importing" @click="importSource(source)">Import selected</UiButton>
            <UiButton size="sm" icon="lucide:rotate-ccw" @click="scan(source)">Re-scan</UiButton>
            <span v-if="states[source.id].scan?.home_dir" class="truncate font-mono text-[12px] text-faint">{{ states[source.id].scan?.home_dir }}</span>
          </div>
        </div>
      </UiCard>
    </UiSection>
  </div>
</template>
