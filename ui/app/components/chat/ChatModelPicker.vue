<script setup lang="ts">
interface ModelInfo { id: string; displayName?: string; provider?: string; supportsVision?: boolean; supportsTools?: boolean; supportsReasoning?: boolean; preferred?: boolean; recommended?: boolean; unsupported?: boolean; unsupportedReason?: string | null }
const props = defineProps<{ models: ModelInfo[] }>()
const open = defineModel<boolean>('open', { default: false })
const model = defineModel<string | null>('model', { default: null })
const reasoning = defineModel<string>('reasoning', { default: '' })
const q = ref('')

const filtered = computed(() => {
  const s = q.value.trim().toLowerCase()
  return props.models.filter((m) => !s || `${m.displayName} ${m.id} ${m.provider}`.toLowerCase().includes(s))
})
const groups = computed(() => {
  const out = new Map<string, ModelInfo[]>()
  for (const m of filtered.value) {
    const k = m.provider || 'Other'
    out.set(k, [...(out.get(k) ?? []), m])
  }
  return [...out.entries()]
})
const selected = computed(() => props.models.find((m) => m.id === model.value))
function pick(m: ModelInfo) {
  model.value = m.id
  if (!m.supportsReasoning) reasoning.value = ''
}
const friendlyProvider = (p: string) => p.replace(/^custom-/, '').replace(/[-_]/g, ' ')
</script>

<template>
  <UiSheet v-model:open="open" title="Choose a brain" description="Different models are better at different things.">
    <div class="flex flex-col gap-4">
      <UiInput v-model="q" icon="lucide:search" placeholder="Search models" clearable aria-label="Search models" />
      <div v-if="selected?.supportsReasoning" class="flex flex-col gap-2 rounded-2xl border border-line bg-surface-2/60 p-3.5">
        <span class="flex items-center gap-2 text-sm font-medium text-fg"><Icon name="lucide:brain-circuit" class="size-4 text-accent" />How hard should I think?</span>
        <UiSegmented
          v-model="reasoning"
          block
          size="sm"
          label="Reasoning effort"
          :options="[{ value: '', label: 'Auto' }, { value: 'low', label: 'Quick' }, { value: 'medium', label: 'Careful' }, { value: 'high', label: 'Deep' }]"
        />
      </div>
      <button
        type="button"
        :class="['press flex min-h-12 items-center gap-3 rounded-2xl border px-3 text-left', !model ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2']"
        @click="model = null; reasoning = ''"
      >
        <Icon name="lucide:wand-sparkles" class="size-5 text-accent" aria-hidden="true" />
        <span class="flex-1"><span class="block text-[15px] font-medium">Default</span><span class="block text-xs text-muted">Use the chat's usual model</span></span>
        <Icon v-if="!model" name="lucide:check" class="size-4 text-accent" />
      </button>
      <UiEmpty v-if="!filtered.length" compact icon="lucide:cpu" title="No models found" :text="models.length ? 'Try another search.' : 'Connect an AI provider to get started.'">
        <template v-if="!models.length" #action><UiButton to="/models" variant="solid" size="sm">Connect a provider</UiButton></template>
      </UiEmpty>
      <section v-for="[provider, list] in groups" :key="provider" class="flex flex-col gap-1">
        <h3 class="px-1 pb-1 text-xs font-semibold tracking-[0.06em] text-faint uppercase">{{ friendlyProvider(provider) }}</h3>
        <button
          v-for="m in list"
          :key="m.id"
          type="button"
          :disabled="m.unsupported"
          :title="m.unsupportedReason || undefined"
          :class="['press flex min-h-12 items-center gap-3 rounded-2xl px-3 py-2 text-left disabled:opacity-45', model === m.id ? 'bg-accent-soft' : 'hover:bg-surface-2']"
          @click="pick(m)"
        >
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[15px] font-medium text-fg">{{ m.displayName || m.id }}</span>
            <span class="mt-1 flex flex-wrap gap-1">
              <UiBadge v-if="m.recommended" tone="accent">Recommended</UiBadge>
              <UiBadge v-if="m.supportsVision" tone="info" icon="lucide:eye">Sees images</UiBadge>
              <UiBadge v-if="m.supportsReasoning" tone="warning" icon="lucide:brain">Thinks</UiBadge>
              <UiBadge v-if="m.supportsTools" icon="lucide:wrench">Tools</UiBadge>
            </span>
          </span>
          <Icon v-if="model === m.id" name="lucide:check" class="size-4 shrink-0 text-accent" />
        </button>
      </section>
    </div>
    <template #footer>
      <UiButton variant="solid" @click="open = false">Done</UiButton>
    </template>
  </UiSheet>
</template>
