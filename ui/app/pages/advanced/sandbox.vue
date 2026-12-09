<script setup lang="ts">
import { useAdvancedSandbox, formatBytes } from '~/api/advanced'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const {
  images, containers, disk, backends, defaultBackend, loading, error, message, info,
  refresh, build, removeImage, prune, stopContainer, removeContainer, cleanContainers,
  restartDaemon, saveDefaultImage, setDefaultBackend,
} = useAdvancedSandbox()

const tab = ref('images')
const buildOpen = ref(false)
const buildName = ref('')
const buildBase = ref('ubuntu:25.10')
const buildPackages = ref('')
const building = ref(false)
const pruning = ref(false)
const cleaning = ref(false)
const restarting = ref(false)
const defaultImage = ref('')
const savingDefault = ref(false)

const sandboxReady = computed(() => (info.value.backend ?? 'none') !== 'none')
watch(() => info.value.default_image, (v) => { if (!defaultImage.value) defaultImage.value = v ?? '' }, { immediate: true })

const shortHash = (s: string) => {
  const i = s.lastIndexOf(':')
  if (i !== -1) {
    const suffix = s.slice(i + 1)
    return suffix.length > 12 ? `${s.slice(0, i + 1)}${suffix.slice(0, 6)}…${suffix.slice(-6)}` : s
  }
  return s.length > 24 ? `${s.slice(0, 6)}…${s.slice(-6)}` : s
}
const shortName = (name: string) => {
  const m = name.match(/^(.*-)([0-9a-f]{16,})$/i)
  return m ? `${m[1] ?? ''}…${(m[2] ?? '').slice(-6)}` : shortHash(name)
}
const kindTone = (kind: string) => kind === 'sandbox' || kind === 'browser' ? 'accent' : 'neutral'

async function doBuild() {
  const name = buildName.value.trim()
  const pkgs = buildPackages.value.trim().split(/[\s,]+/).filter(Boolean)
  if (!name) { toast.error('Name is required'); return }
  if (!pkgs.length) { toast.error('Add at least one package'); return }
  building.value = true
  try {
    const tag = await build(name, buildBase.value.trim() || 'ubuntu:25.10', pkgs)
    toast.success('Image built', tag)
    buildOpen.value = false
    buildName.value = ''
    buildPackages.value = ''
  } catch (e) {
    toast.error("Couldn't build image", errMsg(e))
  } finally {
    building.value = false
  }
}
async function doDeleteImage(tag: string) {
  if (!(await confirm({ title: 'Delete this image?', text: tag, confirmLabel: 'Delete', danger: true }))) return
  try { await removeImage(tag); toast.success('Image deleted') } catch (e) { toast.error("Couldn't delete image", errMsg(e)) }
}
async function doPrune() {
  if (!(await confirm({ title: 'Prune all cached images?', text: 'Unused sandbox and browser images will be removed.', confirmLabel: 'Prune', danger: true }))) return
  pruning.value = true
  try { await prune(); toast.success('Images pruned') } catch (e) { toast.error("Couldn't prune images", errMsg(e)) } finally { pruning.value = false }
}
async function doStop(name: string) {
  try { await stopContainer(name) } catch (e) { toast.error("Couldn't stop container", errMsg(e)) }
}
async function doRemoveContainer(name: string) {
  if (!(await confirm({ title: 'Delete this container?', text: shortName(name), confirmLabel: 'Delete', danger: true }))) return
  try { await removeContainer(name) } catch (e) { toast.error("Couldn't delete container", errMsg(e)) }
}
async function doClean() {
  if (!(await confirm({ title: 'Clean all containers?', text: 'Running sandboxes will be stopped and removed.', confirmLabel: 'Clean', danger: true }))) return
  cleaning.value = true
  try { await cleanContainers(); toast.success('Containers cleaned') } catch (e) { toast.error("Couldn't clean containers", errMsg(e)) } finally { cleaning.value = false }
}
async function doRestart() {
  restarting.value = true
  try { await restartDaemon(); toast.success('Container daemon restarted') } catch (e) { toast.error("Couldn't restart daemon", errMsg(e)) } finally { restarting.value = false }
}
async function doSaveDefault() {
  savingDefault.value = true
  try {
    defaultImage.value = await saveDefaultImage(defaultImage.value)
    toast.success('Default image saved')
  } catch (e) {
    toast.error("Couldn't save default image", errMsg(e))
  } finally {
    savingDefault.value = false
  }
}
async function pickBackend(id: string) {
  try { await setDefaultBackend(id); toast.success('Default backend saved') } catch (e) { toast.error("Couldn't save backend", errMsg(e)) }
}
</script>

