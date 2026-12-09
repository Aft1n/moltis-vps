<script setup lang="ts">
import { useSettings } from '~/api/settings'
import { ApiError } from '~/core/api'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const {
  fileEntries, filesPath, filesLoading, filesError, listFiles, uploadFile, downloadFile,
  createFolder, moveFile, deleteFile,
} = useSettings()

onMounted(() => { if (!filesPath.value || !fileEntries.value.length) listFiles('') })

const crumbs = computed(() => filesPath.value.split('/').filter(Boolean).map((part, i, all) => ({
  label: part, path: all.slice(0, i + 1).join('/'),
})))

const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const uploading = ref(false)

function onFileInput(event: Event) {
  const target = event.target
  if (target instanceof HTMLInputElement) uploadFiles(target.files)
}

async function uploadFiles(files: FileList | null) {
  if (!files?.length) return
  uploading.value = true
  let done = 0
  for (const file of files) {
    const path = filesPath.value ? `${filesPath.value}/${file.name}` : file.name
    try {
      await uploadFile(path, file)
      done++
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && await confirm({ title: `Overwrite ${file.name}?`, text: 'A file with that name already exists.', confirmLabel: 'Overwrite', danger: true })) {
        try { await uploadFile(path, file, true); done++ } catch (err) { toast.error(`Couldn't upload ${file.name}`, errMsg(err)) }
      } else toast.error(`Couldn't upload ${file.name}`, errMsg(e))
    }
  }
  uploading.value = false
  if (fileInput.value) fileInput.value.value = ''
  if (done) { toast.success(`${done} file${done === 1 ? '' : 's'} uploaded`); listFiles() }
}

function open(entry: { kind: string; path: string }) {
  if (entry.kind === 'directory') listFiles(entry.path)
}
async function download(entry: { path: string; name: string }) {
  try { await downloadFile(entry.path, entry.name) } catch (e) { toast.error("Couldn't download", errMsg(e)) }
}

// New folder
const folderOpen = ref(false)
const folderName = ref('')
const folderBusy = ref(false)
async function newFolder() {
  const name = folderName.value.trim()
  if (!name) return
  folderBusy.value = true
  try {
    await createFolder(filesPath.value ? `${filesPath.value}/${name}` : name)
    folderName.value = ''
    folderOpen.value = false
    toast.success('Folder created')
  } catch (e) { toast.error("Couldn't create folder", errMsg(e)) } finally { folderBusy.value = false }
}

// Move / rename
const moving = ref<{ path: string; name: string; kind: string } | null>(null)
const destination = ref('')
const moveBusy = ref(false)
function startMove(entry: { path: string; name: string; kind: string }) {
  moving.value = entry
  destination.value = entry.path
}
async function confirmMove() {
  if (!moving.value || !destination.value.trim()) return
  const dest = destination.value.trim()
  const entryPath = moving.value.path
  if (dest === entryPath) { moving.value = null; return }
  moveBusy.value = true
  try {
    await moveFile(entryPath, dest, false)
    moving.value = null
    toast.success('Moved')
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && await confirm({ title: 'Overwrite destination?', text: 'Something already exists there.', confirmLabel: 'Overwrite', danger: true })) {
      try { await moveFile(entryPath, dest, true); moving.value = null; toast.success('Moved') } catch (err) { toast.error("Couldn't move", errMsg(err)) }
    } else toast.error("Couldn't move", errMsg(e))
  } finally { moveBusy.value = false }
}

async function remove(entry: { path: string; name: string; kind: string }) {
  if (!await confirm({ title: `Delete “${entry.name}”?`, text: entry.kind === 'directory' ? 'This permanently deletes the folder and everything inside it.' : 'This cannot be undone.', confirmLabel: 'Delete', danger: true })) return
  try { await deleteFile(entry.path, entry.kind === 'directory'); toast.success('Deleted') } catch (e) { toast.error("Couldn't delete", errMsg(e)) }
}

