<script setup lang="ts">
// A friendly, collapsible card for one tool call: what the assistant did, at a glance.
import type { ChatToolCall } from '~/api/chat'
import { crewColor } from '~/utils/crew'

interface ToolResult {
  stdout?: string; stderr?: string; exit_code?: number; screenshot?: string; document_ref?: string; filename?: string
  mime_type?: string; size_bytes?: number; label?: string; map_links?: Record<string, unknown>
  points?: { label?: string; latitude?: number; longitude?: number; map_links?: Record<string, unknown> }[]
  [k: string]: unknown
}
const props = defineProps<{ tool: ChatToolCall; sessionKey?: string; reasoning?: string }>()
const open = ref(false)

const FRIENDLY: Array<[RegExp, string, string]> = [
  [/^exec$|^process$|^bash|^shell/, 'lucide:terminal', 'Ran a command'],
  [/^web_search|search_web/, 'lucide:search', 'Searched the web'],
  [/^web_fetch|fetch_url/, 'lucide:globe', 'Read a web page'],
  [/^browser/, 'lucide:app-window', 'Used the browser'],
  [/^memory_save|^memory_write|remember/, 'lucide:brain', 'Saved to memory'],
  [/^memory_delete/, 'lucide:brain', 'Forgot something'],
  [/^memory/, 'lucide:brain', 'Checked memory'],
  [/^read_file|^read$/, 'lucide:file-text', 'Read a file'],
  [/^write_file|^edit|^patch|apply_patch/, 'lucide:file-pen', 'Edited a file'],
  [/skill/, 'lucide:sparkles', 'Worked on a skill'],
  [/^cron|schedule|routine/, 'lucide:alarm-clock', 'Updated a routine'],
  [/^spawn_agent|^agent|delegate/, 'lucide:users-round', 'Asked a crew member'],
  [/^send_message|sessions_send|message/, 'lucide:send', 'Sent a message'],
  [/caldav|calendar/, 'lucide:calendar', 'Checked the calendar'],
  [/^location|^map|geo/, 'lucide:map-pin', 'Looked up a place'],
  [/image|draw|generate/, 'lucide:image', 'Made an image'],
  [/webhook/, 'lucide:webhook', 'Used a webhook'],
  [/^mcp|connector/, 'lucide:plug-zap', 'Used a connected app'],
  [/nodes?_/, 'lucide:monitor-smartphone', 'Used a device'],
]
const meta = computed(() => {
  const n = props.tool.name || 'tool'
  const hit = FRIENDLY.find(([re]) => re.test(n))
  return { icon: hit?.[1] ?? 'lucide:wrench', label: hit?.[2] ?? `Used ${n.replace(/[_-]+/g, ' ')}` }
})
const running = computed(() => props.tool.status === 'running')
// spawn_agent = a crew member was handed part of the job: show who and what, not a generic tool row.
const crew = useCrew()
const delegate = computed(() => {
  if (props.tool.name !== 'spawn_agent') return null
  const a = props.tool.args ?? {}
  const id = typeof a.preset === 'string' ? a.preset : ''
  const member = crew.byId(id)
  const task = typeof a.task === 'string' ? a.task.replace(/\s+/g, ' ').trim() : ''
  return { id: id || 'crew-member', known: !!member, name: member?.name || id || 'Crew member', task: task.length > 90 ? `${task.slice(0, 90)}…` : task }
})
// store summary looks like "Ran `ls -la`": split into text/code parts for display
const title = computed(() => (props.tool.summary || meta.value.label).split('`').map((part, i) => ({ part, code: i % 2 === 1 })))
const summary = computed(() => {
  if (props.tool.summary) return ''
  const a = props.tool.args ?? {}
  const v = a.command ?? a.query ?? a.url ?? a.path ?? a.file_path ?? a.name ?? a.action ?? a.text
  if (typeof v === 'string') return v.length > 90 ? `${v.slice(0, 90)}…` : v
  if (Array.isArray(v)) return v.join(' ').slice(0, 90)
  return ''
})
const result = computed(() => (props.tool.result && typeof props.tool.result === 'object' ? props.tool.result as ToolResult : null))
const plain = computed(() => (typeof props.tool.result === 'string' ? props.tool.result : ''))
const errorText = computed(() => props.tool.error || (props.tool.status === 'rejected' ? 'Not allowed to run.' : ''))
const failed = computed(() => props.tool.status === 'error' || props.tool.status === 'rejected')
const docUrl = computed(() => {
  const ref = result.value?.document_ref
  if (!ref) return ''
  return `/api/sessions/${encodeURIComponent(props.sessionKey || 'main')}/media/${encodeURIComponent(ref.split('/').pop() || '')}`
})
const mapLink = computed(() => {
  const l = result.value?.map_links ?? result.value?.points?.[0]?.map_links
  const u = l?.url ?? l?.google_maps ?? l?.apple_maps ?? l?.openstreetmap
  return typeof u === 'string' ? u : ''
})
const argsJson = computed(() => (props.tool.args && Object.keys(props.tool.args).length ? JSON.stringify(props.tool.args, null, 2) : ''))
const extraJson = computed(() => {
  if (!result.value) return ''
  const { stdout: _o, stderr: _e, screenshot: _s, exit_code: _x, ...rest } = result.value
  return Object.keys(rest).length ? JSON.stringify(rest, null, 2) : ''
})
const hasDetails = computed(() => !!(props.reasoning || argsJson.value || result.value?.stdout || result.value?.stderr || plain.value || errorText.value || extraJson.value))
</script>

