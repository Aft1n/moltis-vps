<script setup lang="ts">
import { useAdvancedHooks, type Hook } from '~/api/advanced'
import { errMsg } from '~/api/shared'
import DOMPurify from 'dompurify'
import { renderMarkdown } from '~/utils/markdown'

const toast = useToast()
const { hooks, loading, error, refresh, save, toggle, reload } = useAdvancedHooks()
const expanded = reactive<Record<string, boolean>>({})
const editing = ref<Hook | null>(null)
const content = ref('')
const saving = ref(false)
const reloading = ref(false)
const tab = reactive<Record<string, 'preview' | 'source'>>({})

const sheetOpen = computed({ get: () => !!editing.value, set: (v) => { if (!v) editing.value = null } })
const preview = computed(() => renderMarkdown(content.value))
// body_html is rendered by the gateway (pulldown-cmark); still sanitize before v-html.
const previewHtml = (h: Hook) => DOMPurify.sanitize(h.body_html || renderMarkdown(h.body))

function openEdit(hook: Hook) {
  editing.value = hook
  content.value = hook.body
  saving.value = false
}
async function saveHook() {
  if (!editing.value) return
  saving.value = true
  try {
    await save(editing.value.name, content.value)
    toast.success(`Saved "${editing.value.name}"`)
    editing.value = null
  } catch (e) {
    toast.error("Couldn't save hook", errMsg(e))
  } finally {
    saving.value = false
  }
}
async function flip(hook: Hook) {
  try {
    await toggle(hook)
    toast.success(hook.enabled ? 'Hook disabled' : 'Hook enabled')
  } catch (e) {
    toast.error("Couldn't update hook", errMsg(e))
  }
}
async function reloadHooks() {
  reloading.value = true
  try {
    await reload()
    toast.success('Hooks reloaded')
  } catch (e) {
    toast.error("Couldn't reload hooks", errMsg(e))
  } finally {
    reloading.value = false
  }
}
async function copyPath(path: string) {
  try { await navigator.clipboard.writeText(path); toast.success('Path copied') } catch { /* clipboard unavailable */ }
}
const sourceLabel = (s: string) => s === 'project' ? 'Project' : s === 'user' ? 'User' : s === 'builtin' ? 'Built-in' : s
const missing = (h: Hook) => [
  h.missing_os && 'OS not supported',
  h.missing_bins?.length && `Missing: ${h.missing_bins.join(', ')}`,
  h.missing_env?.length && `Env: ${h.missing_env.join(', ')}`,
].filter((v): v is string => !!v)
const bodyTone = (h: Hook) => !h.eligible ? 'neutral' : h.enabled ? 'success' : 'warning'
</script>

