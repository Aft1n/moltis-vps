<script setup lang="ts">
import { useMemory, type MemoryConfig } from '~/api/memory'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { status, config, qmd, loading, error, saving, refresh, save } = useMemory()

const editing = ref<MemoryConfig | null>(null)
const open = computed({ get: () => !!editing.value, set: (v) => { if (!v) editing.value = null } })

function beginEdit() {
  if (config.value) editing.value = { ...config.value }
}

async function commit() {
  if (!editing.value) return
  try {
    await save({ ...editing.value })
    toast.success('Memory settings saved')
    editing.value = null
  } catch (e) {
    toast.error("Couldn't save memory settings", errMsg(e))
  }
}

const styleOptions = [
  { value: 'hybrid', label: 'Hybrid', hint: 'prompt file + search tools' },
  { value: 'prompt-only', label: 'Prompt only', hint: 'MEMORY.md only' },
  { value: 'search-only', label: 'Search only', hint: 'no prompt file' },
  { value: 'off', label: 'Off', hint: 'no memory' },
]
const promptModeOptions = [
  { value: 'live-reload', label: 'Live reload', hint: 'reread every turn' },
  { value: 'frozen-at-session-start', label: 'Frozen', hint: 'snapshot per session' },
]
const agentWriteOptions = [
  { value: 'hybrid', label: 'Hybrid', hint: 'MEMORY.md and memory/*.md' },
  { value: 'prompt-only', label: 'Prompt only', hint: 'MEMORY.md' },
  { value: 'search-only', label: 'Search only', hint: 'memory/*.md' },
  { value: 'off', label: 'Off', hint: 'no agent writes' },
]
const userWriteOptions = [
  { value: 'explicit-and-auto', label: 'Explicit and auto', hint: 'settings + silent signals' },
  { value: 'explicit-only', label: 'Explicit only' },
  { value: 'off', label: 'Off', hint: 'moltis.toml only' },
]
const providerOptions = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'local', label: 'Local GGUF', hint: 'offline' },
  { value: 'ollama', label: 'Ollama' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'custom', label: 'Custom', hint: 'OpenAI-compatible' },
]
const citationOptions = [
  { value: 'auto', label: 'Auto', hint: 'multi-file only' },
  { value: 'on', label: 'Always' },
  { value: 'off', label: 'Never' },
]
const mergeOptions = [
  { value: 'rrf', label: 'RRF', hint: 'rank fusion' },
  { value: 'linear', label: 'Linear', hint: 'weighted' },
]
const exportOptions = [
  { value: 'on-new-or-reset', label: 'On session change' },
  { value: 'off', label: 'Off' },
]
const backends = [
  { value: 'builtin', label: 'Built-in', hint: 'recommended', icon: 'lucide:database' },
  { value: 'zvec', label: 'Zvec', hint: 'experimental', icon: 'lucide:zap' },
  { value: 'qmd', label: 'QMD', hint: 'power users', icon: 'lucide:search-code' },
]

const labels: Record<string, string> = {
  hybrid: 'Hybrid', 'prompt-only': 'Prompt only', 'search-only': 'Search only', off: 'Off',
  'explicit-and-auto': 'Explicit and auto', 'explicit-only': 'Explicit only',
  builtin: 'Built-in', zvec: 'Zvec', qmd: 'QMD',
  auto: 'Auto', on: 'Always', never: 'Never',
  'live-reload': 'Live reload', 'frozen-at-session-start': 'Frozen per session',
  'on-new-or-reset': 'On session change',
  rrf: 'RRF', linear: 'Linear',
  local: 'Local GGUF', ollama: 'Ollama', openai: 'OpenAI', custom: 'Custom endpoint',
}
const label = (v?: string) => (v ? labels[v] || v : '—')

const backend = computed(() => status.value?.backend_type || config.value?.backend || 'builtin')

function setExtract(v: boolean) {
  if (editing.value) editing.value.auto_extract_interval = v ? 5 : 0
}
</script>

