<script setup lang="ts">
import { useModels, type ModelInfo } from '~/api/models'
import { useMoltis } from '~/composables/useMoltis'
import { api } from '~/core/api'
import { errMsg } from '~/api/shared'
import { fallbackModelsForChain, orderChain, parseFailoverConfig, parseFailoverToml, pickModel, readChain, writeChain, type ChainEntry, type FailoverConfigView, type ModelRef } from '~/utils/provider-chain'

const { rpc } = useMoltis()
const toast = useToast()
const { configured, providers, groups, allModels, refreshAll } = useModels()

const rows = ref<ChainEntry[]>([])
const testing = ref<string | null>(null)
const serverFailover = ref<FailoverConfigView | null>(null)
const serverError = ref('')
const failoverLoading = ref(false)
const syncingFailover = ref(false)

const models = computed<ModelRef[]>(() => {
  const all: ModelInfo[] = allModels.value.length ? allModels.value : groups.value.flatMap((g) => g.models)
  return all.map((m) => ({ id: m.id, provider: m.provider, displayName: m.displayName, disabled: m.disabled }))
})

watch(configured, (list) => {
  const providersNow = list.map((p) => ({ name: p.name, model: p.model ?? null }))
  const merged = orderChain(rows.value.length ? rows.value : readChain(), providersNow)
  // The card shows the provider's active model, so follow it when it changes.
  rows.value = merged.map((entry) => ({ provider: entry.provider, model: providersNow.find((p) => p.name === entry.provider)?.model ?? entry.model }))
}, { immediate: true })

const view = computed(() => rows.value.map((entry, index) => {
  const info = providers.value.find((p) => p.name === entry.provider)
  const model = pickModel(entry.provider, entry.model, models.value)
  const label = models.value.find((m) => m.id === model)?.displayName || model?.split('::').pop() || ''
  return { index, provider: entry.provider, displayName: info?.displayName || entry.provider, model, label }
}))

function move(index: number, delta: number) {
  const to = index + delta
  if (to < 0 || to >= rows.value.length) return
  const next = [...rows.value]
  ;[next[index], next[to]] = [next[to]!, next[index]!]
  rows.value = next
  writeChain(next)
  toast.success('Fallback order saved')
}

async function refreshServerFailover() {
  failoverLoading.value = true
  try {
    const res = await rpc('config.get', { key: 'failover' })
    serverFailover.value = parseFailoverConfig(res)
    if (!serverFailover.value) {
      const cfg = await api<{ toml?: string }>('/api/config')
      serverFailover.value = cfg?.toml ? parseFailoverToml(cfg.toml) : null
    }
    serverError.value = ''
  } catch (e) {
    // Some builds shape config.get differently; the REST TOML always has [failover].
    try {
      const cfg = await api<{ toml?: string }>('/api/config')
      serverFailover.value = cfg?.toml ? parseFailoverToml(cfg.toml) : null
      serverError.value = ''
    } catch (e2) {
      serverError.value = errMsg(e2 || e)
    }
  } finally {
    failoverLoading.value = false
  }
}

async function syncServerFailover() {
  const ids = fallbackModelsForChain(view.value)
  if (!ids.length) {
    toast.error('No fallback models', 'Add another provider below the primary first.')
    return
  }
  syncingFailover.value = true
  try {
    try {
      await rpc('config.set', { key: 'failover.fallback_models', value: ids })
    } catch (first) {
      // GraphQL's config.set carries the dotted path as `path`.
      try { await rpc('config.set', { path: 'failover.fallback_models', value: ids }) }
      catch { throw first }
    }
    toast.success('Server failover updated', ids.join(', '))
    await refreshServerFailover()
  } catch (e) {
    toast.error("Couldn't update server failover", errMsg(e))
  } finally {
    syncingFailover.value = false
  }
}

onMounted(() => { void refreshServerFailover() })