<template>
  <div :class="['overflow-hidden rounded-2xl border bg-surface/70 transition-colors', failed ? 'border-danger/40' : 'border-line']">
    <button
      type="button"
      :aria-expanded="open"
      :disabled="!hasDetails"
      class="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left disabled:cursor-default"
      @click="open = !open"
    >
      <span v-if="delegate" class="relative shrink-0">
        <UiAgentAvatar :id="delegate.id" :name="delegate.name" :size="32" :accent="delegate.known" :busy="running" />
        <span v-if="running" class="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-surface text-accent" aria-hidden="true"><UiSpinner :size="10" /></span>
        <span v-else-if="failed" class="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-surface text-danger" aria-hidden="true"><Icon name="lucide:circle-alert" class="size-3" /></span>
      </span>
      <span v-else :class="['grid size-8 shrink-0 place-items-center rounded-xl', failed ? 'bg-danger-soft text-danger' : running ? 'bg-accent-soft text-accent' : 'bg-surface-3 text-muted']">
        <UiSpinner v-if="running" :size="15" />
        <Icon v-else :name="failed ? 'lucide:circle-alert' : meta.icon" class="size-4" aria-hidden="true" />
      </span>
      <span class="min-w-0 flex-1">
        <span v-if="delegate" class="line-clamp-2 text-sm font-medium text-fg">
          <span :style="delegate.known ? { color: crewColor(delegate.id) } : undefined">{{ delegate.name }}</span><span v-if="delegate.task" class="font-normal text-muted"> · {{ delegate.task }}</span><span v-if="running" class="text-muted">…</span>
          <span v-if="failed" class="font-normal text-danger"> · didn't work</span>
        </span>
        <span v-else class="block text-sm font-medium text-fg">
          <template v-for="(t, i) in title" :key="i"><code v-if="t.code" class="rounded-md bg-surface-3 px-1 font-mono text-[12.5px]">{{ t.part.length > 70 ? `${t.part.slice(0, 70)}…` : t.part }}</code><template v-else>{{ t.part }}</template></template><span v-if="running" class="text-muted">…</span>
          <span v-if="failed" class="font-normal text-danger"> · didn't work</span>
        </span>
        <span v-if="summary && !delegate" class="block truncate font-mono text-[12px] text-faint">{{ summary }}</span>
      </span>
      <Icon v-if="hasDetails" name="lucide:chevron-down" :class="['size-4 shrink-0 text-faint transition-transform duration-300', open && 'rotate-180']" aria-hidden="true" />
    </button>

    <div v-if="docUrl || mapLink" class="flex flex-wrap gap-2 px-3 pb-3">
      <ChatMediaFrame v-if="docUrl" :url="docUrl" kind="file" :name="result?.filename" :mime="result?.mime_type" :size="result?.size_bytes" />
      <a v-if="mapLink" :href="mapLink" target="_blank" rel="noopener" class="press inline-flex h-9 items-center gap-2 rounded-pill bg-surface-2 px-3.5 text-sm text-fg hover:bg-surface-3">
        <Icon name="lucide:map" class="size-4 text-accent" />{{ result?.label || result?.points?.[0]?.label || 'Open map' }}
      </a>
    </div>

    <div :class="['grid transition-[grid-template-rows] duration-400 ease-[var(--ease-out)]', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]']">
      <div class="min-h-0 overflow-hidden">
        <div class="flex flex-col gap-2 border-t border-line p-3">
          <p v-if="reasoning" class="rounded-xl bg-surface-2/40 px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-muted">{{ reasoning }}</p>
          <p v-if="errorText" class="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{{ errorText }}</p>
          <UiCode v-if="argsJson" :code="argsJson" lang="input" max-height="14rem" />
          <UiCode v-if="result?.stdout" :code="result.stdout.replace(/\n+$/, '')" lang="output" max-height="18rem" />
          <UiCode v-if="result?.stderr" :code="result.stderr.replace(/\n+$/, '')" lang="errors" max-height="12rem" />
          <p v-if="result?.exit_code !== undefined && result.exit_code !== 0" class="font-mono text-xs text-danger">exit {{ result.exit_code }}</p>
          <UiCode v-if="plain" :code="plain" lang="result" max-height="18rem" wrap />
          <UiCode v-if="extraJson" :code="extraJson" lang="details" max-height="14rem" />
        </div>
      </div>
    </div>
  </div>
</template>