<template>
  <UiPage title="Memory" subtitle="What your assistant remembers across conversations" icon="lucide:brain">
    <template #actions>
      <UiButton icon="lucide:message-circle" to="/">Add in chat</UiButton>
      <UiIconButton icon="lucide:refresh-cw" label="Refresh memory" :loading="loading" @click="refresh()" />
    </template>

    <div v-if="loading && !status" class="flex flex-col gap-3">
      <UiSkeleton class="h-32" />
      <UiSkeleton class="h-20" />
    </div>
    <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load memory" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>
    <template v-else>
      <UiCard class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-[15px] font-semibold text-fg">Memory index</h2>
          <UiBadge tone="accent">{{ label(backend) }}</UiBadge>
          <UiBadge v-if="qmd?.available" tone="success" icon="lucide:check">QMD {{ qmd.version }}</UiBadge>
          <UiBadge v-else-if="backend === 'qmd'" tone="warning" icon="lucide:triangle-alert">QMD not found</UiBadge>
          <UiBadge
            v-if="status?.available !== false && status?.has_embeddings != null && config?.backend !== 'qmd' && editing?.provider !== 'qmd'"
            :tone="status?.has_embeddings === true ? 'success' : status?.has_embeddings === false && !config?.disable_rag ? 'warning' : 'neutral'"
          >{{ status?.has_embeddings === true ? 'Semantic recall on' : 'Keyword-only (no embeddings)' }}</UiBadge>
        </div>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <UiStat label="Files" :value="status?.total_files ?? 0" icon="lucide:file-text" />
          <UiStat label="Chunks" :value="status?.total_chunks ?? 0" icon="lucide:layers" />
          <UiStat label="DB size" :value="status?.db_size_display || '0 B'" icon="lucide:hard-drive" />
          <UiStat label="HNSW index" :value="status?.hnsw_percent != null ? `${status.hnsw_percent}%` : '—'" icon="lucide:git-fork" />
        </div>
        <div class="flex flex-wrap items-center gap-2 text-[13px] text-muted">
          <span>Embedding model:</span>
          <span class="font-mono text-fg">{{ status?.embedding_model || 'none' }}</span>
        </div>
        <UiProgress v-if="status?.hnsw_percent != null" :value="status.hnsw_percent" label="HNSW index" />
      </UiCard>

      <UiCard v-if="backend === 'qmd'" class="flex flex-col gap-2">
        <h2 class="text-[15px] font-semibold text-fg">QMD status</h2>
        <p v-if="qmd?.available" class="flex items-center gap-1.5 text-[13px] text-success">
          <Icon name="lucide:check" class="size-4" aria-hidden="true" />QMD is installed{{ qmd.version ? ` (${qmd.version})` : '' }}.
        </p>
        <p v-else class="flex items-center gap-2 text-[13px] text-warning">
          <Icon name="lucide:triangle-alert" class="size-4" aria-hidden="true" />QMD is not installed or not on PATH. Install with <code class="font-mono">npm i -g @tobilu/qmd</code>.
        </p>
        <a href="https://github.com/tobi/qmd" target="_blank" rel="noopener noreferrer" class="text-[13px] text-accent hover:underline">QMD documentation →</a>
      </UiCard>

      <UiCard class="flex flex-col gap-3">
        <div class="flex items-start gap-3">
          <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <Icon name="lucide:file-text" class="size-5" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <h2 class="text-[15px] font-semibold text-fg">Memories live in files</h2>
            <p class="mt-1 text-[13px] leading-relaxed text-muted">
              Long-term memory is Markdown: <span class="font-mono text-fg">MEMORY.md</span>,
              <span class="font-mono text-fg">USER.md</span> and <span class="font-mono text-fg">SOUL.md</span> in the assistant's private data directory.
              Add or change a memory by asking in chat, so the assistant writes the file and keeps its search index in sync.
            </p>
          </div>
        </div>
        <UiButton icon="lucide:message-circle" to="/" class="self-start">Ask the assistant to remember something</UiButton>
      </UiCard>

      <UiSection title="Learning and retrieval" description="How the assistant writes, finds and blends memories">
        <template #actions><UiButton size="sm" icon="lucide:sliders-horizontal" @click="beginEdit">Edit</UiButton></template>
        <UiCard :padded="false" class="divide-y divide-line">
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">Memory style</span>
            <UiBadge tone="accent">{{ label(config?.style) }}</UiBadge>
          </div>
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">Prompt memory</span>
            <UiBadge>{{ label(config?.prompt_memory_mode) }}</UiBadge>
          </div>
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">Agent writes</span>
            <UiBadge>{{ label(config?.agent_write_mode) }}</UiBadge>
          </div>
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">USER.md writes</span>
            <UiBadge>{{ label(config?.user_profile_write_mode) }}</UiBadge>
          </div>
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">Embeddings</span>
            <UiBadge>{{ label(config?.provider) }}</UiBadge>
          </div>
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">Citations</span>
            <UiBadge>{{ label(config?.citations) }}</UiBadge>
          </div>
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">Search blend</span>
            <UiBadge>{{ label(config?.search_merge_strategy) }}</UiBadge>
          </div>
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">LLM reranking</span>
            <UiBadge :tone="config?.llm_reranking ? 'success' : 'neutral'">{{ config?.llm_reranking ? 'On' : 'Off' }}</UiBadge>
          </div>
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">Recall before each turn</span>
            <UiBadge :tone="config?.enable_prefetch ? 'success' : 'neutral'">{{ config?.enable_prefetch ? `On · ${config.prefetch_limit} results` : 'Off' }}</UiBadge>
          </div>
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">Periodic extraction</span>
            <UiBadge :tone="config?.auto_extract_interval ? 'success' : 'neutral'">{{ config?.auto_extract_interval ? `Every ${config.auto_extract_interval} turns` : 'Off' }}</UiBadge>
          </div>
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <span class="text-[13px] text-muted">Session export</span>
            <UiBadge>{{ label(config?.session_export) }}</UiBadge>
          </div>
        </UiCard>
      </UiSection>

      <MemoryTimeline />

      <MemoryFiles />
    </template>

    <UiSheet v-model:open="open" title="Memory settings" description="How your assistant stores, finds and learns from memories." :width="'34rem'">
      <form v-if="editing" id="memory-settings-form" class="flex flex-col gap-5" @submit.prevent="commit">
        <UiField label="Memory style" hint="Hybrid keeps both the prompt file and search tools active.">
          <UiSelect v-model="editing.style" :options="styleOptions" />
        </UiField>

        <UiField label="Prompt memory mode" :hint="editing.style === 'search-only' || editing.style === 'off' ? 'Matters again once prompt memory is enabled.' : 'Live reload rereads MEMORY.md every turn.'">
          <UiSelect v-model="editing.prompt_memory_mode" :options="promptModeOptions" :disabled="editing.style === 'search-only' || editing.style === 'off'" />
        </UiField>

        <UiField label="Agent memory writes" hint="Where memory_save and compaction can write.">
          <UiSelect v-model="editing.agent_write_mode" :options="agentWriteOptions" />
        </UiField>

        <UiField label="USER.md writes" hint="Whether your profile is mirrored into USER.md.">
          <UiSelect v-model="editing.user_profile_write_mode" :options="userWriteOptions" />
        </UiField>

        <UiField label="Backend" hint="Built-in is pure Rust with no extra dependencies.">
          <div class="grid grid-cols-3 gap-1.5">
            <button
              v-for="b in backends"
              :key="b.value"
              type="button"
              :disabled="(b.value === 'zvec' && editing.zvec_feature_enabled === false) || (b.value === 'qmd' && editing.qmd_feature_enabled === false)"
              :aria-pressed="editing.backend === b.value"
              :class="['press flex flex-col items-center gap-0.5 rounded-xl border px-2 py-2.5 text-xs transition-colors disabled:opacity-40', editing.backend === b.value ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface-2 text-muted hover:text-fg']"
              @click="editing.backend = b.value"
            >
              <Icon :name="b.icon" class="size-4" aria-hidden="true" />
              <span class="font-medium">{{ b.label }}</span>
              <span class="text-[10px] text-faint">{{ b.hint }}</span>
            </button>
          </div>
        </UiField>
        <p v-if="editing.zvec_feature_enabled === false || editing.qmd_feature_enabled === false" class="text-[13px] text-warning">
          This build does not include {{ editing.zvec_feature_enabled === false ? 'Zvec' : '' }}{{ editing.zvec_feature_enabled === false && editing.qmd_feature_enabled === false ? ' or ' : '' }}{{ editing.qmd_feature_enabled === false ? 'QMD' : '' }}.
        </p>

        <UiField label="Embedding provider" :hint="editing.backend === 'qmd' ? 'QMD manages retrieval itself; this is kept for switching back.' : 'Used by the built-in backend for semantic search.'">
          <UiSelect v-model="editing.provider" :options="providerOptions" :disabled="editing.backend === 'qmd' || editing.disable_rag" />
        </UiField>

        <UiSwitch
          v-model="editing.disable_rag"
          label="Keyword-only search (disable embeddings)"
          description="Skips semantic/vector search for faster, offline keyword-only matching."
        />

        <UiField label="Citations" hint="Show source file and line numbers with results.">
          <UiSelect v-model="editing.citations" :options="citationOptions" />
        </UiField>

        <UiField label="Search merge strategy" hint="How vector and keyword hits are blended.">
          <UiSelect v-model="editing.search_merge_strategy" :options="mergeOptions" />
        </UiField>

        <UiSwitch v-model="editing.llm_reranking" label="LLM reranking" description="Re-score results with the model. Slower, more accurate." />

        <div class="flex flex-col gap-4 border-t border-line pt-4">
          <span class="text-sm font-semibold text-fg">Learning</span>
          <UiSwitch v-model="editing.enable_self_improvement" label="Skill self-improvement" description="Encourage reusable skills after complex tasks." />
          <UiSwitch v-model="editing.enable_prefetch" label="Memory recall" description="Recall relevant memories before each turn." />
          <UiField v-if="editing.enable_prefetch" label="Results per turn">
            <UiSlider v-model="editing.prefetch_limit" :min="1" :max="10" show-value />
          </UiField>
          <UiSwitch v-model="editing.enable_session_summary" label="Session-end summary" description="Summarise accomplishments when a session is reset." />
          <UiSwitch
            :model-value="editing.auto_extract_interval > 0"
            label="Periodic extraction"
            description="Save important context every few turns."
            @update:model-value="setExtract"
          />
          <UiField v-if="editing.auto_extract_interval > 0" label="Every N turns">
            <UiSlider v-model="editing.auto_extract_interval" :min="1" :max="50" show-value />
          </UiField>
        </div>

        <UiField label="Session export" hint="Export transcripts into searchable memory when a session rolls over.">
          <UiSelect v-model="editing.session_export" :options="exportOptions" />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="editing = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="memory-settings-form" :loading="saving">Save</UiButton>
      </template>
    </UiSheet>
  </UiPage>
</template>