async function test(row: { provider: string; displayName: string; model: string | null }) {
  if (!row.model) {
    toast.error('No model for this provider', 'Add a model first, then retest.')
    return
  }
  testing.value = row.provider
  try {
    await rpc('models.test', { modelId: row.model }, 120_000)
    toast.success(`${row.displayName} answered`)
  } catch (e) {
    toast.error(`${row.displayName} did not answer`, errMsg(e))
  } finally {
    testing.value = null
  }
}
</script>

<template>
  <UiSection title="Routing" description="Primary first, then fallbacks. If a send fails on a provider, the next one is tried with its own model.">
    <template #actions><UiIconButton icon="lucide:refresh-cw" label="Refresh" size="sm" @click="refreshAll()" /></template>
    <UiCard :padded="false">
      <UiEmpty v-if="!view.length" compact icon="lucide:route" title="No providers to route between" text="Connect two or more providers to give the assistant a fallback.">
        <template #action><UiButton to="/models" icon="lucide:plus">Add a provider</UiButton></template>
      </UiEmpty>
      <div v-else class="divide-y divide-line">
        <div v-for="row in view" :key="row.provider" class="flex flex-wrap items-center gap-2 px-4 py-3">
          <span :class="['grid size-7 shrink-0 place-items-center rounded-lg text-[12px] font-semibold tabular-nums', row.index === 0 ? 'bg-accent-soft text-accent' : 'bg-surface-3 text-muted']">{{ row.index + 1 }}</span>
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-1.5 text-[15px] font-medium text-fg">
              <span class="truncate">{{ row.displayName }}</span>
              <UiBadge v-if="row.index === 0" tone="accent">Primary</UiBadge>
            </p>
            <p class="mt-0.5 truncate text-[12px] text-faint">
              {{ row.model ? `${row.label} · ${row.model}` : 'No model available' }}
            </p>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <UiIconButton icon="lucide:arrow-up" label="Move up" size="sm" :disabled="row.index === 0" @click="move(row.index, -1)" />
            <UiIconButton icon="lucide:arrow-down" :label="`Move ${row.displayName} down`" size="sm" :disabled="row.index === view.length - 1" @click="move(row.index, 1)" />
            <UiButton size="sm" icon="lucide:flask-conical" :loading="testing === row.provider" :disabled="!row.model" @click="test(row)">Test</UiButton>
          </div>
        </div>
      </div>
    </UiCard>
    <UiCard class="mt-2">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 flex-1">
          <p class="text-[14px] font-medium text-fg">Server failover <UiBadge tone="neutral">[failover]</UiBadge></p>
          <p class="mt-0.5 text-[12px] leading-snug text-faint">
            <template v-if="serverFailover">
              {{ serverFailover.fallbackModels.length ? serverFailover.fallbackModels.join(', ') : 'automatic (all registered models)' }}
              <template v-if="!serverFailover.enabled"> · disabled</template>
            </template>
            <template v-else-if="failoverLoading">Loading…</template>
            <template v-else-if="serverError">Unavailable — {{ serverError }}</template>
            <template v-else>Not configured</template>
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          <UiIconButton icon="lucide:refresh-cw" label="Refresh server failover" size="sm" :loading="failoverLoading" @click="refreshServerFailover" />
          <UiButton size="sm" variant="soft" icon="lucide:cloud-upload" :loading="syncingFailover" @click="syncServerFailover">Sync to server failover</UiButton>
        </div>
      </div>
    </UiCard>
    <p class="px-1 text-[12px] leading-snug text-faint">
      The chain is saved in this browser (<code class="font-mono">moltis:provider-chain</code>) and stays the default: client-side failover switches provider when a send fails. “Sync to server failover” writes the ordered fallback model ids to Moltis's <code class="font-mono">[failover] fallback_models</code> so the server can fail over on its own too. Providers pinned by server env can be reordered but not disabled here.
    </p>
  </UiSection>
</template>
