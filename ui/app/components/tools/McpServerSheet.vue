<script setup lang="ts">
import { useTools, type McpServer } from '~/api/tools'
import { errMsg } from '~/api/shared'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ server?: McpServer | null }>()
const toast = useToast()
const { mcpAdd, mcpUpdate } = useTools()

const saving = ref(false)
const error = ref('')
const form = reactive({
  name: '', displayName: '', transport: 'stdio', command: '', args: '', env: '', url: '', headers: '', timeout: '',
  clearEnv: false, clearHeaders: false,
})
const isEdit = computed(() => !!props.server)
const isRemote = computed(() => form.transport === 'sse' || form.transport === 'streamable-http')
const title = computed(() => isEdit.value ? `Edit ${props.server?.display_name || props.server?.name}` : 'Add MCP server')

watch(open, (v) => { if (v) init() })
function init() {
  error.value = ''
  const s = props.server
  if (s) {
    Object.assign(form, {
      name: s.name, displayName: s.display_name || '', transport: s.transport || 'stdio',
      command: s.command || '', args: (s.args || []).join(' '),
      env: (s.env_names || s.envNames || []).map((k) => `${k}=`).join('\n'),
      url: s.url || '', headers: '', timeout: s.request_timeout_secs == null ? '' : String(s.request_timeout_secs),
      clearEnv: false, clearHeaders: false,
    })
  } else {
    Object.assign(form, { name: '', displayName: '', transport: 'stdio', command: '', args: '', env: '', url: '', headers: '', timeout: '', clearEnv: false, clearHeaders: false })
  }
}