<template>
  <UiPage title="Hooks" subtitle="Scripts that watch, rewrite or block what your assistant does." icon="lucide:webhook" back="/advanced">
    <template #actions>
      <UiButton icon="lucide:refresh-cw" :loading="reloading" @click="reloadHooks">Reload</UiButton>
    </template>

    <UiCard class="text-sm leading-relaxed text-muted">
      <p class="text-fg"><strong>Hooks</strong> run shell commands on lifecycle events — inbound messages, LLM calls, tool calls, sessions.</p>
      <div class="my-3 flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 font-mono text-xs text-fg">
        <span class="text-faint">Event</span><Icon name="lucide:arrow-right" class="size-3.5 text-accent" />
        <span>Hook script</span><Icon name="lucide:arrow-right" class="size-3.5 text-accent" />
        <span>Continue / Modify / Block</span>
      </div>
      <p class="text-xs text-faint">Each hook lives in <code class="font-mono">.moltis/hooks/&lt;name&gt;/HOOK.md</code> with TOML frontmatter. Edit the source below and save.</p>
    </UiCard>

    <div v-if="loading && !hooks.length" class="flex flex-col gap-3">
      <UiSkeleton v-for="i in 4" :key="i" class="h-20" />
    </div>
    <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load hooks" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>
    <UiEmpty
      v-else-if="!hooks.length"
      icon="lucide:webhook"
      title="No hooks yet"
      text="Drop a HOOK.md into .moltis/hooks/my-hook/ in this project or your home folder, then reload."
    />

    <div v-else class="flex flex-col gap-3">
      <UiCard v-for="h in hooks" :key="h.name" :padded="false" class="overflow-hidden animate-fade-up">
        <button type="button" class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2" @click="expanded[h.name] = !expanded[h.name]">
          <span v-if="h.emoji" class="text-lg" aria-hidden="true">{{ h.emoji }}</span>
          <span v-else class="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted ring-1 ring-line"><Icon name="lucide:webhook" class="size-4" /></span>
          <span class="min-w-0 flex-1">
            <span class="flex flex-wrap items-center gap-1.5">
              <span class="text-[15px] font-medium text-fg">{{ h.name }}</span>
              <UiBadge :tone="bodyTone(h)" dot>{{ !h.eligible ? 'Ineligible' : h.enabled ? 'Active' : 'Disabled' }}</UiBadge>
              <UiBadge tone="neutral">{{ sourceLabel(h.source) }}</UiBadge>
            </span>
            <span v-if="h.description" class="mt-0.5 block truncate text-xs text-muted">{{ h.description }}</span>
          </span>
          <span class="hidden shrink-0 items-center gap-2 text-xs text-faint sm:flex">
            <template v-if="h.enabled && h.call_count">
              <span>{{ h.call_count }} calls</span>
              <span v-if="h.failure_count" class="text-danger">{{ h.failure_count }} failed</span>
              <span v-if="h.avg_latency_ms">{{ h.avg_latency_ms }}ms</span>
            </template>
            <Icon :name="expanded[h.name] ? 'lucide:chevron-up' : 'lucide:chevron-down'" class="size-4" />
          </span>
        </button>

        <div v-if="expanded[h.name]" class="flex flex-col gap-3 border-t border-line px-4 py-3">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-xs text-faint">Events:</span>
            <UiBadge v-for="ev in h.events" :key="ev" tone="neutral">{{ ev }}</UiBadge>
          </div>
          <div v-if="h.command" class="flex items-start gap-2 text-xs">
            <span class="shrink-0 text-faint">Command:</span>
            <code class="min-w-0 break-all font-mono text-fg">{{ h.command }}</code>
          </div>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
            <span>Priority {{ h.priority }}</span>
            <span>Timeout {{ h.timeout }}s</span>
            <button type="button" class="max-w-full truncate font-mono hover:text-fg" @click="copyPath(h.source_path)">{{ h.source_path }}</button>
          </div>
          <div v-if="missing(h).length" class="rounded-xl border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning">
            {{ missing(h).join(' • ') }}
          </div>

          <div v-if="h.source !== 'builtin'" class="flex flex-wrap items-center gap-2">
            <UiButton size="sm" variant="soft" icon="lucide:pencil" @click="openEdit(h)">Edit source</UiButton>
            <UiButton size="sm" :variant="h.enabled ? 'soft' : 'solid'" :icon="h.enabled ? 'lucide:pause' : 'lucide:play'" @click="flip(h)">
              {{ h.enabled ? 'Disable' : 'Enable' }}
            </UiButton>
            <UiButton v-if="h.body" size="sm" variant="ghost" :icon="tab[h.name] === 'source' ? 'lucide:eye' : 'lucide:code'" @click="tab[h.name] = tab[h.name] === 'source' ? 'preview' : 'source'">
              {{ tab[h.name] === 'source' ? 'Preview' : 'Source' }}
            </UiButton>
          </div>
          <template v-if="tab[h.name] === 'source'">
            <UiCode :code="h.body" max-height="18rem" wrap />
          </template>
          <div v-else-if="h.source === 'builtin'" class="rounded-xl border border-line bg-surface-2 p-3 text-xs text-muted">
            <p>{{ h.description }}</p>
            <a :href="`https://github.com/moltis-org/moltis/blob/main/${h.source_path}`" target="_blank" rel="noopener noreferrer" class="mt-2 inline-flex items-center gap-1 text-accent hover:underline">
              View source on GitHub <Icon name="lucide:arrow-up-right" class="size-3.5" />
            </a>
          </div>
          <div v-else class="max-h-80 overflow-y-auto rounded-xl border border-line bg-surface-2 p-3 text-sm leading-relaxed" v-html="previewHtml(h)" />
        </div>
      </UiCard>
    </div>

    <UiSheet v-model:open="sheetOpen" :title="editing ? `Edit ${editing.name}` : 'Edit hook'" description="Change the HOOK.md source, then save to reload it.">
      <form v-if="editing" id="hook-form" class="flex flex-col gap-4" @submit.prevent="saveHook">
        <UiField label="Hook source" hint="TOML frontmatter followed by markdown.">
          <UiTextarea v-model="content" :rows="16" mono spellcheck="false" />
        </UiField>
        <UiField label="Preview">
          <div class="max-h-72 overflow-y-auto rounded-xl border border-line bg-surface-2 p-3 text-sm leading-relaxed" v-html="preview" />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="editing = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="hook-form" :loading="saving">Save</UiButton>
      </template>
    </UiSheet>
  </UiPage>
</template>
