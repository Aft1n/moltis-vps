<script setup lang="ts">
import { errMsg } from '~/api/shared'
import { useMemory, type FileEntry, type FilePreview } from '~/api/memory'

const toast = useToast()
const { confirm } = useConfirm()
const { filePath, files, filesLoading, filesError, loadFiles, readFile, writeFile, uploadFile, deleteEntry, makeFolder } = useMemory()

const uploadInput = useTemplateRef<HTMLInputElement>('uploadInput')

const preview = shallowRef<(FilePreview & { name: string; path: string }) | null>(null)
const previewOpen = computed({ get: () => !!preview.value, set: (v) => { if (!v) closePreview() } })
const editing = ref<{ path: string; name: string; text: string } | null>(null)
const editOpen = computed({ get: () => !!editing.value, set: (v) => { if (!v) editing.value = null } })
const folder = ref<{ name: string } | null>(null)
const folderOpen = computed({ get: () => !!folder.value, set: (v) => { if (!v) folder.value = null } })
const saving = ref(false)
const busy = ref<string | null>(null)

onMounted(() => { if (!files.value.length) loadFiles('') })

function join(parent: string, child: string) {
  return [parent, child].filter(Boolean).join('/')
}
const crumbs = computed(() => {
  const parts = filePath.value.split('/').filter(Boolean)
  return parts.map((label, i) => ({ label, path: parts.slice(0, i + 1).join('/') }))
})

async function openEntry(entry: FileEntry) {
  if (entry.kind === 'directory') { await loadFiles(entry.path); return }
  busy.value = entry.path
  try {
    const data = await readFile(entry.path)
    preview.value = { ...data, name: entry.name, path: entry.path }
  } catch (e) {
    toast.error("Couldn't open this file", errMsg(e))
  } finally { busy.value = null }
}

function closePreview() {
  if (preview.value?.url) URL.revokeObjectURL(preview.value.url)
  preview.value = null
}

function editPreview() {
  if (!preview.value?.text) return
  editing.value = { path: preview.value.path, name: preview.value.name, text: preview.value.text }
  closePreview()
}

async function saveFile() {
  if (!editing.value) return
  saving.value = true
  try {
    await writeFile(editing.value.path, editing.value.text)
    toast.success('Saved', editing.value.name)
    editing.value = null
    closePreview()
    await loadFiles(filePath.value)
  } catch (e) {
    toast.error("Couldn't save this file", errMsg(e))
  } finally { saving.value = false }
}

async function pickUpload(event: Event) {
  const input = event.target as HTMLInputElement
  const picked = Array.from(input.files ?? [])
  input.value = ''
  if (!picked.length) return
  busy.value = 'upload'
  let uploaded = 0
  for (const file of picked) {
    const exists = files.value.some((entry) => entry.name === file.name && entry.kind === 'file')
    if (exists && !await confirm({ title: `Replace ${file.name}?`, text: 'A file with this name already exists.', confirmLabel: 'Overwrite' })) continue
    try { await uploadFile(file, join(filePath.value, file.name)); uploaded++ }
    catch (e) { toast.error(`Couldn't upload ${file.name}`, errMsg(e)) }
  }
  busy.value = null
  if (uploaded) {
    toast.success(`Uploaded ${uploaded} file${uploaded === 1 ? '' : 's'}`)
    await loadFiles(filePath.value)
  }
}

async function createFolder() {
  if (!folder.value?.name.trim()) return
  saving.value = true
  try {
    await makeFolder(join(filePath.value, folder.value.name.trim()))
    toast.success('Folder created', folder.value.name.trim())
    folder.value = null
    await loadFiles(filePath.value)
  } catch (e) {
    toast.error("Couldn't create folder", errMsg(e))
  } finally { saving.value = false }
}

async function removeEntry(entry: FileEntry) {
  if (!await confirm({ title: `Delete ${entry.name}?`, text: entry.kind === 'directory' ? 'Everything inside is removed too.' : 'This file is gone for good.', confirmLabel: 'Delete', danger: true })) return
  busy.value = entry.path
  try {
    await deleteEntry(entry.path, entry.kind === 'directory')
    toast.success('Deleted', entry.name)
    await loadFiles(filePath.value)
  } catch (e) {
    toast.error("Couldn't delete this", errMsg(e))
  } finally { busy.value = null }
}