function lines(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const i = t.indexOf('=')
    if (i > 0) out[t.slice(0, i).trim()] = t.slice(i + 1).trim()
  }
  return out
}
function nonEmpty(text: string) { return Object.fromEntries(Object.entries(lines(text)).filter(([, v]) => v.length > 0)) }
function timeoutValue(): number | null | undefined {
  const t = form.timeout.trim()
  if (!t) return null
  const n = Number.parseInt(t, 10)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

async function save() {
  error.value = ''
  const timeout = timeoutValue()
  if (timeout === undefined) { error.value = 'Timeout must be a positive number.'; return }
  const name = form.name.trim()
  if (!isEdit.value && !name) { error.value = 'Give this server a short name.'; return }
  if (isRemote.value ? !form.url.trim() && !isEdit.value : !form.command.trim()) {
    error.value = isRemote.value ? 'Server URL is required.' : 'Command is required.'
    return
  }
  saving.value = true
  try {
    if (isEdit.value && props.server) {
      const s = props.server
      const payload: Record<string, unknown> = {
        name: s.name, transport: form.transport, request_timeout_secs: timeout,
        display_name: form.displayName.trim() || null,
      }
      if (isRemote.value) {
        payload.command = ''
        payload.args = []
        if (form.url.trim()) payload.url = form.url.trim()
        if (form.clearHeaders) payload.headers = {}
        else if (form.headers.trim()) payload.headers = lines(form.headers)
      } else {
        payload.command = form.command.trim()
        payload.args = form.args.split(/\s+/).filter(Boolean)
        payload.headers = {}
        payload.url = null
        if (form.clearEnv) payload.env = {}
        else {
          const env = nonEmpty(form.env)
          if (Object.keys(env).length) payload.env = env
        }
      }
      await mcpUpdate(payload)
      toast.success('Server updated')
    } else {
      const payload: Record<string, unknown> = {
        name, display_name: form.displayName.trim() || null, transport: form.transport,
        command: isRemote.value ? '' : form.command.trim(),
        args: isRemote.value ? [] : form.args.split(/\s+/).filter(Boolean),
        env: isRemote.value ? {} : lines(form.env),
        url: isRemote.value ? form.url.trim() : undefined,
        headers: isRemote.value ? lines(form.headers) : {},
        request_timeout_secs: timeout,
      }
      if (isRemote.value) payload.redirectUri = `${location.origin}/auth/callback`
      const result = await mcpAdd(payload)
      toast.success(`Added “${name}”`)
      if (result.oauthPending === true && typeof result.authUrl === 'string') window.open(result.authUrl, '_blank', 'noopener')
    }
    open.value = false
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiSheet v-model:open="open" :title="title" description="Local processes run with your system privileges; remote servers receive your tool inputs. Only use hosts you trust.">
    <form id="mcp-server-form" class="flex flex-col gap-4" @submit.prevent="save">
      <UiField label="Transport">
        <UiSegmented v-model="form.transport" :options="[{ value: 'stdio', label: 'Local', icon: 'lucide:terminal' }, { value: 'sse', label: 'SSE', icon: 'lucide:radio' }, { value: 'streamable-http', label: 'HTTP', icon: 'lucide:globe' }]" block />
      </UiField>
      <UiField v-if="!isEdit" label="Name" hint="A short identifier without spaces." required>
        <UiInput v-model="form.name" placeholder="filesystem" autocomplete="off" spellcheck="false" />
      </UiField>
      <UiField label="Display name" hint="Optional friendly label shown in lists.">
        <UiInput v-model="form.displayName" placeholder="Filesystem tools" />
      </UiField>

      <template v-if="isRemote">
        <UiField label="Server URL" required>
          <UiInput v-model="form.url" :placeholder="server?.url || 'https://mcp.example.com/mcp'" autocomplete="url" spellcheck="false" />
        </UiField>
        <UiField v-if="server?.url || server?.header_names?.length" label="Current URL" hint="Stored values stay hidden after saving.">
          <UiCode :code="server?.url || '(hidden)'" lang="url" wrap max-height="6rem" />
        </UiField>
        <div v-if="isEdit && (server?.header_names?.length || server?.headerCount)" class="flex items-center justify-between rounded-xl border border-line bg-surface-2/50 px-3 py-2">
          <span class="text-[13px] text-muted">Stored headers: {{ (server?.header_names || server?.headerNames || []).join(', ') || `${server?.header_count ?? server?.headerCount} configured` }}</span>
          <UiButton size="sm" variant="ghost" @click="form.clearHeaders = !form.clearHeaders">{{ form.clearHeaders ? 'Keep them' : 'Clear' }}</UiButton>
        </div>
        <UiField label="Request headers" hint="KEY=VALUE per line. Leave blank to keep stored headers; values may use $NAME placeholders.">
          <UiTextarea v-model="form.headers" mono :rows="3" :disabled="form.clearHeaders" placeholder="Authorization=Bearer …" />
        </UiField>
      </template>

      <template v-else>
        <UiField label="Command" required hint="Full command line, e.g. npx -y @modelcontextprotocol/server-filesystem /tmp.">
          <UiInput v-model="form.command" placeholder="npx -y @modelcontextprotocol/server-memory" spellcheck="false" />
        </UiField>
        <UiField label="Arguments" hint="Space-separated; quoted values are not required for simple paths.">
          <UiInput v-model="form.args" placeholder="-y @modelcontextprotocol/server-filesystem /tmp" spellcheck="false" />
        </UiField>
        <div v-if="isEdit && (server?.env_names?.length || server?.envNames?.length)" class="flex items-center justify-between rounded-xl border border-line bg-surface-2/50 px-3 py-2">
          <span class="text-[13px] text-muted">Stored env: {{ (server?.env_names || server?.envNames || []).join(', ') }}</span>
          <UiButton size="sm" variant="ghost" @click="form.clearEnv = !form.clearEnv">{{ form.clearEnv ? 'Keep them' : 'Clear' }}</UiButton>
        </div>
        <UiField label="Environment variables" hint="KEY=VALUE per line. Blank values keep existing keys on edit.">
          <UiTextarea v-model="form.env" mono :rows="3" :disabled="form.clearEnv" placeholder="GITHUB_PERSONAL_ACCESS_TOKEN=ghp_…" />
        </UiField>
      </template>

      <UiField label="Timeout override (seconds)" hint="Optional — empty uses the global MCP timeout.">
        <UiInput v-model="form.timeout" type="number" min="1" placeholder="Use global default" />
      </UiField>

      <p v-if="error" class="text-[13px] text-danger">{{ error }}</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" @click="open = false">Cancel</UiButton>
      <UiButton variant="solid" type="submit" form="mcp-server-form" :loading="saving">{{ isEdit ? 'Save changes' : 'Add server' }}</UiButton>
    </template>
  </UiSheet>
</template>