<template>
  <UiPage title="Sandboxes" subtitle="Container images, running boxes and disk use." icon="lucide:box" back="/advanced" wide>
    <template #actions>
      <UiButton icon="lucide:hammer" @click="buildOpen = true">Build image</UiButton>
      <UiIconButton icon="lucide:refresh-cw" label="Refresh" variant="soft" @click="refresh()" />
    </template>
    <template #tabs>
      <UiTabs v-model="tab" :tabs="[
        { value: 'images', label: 'Images', icon: 'lucide:layers', count: images.length },
        { value: 'containers', label: 'Containers', icon: 'lucide:box', count: containers.length },
        { value: 'settings', label: 'Settings', icon: 'lucide:sliders-horizontal' },
      ]" />
    </template>

    <div v-if="!sandboxReady" class="flex items-start gap-2 rounded-2xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning">
      <Icon name="lucide:triangle-alert" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p>No container runtime detected. Install Docker (or Apple Container), configure a remote backend, or run on a VM with Docker.</p>
    </div>
    <div v-if="message" class="flex items-center gap-2 text-xs text-accent">
      <UiSpinner :size="14" /> {{ message }}
    </div>

    <UiEmpty v-if="error" icon="lucide:cloud-off" title="Couldn't load sandboxes" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>

    <template v-else-if="tab === 'images'">
      <div v-if="loading && !images.length" class="flex flex-col gap-2">
        <UiSkeleton v-for="i in 4" :key="i" class="h-16" />
      </div>
      <UiEmpty v-else-if="!images.length" icon="lucide:layers" title="No cached images" text="Build one below, or let a sandbox pull its base image on first use.">
        <template #action><UiButton variant="solid" icon="lucide:hammer" @click="buildOpen = true">Build image</UiButton></template>
      </UiEmpty>
      <UiCard v-else :padded="false" class="animate-fade-up divide-y divide-line">
        <div v-for="img in images" :key="img.tag" class="flex items-center gap-3 px-4 py-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="truncate font-mono text-[13px] text-fg" :title="img.tag">{{ shortHash(img.tag) }}</span>
              <UiBadge :tone="kindTone(img.kind)">{{ img.kind }}</UiBadge>
            </div>
            <div class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted"><span>{{ img.size }}</span><span>{{ img.created }}</span></div>
          </div>
          <UiIconButton icon="lucide:trash-2" label="Delete image" variant="danger" size="sm" :disabled="!sandboxReady" @click="doDeleteImage(img.tag)" />
        </div>
      </UiCard>
      <div class="flex justify-end">
        <UiButton size="sm" variant="ghost" icon="lucide:eraser" :loading="pruning" :disabled="!sandboxReady" @click="doPrune">Prune all</UiButton>
      </div>
    </template>

    <template v-else-if="tab === 'containers'">
      <div v-if="disk" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <UiStat label="Containers" :value="`${disk.containers_active} / ${disk.containers_total}`" :hint="`${formatBytes(disk.containers_size_bytes)} · ${formatBytes(disk.containers_reclaimable_bytes)} reclaimable`" icon="lucide:box" />
        <UiStat label="Images" :value="`${disk.images_active} / ${disk.images_total}`" :hint="formatBytes(disk.images_size_bytes)" icon="lucide:layers" />
      </div>
      <div class="flex flex-wrap gap-2">
        <UiButton size="sm" icon="lucide:refresh-cw" :loading="loading" @click="refresh()">Refresh</UiButton>
        <UiButton size="sm" icon="lucide:rotate-ccw" :loading="restarting" :disabled="!sandboxReady" @click="doRestart">Restart daemon</UiButton>
        <UiButton size="sm" variant="danger" icon="lucide:trash-2" :loading="cleaning" :disabled="!sandboxReady || !containers.length" @click="doClean">Clean all</UiButton>
      </div>
      <div v-if="loading && !containers.length" class="flex flex-col gap-2">
        <UiSkeleton v-for="i in 3" :key="i" class="h-16" />
      </div>
      <UiEmpty v-else-if="!containers.length" icon="lucide:box" title="No containers" text="Sandboxes start when a session runs commands in one." compact />
      <UiCard v-else :padded="false" class="animate-fade-up divide-y divide-line">
        <div v-for="c in containers" :key="c.name" class="flex flex-wrap items-center gap-3 px-4 py-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="truncate font-mono text-[13px] text-fg" :title="c.name">{{ shortName(c.name) }}</span>
              <UiBadge :tone="c.state === 'running' ? 'accent' : 'neutral'" dot>{{ c.state }}</UiBadge>
            </div>
            <div class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
              <span :title="c.backend">{{ c.backend === 'docker' ? '🐳' : c.backend === 'apple-container' ? '🍎' : c.backend }}</span>
              <span class="font-mono" :title="c.image">{{ shortHash(c.image) }}</span>
              <span v-if="c.cpus || c.memory_mb">{{ [c.cpus && `${c.cpus} CPU`, c.memory_mb && `${c.memory_mb} MB`].filter(Boolean).join(' · ') }}</span>
            </div>
          </div>
          <div class="flex gap-1.5">
            <UiButton v-if="c.state === 'running'" size="sm" variant="ghost" icon="lucide:square" :disabled="!sandboxReady" @click="doStop(c.name)">Stop</UiButton>
            <UiButton size="sm" variant="danger" icon="lucide:trash-2" :disabled="!sandboxReady" @click="doRemoveContainer(c.name)">Delete</UiButton>
          </div>
        </div>
      </UiCard>
    </template>

    <template v-else>
      <UiSection title="Default image" description="Base image for new sandbox sessions. Leave empty for ubuntu:25.10.">
        <div class="flex gap-2">
          <UiInput v-model="defaultImage" icon="lucide:layers" placeholder="ubuntu:25.10" class="flex-1 font-mono" />
          <UiButton :loading="savingDefault" :disabled="!sandboxReady" @click="doSaveDefault">Save</UiButton>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button v-for="img in images.slice(0, 8)" :key="img.tag" type="button" class="press rounded-pill border border-line px-2.5 py-1 font-mono text-[11px] text-muted hover:text-fg" @click="defaultImage = img.tag">{{ shortHash(img.tag) }}</button>
        </div>
      </UiSection>
      <UiSection title="Backends" description="Pick the default sandbox backend, or choose one per session in chat.">
        <div class="flex flex-wrap gap-2">
          <button v-for="b in backends" :key="b.id" type="button" :disabled="!b.available" :title="b.available ? `Use ${b.label}` : b.installHint || `${b.label} is not installed`"
            :class="['press rounded-xl border px-3 py-2 text-xs', (b.id === defaultBackend || (defaultBackend === 'auto' && b.id === info.backend)) ? 'border-accent text-accent' : 'border-line text-muted hover:text-fg', !b.available && 'opacity-50']"
            @click="b.available && pickBackend(b.id)">
            {{ b.label }}
            <span v-if="b.kind === 'remote'" class="opacity-60">☁</span>
            <span v-if="!b.available" class="opacity-70"> (install)</span>
          </button>
          <span v-if="!backends.length" class="text-xs text-faint">Loading backends…</span>
        </div>
        <p v-if="info.backend" class="text-xs text-faint">Active backend: <span class="text-fg">{{ info.backend }}</span></p>
      </UiSection>
    </template>

    <UiSheet v-model:open="buildOpen" title="Build an image" description="Adds packages to a base image and caches it for sandboxes.">
      <form id="build-form" class="flex flex-col gap-4" @submit.prevent="doBuild">
        <UiField label="Image name" required><UiInput v-model="buildName" placeholder="e.g. my-tools" autofocus /></UiField>
        <UiField label="Base image" hint="A Docker tag, e.g. ubuntu:25.10"><UiInput v-model="buildBase" placeholder="ubuntu:25.10" /></UiField>
        <UiField label="Packages" hint="Space or comma separated; apt packages are assumed.">
          <UiTextarea v-model="buildPackages" :rows="3" mono placeholder="ffmpeg python3-pip curl" />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="buildOpen = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="build-form" :loading="building">Build</UiButton>
      </template>
    </UiSheet>
  </UiPage>
</template>
