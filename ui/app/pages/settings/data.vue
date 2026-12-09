<script setup lang="ts">
import { useSettings, type ImportPreview } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { exportUrl, previewImport, importArchive } = useSettings()

const includeKeys = ref(true)
const includeMedia = ref(false)
const includeFiles = ref(false)
const exporting = ref(false)

function downloadBackup() {
  exporting.value = true
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.title = 'Backup download'
  frame.addEventListener('load', () => setTimeout(() => { frame.remove(); exporting.value = false }, 2000))
  frame.src = exportUrl({ includeKeys: includeKeys.value, includeMedia: includeMedia.value, includeFiles: includeFiles.value })
  document.body.append(frame)
  toast.info('Preparing backup…', 'Your download starts in a moment.')
}

const conflict = ref<'skip' | 'overwrite'>('skip')
const selectedFile = ref<File | null>(null)
const preview = ref<ImportPreview | null>(null)
const previewing = ref(false)
const applying = ref(false)
const error = ref<string | null>(null)
const result = ref<ImportPreview | null>(null)
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')

function onFile(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  pick(target.files?.[0] ?? null)
}
function onDrop(event: DragEvent) {
  pick(event.dataTransfer?.files?.[0] ?? null)
}

async function pick(file: File | null) {
  selectedFile.value = file
  preview.value = null
  result.value = null
  error.value = null
  if (file) await runPreview()
}

async function runPreview() {
  if (!selectedFile.value) return
  previewing.value = true
  error.value = null
  try {
    const data = await previewImport(selectedFile.value, conflict.value)
    if (data.ok === false) throw new Error(data.error || 'Preview failed')
    preview.value = data
  } catch (e) { error.value = errMsg(e) } finally { previewing.value = false }
}

async function changeConflict(value: string | number | undefined) {
  conflict.value = value === 'overwrite' ? 'overwrite' : 'skip'
  if (selectedFile.value) await runPreview()
}

async function applyImport() {
  if (!selectedFile.value || !preview.value) return
  applying.value = true
  error.value = null
  try {
    const data = await importArchive(selectedFile.value, conflict.value)
    if (data.ok === false) throw new Error(data.error || 'Import failed')
    result.value = data
    preview.value = null
    toast.success('Backup restored')
  } catch (e) { error.value = errMsg(e) } finally { applying.value = false }
}

const inventory = computed<Record<string, unknown>>(() => {
  const inv = preview.value?.manifest?.inventory
  return inv && typeof inv === 'object' ? inv as Record<string, unknown> : {}
})
function count(value: unknown) {
  if (Array.isArray(value)) return value.length
  if (typeof value === 'number') return value
  return null
}
function managedFilesCount(value: unknown) {
  if (value && typeof value === 'object' && 'files' in value) return count(value.files)
  return null
}
const inventoryRows = computed(() => {
  const inv = inventory.value
  return [
    { label: 'Config files', value: count(inv.config_files) },
    { label: 'Workspace files', value: count(inv.workspace_files) },
    { label: 'Session files', value: count(inv.session_files) },
    { label: 'Media files', value: count(inv.media_files) },
    { label: 'Managed files', value: managedFilesCount(inv.managed_files) },
  ].filter((row) => row.value !== null)
})
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <UiSection title="Export" description="Download a backup of your config, databases, sessions and workspace as a .tar.gz archive.">
      <UiCard>
        <div class="flex flex-col gap-3">
          <UiCheckbox v-model="includeKeys" label="Include provider API keys" description="Secrets stay usable after restoring." />
          <UiCheckbox v-model="includeMedia" label="Include session media" description="Audio and images from chats." />
          <UiCheckbox v-model="includeFiles" label="Include managed files" description="Can significantly grow the archive." />
        </div>
        <div class="mt-4"><UiButton variant="solid" icon="lucide:download" :loading="exporting" @click="downloadBackup">Download backup (.tar.gz)</UiButton></div>
      </UiCard>
    </UiSection>

    <UiSection title="Restore" description="Import a previously exported Moltis archive. Archives are limited to 2 GB.">
      <UiCard>
        <div class="flex flex-col gap-4">
          <UiField label="On conflict">
            <UiSegmented :model-value="conflict" :options="[{ value: 'skip', label: 'Skip existing' }, { value: 'overwrite', label: 'Overwrite' }]" @update:model-value="changeConflict" />
          </UiField>

          <input ref="fileInput" type="file" accept=".gz,.tgz,.tar.gz,application/gzip" class="hidden" @change="onFile" />
          <button
            type="button"
            class="press flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-surface-2/40 p-6 text-center transition-colors hover:border-accent"
            @click="fileInput?.click()"
            @dragover.prevent
            @drop.prevent="onDrop"
          >
            <Icon name="lucide:package-open" class="size-8 text-faint" aria-hidden="true" />
            <span class="text-sm font-medium text-fg">{{ selectedFile ? selectedFile.name : 'Choose a backup or drop it here' }}</span>
            <span class="text-[13px] text-faint">{{ selectedFile ? `${(selectedFile.size / 1_048_576).toFixed(1)} MB · preview ${conflict === 'skip' ? 'skipping existing files' : 'overwriting existing files'}` : '.tar.gz' }}</span>
          </button>

          <p v-if="error" class="text-[13px] text-danger">{{ error }}</p>

          <div v-if="previewing" class="flex flex-col gap-3"><UiSkeleton class="h-24" /><UiSkeleton class="h-10 w-40" /></div>
          <div v-else-if="preview" class="flex flex-col gap-3">
            <div class="rounded-2xl border border-line bg-surface-2/60 p-4">
              <p class="text-sm font-medium text-fg">Backup preview</p>
              <p class="mt-1 text-[13px] text-muted">
                Moltis {{ preview.manifest?.moltis_version || 'unknown' }} · format {{ preview.manifest?.format_version || '?' }}
                <span v-if="preview.manifest?.created_at"> · {{ new Date(preview.manifest.created_at).toLocaleString() }}</span>
              </p>
              <div class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                <UiStat v-for="row in inventoryRows" :key="row.label" :label="row.label" :value="String(row.value)" />
              </div>
              <div class="mt-3 flex flex-wrap gap-3 text-[13px] text-muted">
                <span>{{ preview.imported?.length || 0 }} to import</span>
                <span>{{ preview.skipped?.length || 0 }} to skip</span>
              </div>
              <ul v-if="preview.warnings?.length" class="mt-3 flex flex-col gap-1 text-[13px] text-warning">
                <li v-for="(w, i) in preview.warnings" :key="i">• {{ w }}</li>
              </ul>
            </div>
            <div class="flex flex-wrap gap-2">
              <UiButton variant="solid" icon="lucide:upload" :loading="applying" @click="applyImport">Import archive</UiButton>
              <UiButton icon="lucide:refresh-cw" :loading="previewing" @click="runPreview">Refresh preview</UiButton>
            </div>
          </div>

          <div v-if="result" class="rounded-2xl border border-success/40 bg-success-soft/20 p-4">
            <p class="text-sm font-medium text-success">Restore complete</p>
            <p class="mt-1 text-[13px] text-muted">{{ result.imported?.length || 0 }} item(s) imported, {{ result.skipped?.length || 0 }} skipped.</p>
            <div class="mt-3"><UiButton size="sm" icon="lucide:rotate-ccw" @click="pick(null)">Restore another archive</UiButton></div>
          </div>
        </div>
      </UiCard>
    </UiSection>
  </div>
</template>
