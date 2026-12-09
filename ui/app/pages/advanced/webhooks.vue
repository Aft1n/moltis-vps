<script setup lang="ts">
import { useAdvancedWebhooks, WEBHOOK_AUTH_MODES, WEBHOOK_SESSION_MODES, type Webhook } from '~/api/advanced'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const { webhooks, deliveries, loading, error, profiles, refresh, loadDeliveries, create, update, remove } = useAdvancedWebhooks()

interface Form {
  id?: string
  name: string
  description: string
  sourceProfile: string
  authMode: string
  sessionMode: string
  systemPromptSuffix: string
  secret: string
  agentId: string
  model: string
}
const form = ref<Form | null>(null)
const saving = ref(false)
const deliveryFor = ref<Webhook | null>(null)
const deliveriesOpen = computed({ get: () => !!deliveryFor.value, set: (v) => { if (!v) deliveryFor.value = null } })
const sheetOpen = computed({ get: () => !!form.value, set: (v) => { if (!v) form.value = null } })

const profileOptions = computed(() => {
  const list = profiles.value.map((p) => ({ value: p.id, label: p.displayName }))
  if (!list.some((o) => o.value === 'generic')) list.unshift({ value: 'generic', label: 'Generic' })
  return list
})
const profileName = (id?: string) => profiles.value.find((p) => p.id === id)?.displayName ?? id ?? 'Generic'
const ingestUrl = (wh: Webhook) => `${location.origin}/api/webhooks/ingest/${wh.publicId}`

function openCreate() {
  form.value = { name: '', description: '', sourceProfile: profiles.value[0]?.id ?? 'generic', authMode: 'static_header', sessionMode: 'per_delivery', systemPromptSuffix: '', secret: '', agentId: '', model: '' }
}
function openEdit(wh: Webhook) {
  form.value = {
    id: wh.id, name: wh.name, description: wh.description ?? '', sourceProfile: wh.sourceProfile ?? 'generic',
    authMode: wh.authMode ?? 'static_header', sessionMode: wh.sessionMode ?? 'per_delivery',
    systemPromptSuffix: wh.systemPromptSuffix ?? '', secret: '', agentId: wh.agentId ?? '', model: wh.model ?? '',
  }
}
async function save() {
  if (!form.value) return
  const f = form.value
  if (!f.name.trim()) { toast.error('Name is required'); return }
  saving.value = true
  try {
    const base = {
      name: f.name.trim(),
      description: f.description.trim() || null,
      authMode: f.authMode,
      sessionMode: f.sessionMode,
      systemPromptSuffix: f.systemPromptSuffix.trim() || null,
      agentId: f.agentId.trim() || null,
      model: f.model.trim() || null,
    }
    const authConfig = f.secret.trim() && f.authMode !== 'none'
      ? f.authMode === 'static_header' ? { header: 'X-Webhook-Secret', value: f.secret.trim() }
        : f.authMode === 'bearer' || f.authMode === 'gitlab_token' ? { token: f.secret.trim() }
          : { secret: f.secret.trim() }
      : undefined
    const body = { ...base, ...(f.authMode !== 'none' && authConfig ? { authConfig } : {}) }
    if (f.id) await update(f.id, body)
    else await create({ ...body, sourceProfile: f.sourceProfile })
    toast.success(f.id ? 'Webhook saved' : 'Webhook created')
    form.value = null
  } catch (e) {
    toast.error("Couldn't save webhook", errMsg(e))
  } finally {
    saving.value = false
  }
}
async function toggle(wh: Webhook, enabled: boolean) {
  try { await update(wh.id, { enabled }) } catch (e) { toast.error("Couldn't update webhook", errMsg(e)) }
}
async function del(wh: Webhook) {
  if (!(await confirm({ title: `Delete "${wh.name}"?`, text: 'Delivery records are removed. Chat sessions it created are kept.', confirmLabel: 'Delete', danger: true }))) return
  try { await remove(wh.id); toast.success('Webhook deleted') } catch (e) { toast.error("Couldn't delete webhook", errMsg(e)) }
}
async function showDeliveries(wh: Webhook) {
  deliveryFor.value = wh
  try { await loadDeliveries(wh.id) } catch (e) { toast.error("Couldn't load deliveries", errMsg(e)) }
}
async function copy(text: string, label: string) {
  try { await navigator.clipboard.writeText(text); toast.success(`${label} copied`) } catch { toast.error('Clipboard unavailable') }
}
function testCommand(wh: Webhook) {
  return `curl -sk -X POST ${ingestUrl(wh)} \\\n  -H 'Content-Type: application/json' \\\n  -d '{"event":"test","timestamp":"${new Date().toISOString()}"}'`
}
const deliveryTone = (status: string) =>
  status === 'completed' ? 'success' : status === 'failed' || status === 'rejected' ? 'danger' : status === 'processing' ? 'warning' : 'neutral'
</script>