function size(bytes: number | null) {
  if (bytes == null) return '—'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let n = bytes / 1024
  let i = 0
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`
}
function modified(value: string | null) {
  if (!value) return ''
  const d = new Date(value)
  return Number.isNaN(d.valueOf()) ? '' : d.toLocaleDateString()
}
const fileName = (entry: FileEntry) => entry.name
const isImage = computed(() => preview.value?.mime.startsWith('image/'))
const isPdf = computed(() => preview.value?.mime === 'application/pdf')
function openUrl(url: string) {
  window.open(url, '_blank', 'noopener')
}
</script>

<template>
  <UiSection title="Files your assistant can use" description="A shared workspace tree. Everything here is readable by your assistant.">
    <template #actions>
      <UiButton size="sm" icon="lucide:upload" :loading="busy === 'upload'" @click="uploadInput?.click()">Upload</UiButton>
      <UiIconButton icon="lucide:folder-plus" label="New folder" size="sm" @click="folder = { name: '' }" />
      <UiIconButton icon="lucide:refresh-cw" label="Refresh files" size="sm" :loading="filesLoading" @click="loadFiles(filePath)" />
      <input ref="uploadInput" type="file" multiple class="hidden" @change="pickUpload">
    </template>

    <nav class="mb-2 flex flex-wrap items-center gap-1 text-[13px]" aria-label="Breadcrumb">
      <button type="button" class="inline-flex items-center gap-1 text-accent hover:underline" @click="loadFiles('')">
        <Icon name="lucide:folder" class="size-3.5" aria-hidden="true" />Files
      </button>
      <template v-for="c in crumbs" :key="c.path">
        <span class="text-faint" aria-hidden="true">/</span>
        <button type="button" class="text-accent hover:underline" @click="loadFiles(c.path)">{{ c.label }}</button>
      </template>
    </nav>

    <div v-if="filesLoading" class="flex flex-col gap-2">
      <UiSkeleton v-for="i in 3" :key="i" class="h-14" />
    </div>
    <UiEmpty v-else-if="filesError" compact icon="lucide:cloud-off" title="Couldn't load files" :text="filesError">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="loadFiles(filePath)">Try again</UiButton></template>
    </UiEmpty>
    <UiEmpty v-else-if="!files.length" compact icon="lucide:folder-open" title="This folder is empty" text="Upload files or create a folder for your assistant to use." />
    <UiCard v-else :padded="false" class="divide-y divide-line">
      <UiListItem
        v-for="entry in files"
        :key="entry.path"
        :title="fileName(entry)"
        :subtitle="entry.kind === 'directory' ? 'Folder' : `${size(entry.sizeBytes)}${modified(entry.modifiedAt) ? ` · ${modified(entry.modifiedAt)}` : ''}`"
        :icon="entry.kind === 'directory' ? 'lucide:folder' : 'lucide:file-text'"
        class="cursor-pointer"
        @click="openEntry(entry)"
      >
        <template #trailing>
          <UiIconButton icon="lucide:trash-2" label="Delete" variant="danger" size="sm" :loading="busy === entry.path" @click.stop="removeEntry(entry)" />
        </template>
      </UiListItem>
    </UiCard>

    <UiSheet v-model:open="previewOpen" :title="preview?.name || 'File'" :description="preview ? `${size(preview.size)} · ${preview.mime}` : undefined" :width="'34rem'">
      <div v-if="preview" class="flex flex-col gap-4">
        <UiCode v-if="preview.text !== null" :code="preview.text" :lang="preview.name.split('.').pop() || 'text'" wrap max-height="28rem" />
        <img v-else-if="isImage" :src="preview.url" :alt="preview.name" class="max-h-[60vh] w-full rounded-xl object-contain">
        <iframe v-else-if="isPdf" :src="preview.url" :title="preview.name" class="h-[60vh] w-full rounded-xl border border-line" />
        <UiEmpty v-else compact icon="lucide:file" title="No preview" text="This file type can't be shown here.">
          <template #action><UiButton icon="lucide:download" @click="preview && openUrl(preview.url)">Open file</UiButton></template>
        </UiEmpty>
      </div>
      <template #footer>
        <UiButton v-if="preview?.text !== null" icon="lucide:pencil" @click="editPreview">Edit</UiButton>
        <UiButton variant="ghost" @click="closePreview">Close</UiButton>
      </template>
    </UiSheet>

    <UiSheet v-model:open="editOpen" :title="`Edit ${editing?.name || 'file'}`" description="Saved straight to the shared files tree." :width="'38rem'">
      <form v-if="editing" id="memory-file-form" class="flex flex-col gap-3" @submit.prevent="saveFile">
        <UiField label="Content" hint="Markdown or plain text">
          <UiTextarea v-model="editing.text" mono :rows="18" :max-height="520" />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="editing = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="memory-file-form" :loading="saving">Save</UiButton>
      </template>
    </UiSheet>

    <UiSheet v-model:open="folderOpen" title="New folder" description="Create a place for related files.">
      <form v-if="folder" id="memory-folder-form" class="flex flex-col gap-4" @submit.prevent="createFolder">
        <UiField label="Folder name" required>
          <UiInput v-model="folder.name" placeholder="notes" />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="folder = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="memory-folder-form" :loading="saving" :disabled="!folder?.name.trim()">Create</UiButton>
      </template>
    </UiSheet>
  </UiSection>
</template>