function formatSize(size: number | null) {
  if (size === null) return ''
  if (size < 1024) return `${size} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = size / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <UiSection title="Managed files" description="Files the agent can read and write, at /home/sandbox/files in supported sandboxes.">
      <template #actions>
        <input ref="fileInput" type="file" multiple class="hidden" @change="onFileInput" />
        <UiButton size="sm" icon="lucide:folder-plus" @click="folderOpen = true">Folder</UiButton>
        <UiButton size="sm" icon="lucide:upload" :loading="uploading" @click="fileInput?.click()">Upload</UiButton>
      </template>

      <UiCard :padded="false">
        <div class="flex flex-wrap items-center gap-1 border-b border-line px-3 py-2 text-[13px]">
          <button type="button" class="rounded-lg px-2 py-1 text-muted hover:bg-surface-2 hover:text-fg" @click="listFiles('')">Root</button>
          <template v-for="c in crumbs" :key="c.path">
            <Icon name="lucide:chevron-right" class="size-3.5 text-faint" aria-hidden="true" />
            <button type="button" class="rounded-lg px-2 py-1 text-muted hover:bg-surface-2 hover:text-fg" @click="listFiles(c.path)">{{ c.label }}</button>
          </template>
        </div>

        <div v-if="filesLoading" class="flex flex-col gap-3 p-3"><UiSkeleton class="h-14" /><UiSkeleton class="h-14" /><UiSkeleton class="h-14" /></div>
        <UiEmpty v-else-if="filesError" icon="lucide:cloud-off" title="Couldn't load files" :text="filesError">
          <template #action><UiButton icon="lucide:rotate-ccw" @click="listFiles()">Try again</UiButton></template>
        </UiEmpty>
        <UiEmpty v-else-if="!fileEntries.length" icon="lucide:folder-open" title="This folder is empty" text="Upload files or create a folder to get started.">
          <template #action><UiButton icon="lucide:upload" @click="fileInput?.click()">Upload files</UiButton></template>
        </UiEmpty>
        <div v-else class="divide-y divide-line">
          <UiListItem
            v-for="entry in fileEntries"
            :key="entry.path"
            :title="entry.name"
            :subtitle="[entry.kind === 'directory' ? 'Folder' : formatSize(entry.sizeBytes), entry.modifiedAt ? new Date(entry.modifiedAt).toLocaleString() : ''].filter(Boolean).join(' · ')"
            :icon="entry.kind === 'directory' ? 'lucide:folder' : 'lucide:file'"
            :interactive="entry.kind === 'directory'"
            @click="open(entry)"
          >
            <template #trailing>
              <UiButton v-if="entry.kind !== 'directory'" size="sm" icon="lucide:download" @click="download(entry)">Download</UiButton>
              <UiMenu :items="[
                { label: 'Move or rename', icon: 'lucide:move', onSelect: () => startMove(entry) },
                entry.kind !== 'directory' ? { label: 'Download', icon: 'lucide:download', onSelect: () => download(entry) } : 'divider',
                { label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => remove(entry) },
              ]" />
            </template>
          </UiListItem>
        </div>
      </UiCard>
    </UiSection>

    <UiSheet v-model:open="folderOpen" title="New folder" description="Created inside the current folder.">
      <form id="folder-form" class="flex flex-col gap-4" @submit.prevent="newFolder">
        <UiField label="Folder name" required><UiInput v-model="folderName" placeholder="documents" autofocus /></UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="folderOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="folder-form" :loading="folderBusy">Create folder</UiButton>
      </template>
    </UiSheet>

    <UiSheet :open="!!moving" title="Move or rename" @update:open="(v: boolean) => { if (!v) moving = null }">
      <form id="move-form" class="flex flex-col gap-4" @submit.prevent="confirmMove">
        <UiField label="Destination path" :hint="`Full path from the managed-files root. Current: ${moving?.path || ''}`">
          <UiInput v-model="destination" mono autofocus />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="moving = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="move-form" :loading="moveBusy">Move</UiButton>
      </template>
    </UiSheet>
  </div>
</template>