<template>
  <UiPage title="Webhooks" subtitle="Let GitHub, Stripe and friends start conversations." icon="lucide:radio-tower" back="/advanced">
    <template #actions>
      <UiButton variant="solid" icon="lucide:plus" @click="openCreate">New webhook</UiButton>
      <UiIconButton icon="lucide:refresh-cw" label="Refresh" variant="soft" @click="refresh()" />
    </template>

    <div v-if="loading && !webhooks.length" class="flex flex-col gap-3">
      <UiSkeleton v-for="i in 3" :key="i" class="h-28" />
    </div>
    <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load webhooks" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>
    <UiEmpty v-else-if="!webhooks.length" icon="lucide:radio-tower" title="No webhooks configured" text="Create one to turn an incoming HTTP call into a chat turn.">
      <template #action><UiButton variant="solid" icon="lucide:plus" @click="openCreate">Create webhook</UiButton></template>
    </UiEmpty>

    <div v-else class="flex flex-col gap-3">
      <UiCard v-for="wh in webhooks" :key="wh.id" class="animate-fade-up">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-[15px] font-semibold text-fg">{{ wh.name }}</h3>
              <UiBadge :tone="wh.enabled ? 'success' : 'neutral'" dot>{{ wh.enabled ? 'Active' : 'Paused' }}</UiBadge>
            </div>
            <p class="mt-0.5 text-xs text-muted">
              {{ profileName(wh.sourceProfile) }}<template v-if="wh.agentId"> · Agent: {{ wh.agentId }}</template>
              <template v-if="wh.deliveryCount"> · {{ wh.deliveryCount }} deliveries</template>
            </p>
          </div>
          <div class="flex items-center gap-2">
            <UiSwitch :model-value="wh.enabled" @update:model-value="toggle(wh, !!$event)" />
            <UiMenu :items="[
              { label: 'Deliveries', icon: 'lucide:history', onSelect: () => showDeliveries(wh) },
              { label: 'Edit', icon: 'lucide:pencil', onSelect: () => openEdit(wh) },
              'divider',
              { label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => del(wh) },
            ]" />
          </div>
        </div>
        <div class="mt-3 flex items-center gap-2 rounded-xl border border-line bg-surface-2/70 px-3 py-2">
          <code class="min-w-0 flex-1 truncate font-mono text-xs text-fg">{{ ingestUrl(wh) }}</code>
          <UiTooltip text="Copy ingest URL"><UiIconButton icon="lucide:copy" label="Copy URL" size="sm" @click="copy(ingestUrl(wh), 'URL')" /></UiTooltip>
        </div>
        <div class="mt-2 flex flex-wrap gap-2">
          <UiButton size="sm" variant="ghost" icon="lucide:terminal" @click="copy(testCommand(wh), 'Test command')">Copy test curl</UiButton>
          <UiButton size="sm" variant="ghost" icon="lucide:history" @click="showDeliveries(wh)">Deliveries</UiButton>
        </div>
      </UiCard>
    </div>

    <UiSheet v-model:open="sheetOpen" :title="form?.id ? 'Edit webhook' : 'New webhook'" description="Incoming calls create a chat turn with an optional agent and prompt suffix.">
      <form v-if="form" id="webhook-form" class="flex flex-col gap-4" @submit.prevent="save">
        <UiField label="Name" required><UiInput v-model="form.name" placeholder="e.g. GitHub PR review" autofocus /></UiField>
        <UiField label="Description"><UiInput v-model="form.description" placeholder="Optional" /></UiField>
        <UiField label="Source profile" :hint="form.id ? 'Profiles cannot change after creation.' : 'Decides how the payload is parsed.'">
          <UiSelect v-model="form.sourceProfile" :options="profileOptions" :disabled="!!form.id" placeholder="Generic" />
        </UiField>
        <UiField label="Auth mode">
          <UiSelect v-model="form.authMode" :options="WEBHOOK_AUTH_MODES" />
        </UiField>
        <UiField v-if="form.authMode !== 'none'" label="Secret / token" :hint="form.id ? 'Leave blank to keep the current secret.' : 'Used to verify incoming signatures.'">
          <UiInput v-model="form.secret" type="password" placeholder="Webhook secret" />
        </UiField>
        <UiField label="Session mode">
          <UiSelect v-model="form.sessionMode" :options="WEBHOOK_SESSION_MODES" />
        </UiField>
        <UiField label="Agent ID" hint="Optional. Blank uses the default agent.">
          <UiInput v-model="form.agentId" placeholder="e.g. main" />
        </UiField>
        <UiField label="Model ID" hint="Optional. Blank uses the server default model.">
          <UiInput v-model="form.model" placeholder="e.g. provider::model" />
        </UiField>
        <UiField label="System prompt suffix" hint="Extra instructions for the agent on each delivery.">
          <UiTextarea v-model="form.systemPromptSuffix" :rows="4" mono placeholder="e.g. Answer as a code reviewer…" />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="form = null">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="webhook-form" :loading="saving">{{ form?.id ? 'Save' : 'Create' }}</UiButton>
      </template>
    </UiSheet>

    <UiSheet v-model:open="deliveriesOpen" :title="`${deliveryFor?.name ?? 'Webhook'} deliveries`" description="The last 50 incoming calls.">
      <UiEmpty v-if="!deliveries.length" compact icon="lucide:inbox" title="No deliveries yet" text="Calls to the ingest URL appear here." />
      <UiCard v-else :padded="false" class="divide-y divide-line">
        <div v-for="d in deliveries" :key="d.id" class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-xs">
          <UiBadge :tone="deliveryTone(d.status)">{{ d.status }}</UiBadge>
          <span class="text-muted">{{ d.eventType || '—' }}</span>
          <span class="text-faint">{{ d.receivedAt ? new Date(d.receivedAt).toLocaleString() : '' }}</span>
          <span v-if="d.durationMs != null" class="text-faint">{{ d.durationMs }}ms</span>
          <span v-if="d.sessionKey" class="ml-auto truncate font-mono text-[11px] text-faint">{{ d.sessionKey }}</span>
        </div>
      </UiCard>
    </UiSheet>
  </UiPage>
</template>
