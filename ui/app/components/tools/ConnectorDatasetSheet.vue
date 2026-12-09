<script setup lang="ts">
import { useTools, type ConnectorDataset, type ConnectorCompileResult } from '~/api/tools'
import { errMsg } from '~/api/shared'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ dataset?: ConnectorDataset | null }>()
const toast = useToast()
const { accounts, compileDataset, addDataset, updateDataset } = useTools()

const saving = ref(false)
const compiling = ref(false)
const error = ref('')
const accountId = ref('')
const instruction = ref('')
const name = ref('')
const schedule = ref('')
const jsonl = ref(false)
const markdown = ref(false)
const enabled = ref(true)
const configJson = ref('')
const preview = ref<(ConnectorCompileResult & { summary?: string; warnings?: string[] }) | null>(null)

const isEdit = computed(() => !!props.dataset)
const accountOptions = computed(() => accounts.value.map((a) => ({ value: a.id, label: a.name, hint: a.kind })))

watch(open, (v) => { if (v) init() })
watch(accountId, () => { if (!isEdit.value) preview.value = null })

function init() {
  error.value = ''
  preview.value = null
  const d = props.dataset
  if (d) {
    accountId.value = d.accountId
    instruction.value = d.instruction ?? ''
    name.value = d.name
    schedule.value = d.scheduleMinutes == null ? '' : String(d.scheduleMinutes)
    jsonl.value = d.projections.jsonl
    markdown.value = d.projections.markdown
    enabled.value = d.enabled
    configJson.value = JSON.stringify(d.config, null, 2)
  } else {
    accountId.value = accounts.value[0]?.id ?? ''
    instruction.value = ''
    name.value = ''
    schedule.value = ''
    jsonl.value = false
    markdown.value = false
    enabled.value = true
    configJson.value = ''
  }
}

function scheduleValue(): number | null | undefined {
  const t = schedule.value.trim()
  if (!t) return null
  const n = Number.parseInt(t, 10)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

async function runCompile() {
  error.value = ''
  if (!accountId.value) { error.value = 'Choose an account first.'; return }
  if (!instruction.value.trim()) { error.value = 'Describe what to sync.'; return }
  compiling.value = true
  try {
    preview.value = await compileDataset({ accountId: accountId.value, instruction: instruction.value.trim() })
    if (preview.value?.draft && !name.value) name.value = preview.value.draft.name
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    compiling.value = false
  }
}

async function save() {
  error.value = ''
  const sched = scheduleValue()
  if (sched === undefined) { error.value = 'Schedule must be a positive number of minutes.'; return }
  saving.value = true
  try {
    if (isEdit.value && props.dataset) {
      let config: Record<string, unknown>
      try { config = JSON.parse(configJson.value) } catch { error.value = 'Config JSON is invalid.'; saving.value = false; return }
      await updateDataset({
        ...props.dataset,
        name: name.value.trim() || props.dataset.name,
        instruction: instruction.value.trim(),
        config,
        scheduleMinutes: sched,
        projections: { jsonl: jsonl.value, markdown: markdown.value },
        enabled: enabled.value,
      })
      toast.success('Dataset updated')
      open.value = false
      return
    }
    if (!preview.value?.draft) { error.value = 'Preview the dataset before saving.'; return }
    await addDataset(accountId.value, instruction.value.trim(), {
      ...preview.value.draft,
      name: name.value.trim() || preview.value.draft.name,
      scheduleMinutes: sched,
      projections: { jsonl: jsonl.value, markdown: markdown.value },
      enabled: enabled.value,
    })
    toast.success('Dataset created')
    open.value = false
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    saving.value = false
  }
}

function toggleFromDraft() {
  const d = preview.value?.draft
  if (!d) return
  jsonl.value = d.projections.jsonl
  markdown.value = d.projections.markdown
  if (d.scheduleMinutes) schedule.value = String(d.scheduleMinutes)
}
</script>

<template>
  <UiSheet v-model:open="open" :title="isEdit ? `Dataset · ${props.dataset?.name}` : 'New dataset'" description="Datasets are bounded local snapshots your assistant can search offline.">
    <form id="connector-dataset-form" class="flex flex-col gap-4" @submit.prevent="save">
      <UiField v-if="!isEdit" label="Account" required>
        <UiSelect v-model="accountId" :options="accountOptions" placeholder="Choose a connection…" />
      </UiField>
      <UiField v-else label="Account">
        <UiInput :model-value="accounts.find((a) => a.id === accountId)?.name || accountId" disabled />
      </UiField>

      <template v-if="!isEdit">
        <UiField label="What should it sync?" required hint="Plain words: which calendar or mailbox, date range, senders, and so on.">
          <UiTextarea v-model="instruction" :rows="3" autoresize placeholder="My work calendar from this year, excluding declined events." />
        </UiField>
        <UiButton icon="lucide:wand-sparkles" :loading="compiling" @click="runCompile">Preview dataset</UiButton>

        <div v-if="preview" class="flex flex-col gap-3 rounded-2xl border border-line bg-surface-2/50 p-4">
          <div class="flex items-start justify-between gap-2">
            <p class="text-[13px] text-muted">{{ preview.summary }}</p>
            <UiButton size="sm" variant="ghost" icon="lucide:sliders-horizontal" @click="toggleFromDraft">Use defaults</UiButton>
          </div>
          <p v-for="(w, i) in preview.warnings || []" :key="i" class="text-[13px] text-warning">⚠ {{ w }}</p>
          <UiCode :code="JSON.stringify(preview.draft, null, 2)" lang="json" wrap max-height="12rem" />
        </div>
      </template>

      <template v-else>
        <UiField label="What should it sync?">
          <UiTextarea v-model="instruction" :rows="2" autoresize />
        </UiField>
        <UiField label="Config (JSON)" hint="Advanced — normally produced by the preview step.">
          <UiTextarea v-model="configJson" mono :rows="8" />
        </UiField>
      </template>

      <UiField label="Name">
        <UiInput v-model="name" placeholder="Work calendar" />
      </UiField>
      <UiField label="Refresh every (minutes)" hint="Leave empty for manual syncs only.">
        <UiInput v-model="schedule" type="number" min="1" placeholder="Empty = manual" />
      </UiField>
      <UiField label="Export copies">
        <div class="flex flex-col gap-2">
          <UiCheckbox v-model="jsonl" label="JSONL file" />
          <UiCheckbox v-model="markdown" label="Markdown file" />
        </div>
      </UiField>
      <UiSwitch v-model="enabled" label="Enabled" description="Scheduled refreshes run only while enabled." />
      <p v-if="error" class="text-[13px] text-danger">{{ error }}</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" @click="open = false">Cancel</UiButton>
      <UiButton variant="solid" type="submit" form="connector-dataset-form" :loading="saving" :disabled="!isEdit && !preview">{{ isEdit ? 'Save' : 'Create dataset' }}</UiButton>
    </template>
  </UiSheet>
</template>
