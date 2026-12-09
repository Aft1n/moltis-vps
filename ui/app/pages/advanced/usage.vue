<script setup lang="ts">
import { useAdvancedMetrics, formatBytes, type HistoryPoint, type MetricsInsights } from '~/api/advanced'

const { snapshot, points, insights, insightsLoading, loading, error, live, refresh, loadInsights } = useAdvancedMetrics()
const tab = ref('overview')
const range = ref('1h')
const insightDays = ref(30)
const metricUrl = computed(() => `${location.origin}/metrics`)

const RANGES = [
  { value: '5m', label: '5m', seconds: 300 },
  { value: '1h', label: '1h', seconds: 3600 },
  { value: '24h', label: '24h', seconds: 86400 },
  { value: '7d', label: '7d', seconds: 604800 },
]
const filtered = computed(() => {
  const cutoff = Date.now() - (RANGES.find((r) => r.value === range.value)?.seconds ?? 3600) * 1000
  return points.value.filter((p) => p.timestamp >= cutoff)
})

const fmt = (n: number | undefined | null) => {
  if (n == null) return '—'
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(n)
}
const memory = (n: number) => formatBytes(n * 1024 * 1024)
const uptime = (s: number | undefined) => {
  if (!s) return '—'
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`
}

// Chart helpers: aligned [times, ...series]
const times = computed(() => filtered.value.map((p) => p.timestamp))
const field = (key: keyof HistoryPoint) => filtered.value.map((p) => {
  const v = p[key]
  return typeof v === 'number' ? v : 0
})
const tokens = computed(() => [
  { label: 'Input', color: 'var(--c-success)', values: field('llm_input_tokens') },
  { label: 'Output', color: 'var(--c-info)', values: field('llm_output_tokens') },
])
const requests = computed(() => [
  { label: 'HTTP', color: 'var(--c-accent)', values: field('http_requests') },
  { label: 'Completions', color: 'var(--c-success)', values: field('llm_completions') },
])
const connections = computed(() => [
  { label: 'WebSockets', color: 'var(--c-info)', values: field('ws_active') },
  { label: 'Sessions', color: 'var(--c-accent)', values: field('active_sessions') },
])
const tools = computed(() => [
  { label: 'Tools', color: 'var(--c-success)', values: field('tool_executions') },
  { label: 'MCP', color: 'var(--c-info)', values: field('mcp_calls') },
])
const memChart = computed(() => {
  const mib = 1024 * 1024
  const series = [{ label: 'Process', color: 'var(--c-danger)', values: filtered.value.map((p) => (p.process_memory_bytes || 0) / mib) }]
  if (filtered.value.some((p) => (p.local_llama_cpp_bytes || 0) > 0)) {
    series.push({ label: 'Local LLM', color: 'var(--c-success)', values: filtered.value.map((p) => (p.local_llama_cpp_bytes || 0) / mib) })
  }
  return series
})
const providers = computed(() => {
  const names = new Set<string>()
  for (const p of filtered.value) for (const n of Object.keys(p.by_provider ?? {})) names.add(n)
  const palette = ['var(--c-success)', 'var(--c-info)', 'var(--c-accent)', 'var(--c-danger)', 'var(--c-warning)']
  return [...names].sort().map((name, i) => ({
    name, color: palette[i % palette.length],
    input: filtered.value.map((p) => p.by_provider?.[name]?.input_tokens ?? 0),
    output: filtered.value.map((p) => p.by_provider?.[name]?.output_tokens ?? 0),
  }))
})
const llm = computed(() => snapshot.value?.categories?.llm)
const sys = computed(() => snapshot.value?.categories?.system)
const http = computed(() => snapshot.value?.categories?.http)
const toolCats = computed(() => snapshot.value?.categories?.tools)
const mcp = computed(() => snapshot.value?.categories?.mcp)
const latestMemory = computed(() => points.value[points.value.length - 1]?.process_memory_bytes || 0)
const providerRows = computed(() => Object.entries(llm.value?.by_provider ?? {}))
const hasData = computed(() => (sys.value?.uptime_seconds ?? 0) > 0 || (http.value?.total ?? 0) > 0 || (llm.value?.completions_total ?? 0) > 0 || (toolCats.value?.total ?? 0) > 0)
const insightProviders = computed(() => {
  const d = insights.value
  if (!d) return []
  return Object.entries(d.by_provider).sort((a, b) => b[1].input_tokens + b[1].output_tokens - a[1].input_tokens - a[1].output_tokens)
})
const perHour = computed(() => insights.value && insights.value.span_hours > 0 ? (insights.value.completions / insights.value.span_hours).toFixed(1) : '—')

watch(tab, (v) => { if (v === 'insights' && !insights.value) loadInsights(insightDays.value) })
watch(insightDays, () => loadInsights(insightDays.value))

async function copyEndpoint() {
  try { await navigator.clipboard.writeText(metricUrl.value); useToast().success('Copied endpoint') } catch { /* clipboard unavailable */ }
}
function insightAlert(ins: MetricsInsights | null, key: 'errors' | 'tool_errors') {
  return (ins?.[key] ?? 0) > 0
}
</script>

<template>
  <UiPage title="Usage" subtitle="Tokens, requests, tools and memory — live." icon="lucide:chart-line" back="/advanced" wide>
    <template #actions>
      <UiIconButton icon="lucide:refresh-cw" label="Refresh" variant="soft" @click="refresh()" />
    </template>
    <template #tabs>
      <UiTabs v-model="tab" :tabs="[{ value: 'overview', label: 'Overview', icon: 'lucide:gauge' }, { value: 'charts', label: 'Charts', icon: 'lucide:chart-line' }, { value: 'insights', label: 'Insights', icon: 'lucide:lightbulb' }]" />
    </template>

    <div v-if="loading && !snapshot" class="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <UiSkeleton v-for="i in 8" :key="i" class="h-24" />
    </div>
    <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Usage isn't available" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>

    <template v-else-if="tab === 'overview'">
      <div class="flex items-center gap-3">
        <UiBadge :tone="live ? 'success' : 'neutral'" dot>{{ live ? 'Live' : 'Waiting for updates' }}</UiBadge>
      </div>
      <UiEmpty v-if="!hasData" icon="lucide:activity" title="No activity yet" text="Metrics start collecting while the gateway runs." />
      <template v-else>
        <UiSection title="System">
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <UiStat label="Uptime" :value="uptime(sys?.uptime_seconds)" icon="lucide:clock" />
            <UiStat label="Clients" :value="fmt(sys?.connected_clients)" icon="lucide:plug" />
            <UiStat label="Sessions" :value="fmt(sys?.active_sessions)" icon="lucide:messages-square" />
            <UiStat label="HTTP requests" :value="fmt(http?.total)" icon="lucide:globe" />
          </div>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <UiStat label="Process memory" :value="formatBytes(latestMemory)" icon="lucide:memory-stick" />
          </div>
        </UiSection>
        <UiSection title="Assistant">
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <UiStat label="Completions" :value="fmt(llm?.completions_total)" :hint="(llm?.errors ?? 0) > 0 ? `${llm?.errors} errors` : undefined" icon="lucide:sparkles" />
            <UiStat label="Input tokens" :value="fmt(llm?.input_tokens)" icon="lucide:arrow-down-to-line" />
            <UiStat label="Output tokens" :value="fmt(llm?.output_tokens)" icon="lucide:arrow-up-from-line" />
            <UiStat label="Cache tokens" :value="fmt((llm?.cache_read_tokens ?? 0) + (llm?.cache_write_tokens ?? 0))" :hint="llm?.cache_read_tokens ? `${fmt(llm.cache_read_tokens)} read` : undefined" icon="lucide:database" />
          </div>
        </UiSection>
        <UiSection title="Tools & MCP">
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <UiStat label="Tool runs" :value="fmt(toolCats?.total)" :hint="(toolCats?.errors ?? 0) > 0 ? `${toolCats?.errors} failed` : undefined" icon="lucide:wrench" />
            <UiStat label="Tools active" :value="fmt(toolCats?.active)" icon="lucide:activity" />
            <UiStat label="MCP calls" :value="fmt(mcp?.total)" :hint="(mcp?.errors ?? 0) > 0 ? `${mcp?.errors} failed` : undefined" icon="lucide:plug-zap" />
            <UiStat label="MCP servers" :value="fmt(mcp?.active)" icon="lucide:server" />
          </div>
        </UiSection>
        <UiSection v-if="providerRows.length" title="By provider">
          <UiCard :padded="false" class="overflow-hidden">
            <div class="overflow-x-auto">
              <table class="w-full min-w-[34rem] text-sm">
                <thead class="border-b border-line bg-surface-2 text-xs text-muted">
                  <tr>
                    <th class="px-4 py-2.5 text-left font-medium">Provider</th>
                    <th class="px-4 py-2.5 text-right font-medium">Calls</th>
                    <th class="px-4 py-2.5 text-right font-medium">Input</th>
                    <th class="px-4 py-2.5 text-right font-medium">Output</th>
                    <th class="px-4 py-2.5 text-right font-medium">Errors</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="[name, stats] in providerRows" :key="name" class="border-b border-line last:border-0">
                    <td class="px-4 py-2.5 font-medium">{{ name }}</td>
                    <td class="px-4 py-2.5 text-right tabular-nums">{{ fmt(stats.completions) }}</td>
                    <td class="px-4 py-2.5 text-right tabular-nums">{{ fmt(stats.input_tokens) }}</td>
                    <td class="px-4 py-2.5 text-right tabular-nums">{{ fmt(stats.output_tokens) }}</td>
                    <td :class="['px-4 py-2.5 text-right tabular-nums', (stats.errors ?? 0) > 0 && 'text-danger']">{{ fmt(stats.errors) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UiCard>
        </UiSection>
        <UiSection title="Prometheus" description="Scrape this endpoint from Grafana or any Prometheus server.">
          <div class="flex items-center gap-2 rounded-2xl border border-line bg-surface-2/70 p-3">
            <code class="min-w-0 flex-1 truncate font-mono text-[13px] text-fg">{{ metricUrl }}</code>
            <UiButton size="sm" icon="lucide:copy" @click="copyEndpoint">Copy</UiButton>
          </div>
        </UiSection>
      </template>
    </template>

    <template v-else-if="tab === 'charts'">
      <UiSegmented v-model="range" :options="RANGES.map((r) => ({ value: r.value, label: r.label }))" />
      <UiEmpty v-if="filtered.length < 2" icon="lucide:chart-line" title="Collecting data" text="Charts appear after a couple of metrics ticks." />
      <template v-else>
        <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <UiCard>
            <h3 class="mb-3 text-sm font-semibold text-fg">Token usage</h3>
            <AdvancedChart :series="tokens" :times="times" />
          </UiCard>
          <UiCard>
            <h3 class="mb-3 text-sm font-semibold text-fg">Requests & completions</h3>
            <AdvancedChart :series="requests" :times="times" />
          </UiCard>
          <UiCard v-if="providers.length">
            <h3 class="mb-3 text-sm font-semibold text-fg">Input tokens by provider</h3>
            <AdvancedChart :series="providers.map((p) => ({ label: p.name, color: p.color, values: p.input }))" :times="times" />
          </UiCard>
          <UiCard v-if="providers.length">
            <h3 class="mb-3 text-sm font-semibold text-fg">Output tokens by provider</h3>
            <AdvancedChart :series="providers.map((p) => ({ label: p.name, color: p.color, values: p.output }))" :times="times" />
          </UiCard>
          <UiCard>
            <h3 class="mb-3 text-sm font-semibold text-fg">Connections</h3>
            <AdvancedChart :series="connections" :times="times" />
          </UiCard>
          <UiCard>
            <h3 class="mb-3 text-sm font-semibold text-fg">Tool activity</h3>
            <AdvancedChart :series="tools" :times="times" />
          </UiCard>
          <UiCard>
            <h3 class="mb-3 text-sm font-semibold text-fg">Memory</h3>
            <AdvancedChart :series="memChart" :times="times" :format="memory" />
          </UiCard>
        </div>
      </template>
    </template>

    <template v-else>
      <UiSegmented v-model="insightDays" :options="[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]" />
      <div v-if="insightsLoading" class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <UiSkeleton v-for="i in 8" :key="i" class="h-20" />
      </div>
      <UiEmpty v-else-if="!insights || !insights.data_points" icon="lucide:lightbulb" title="No usage to summarize" text="Run a few conversations and check back." />
      <template v-else>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <UiStat label="Completions" :value="fmt(insights.completions)" />
          <UiStat label="Total tokens" :value="fmt(insights.total_tokens)" />
          <UiStat label="Input" :value="fmt(insights.input_tokens)" />
          <UiStat label="Output" :value="fmt(insights.output_tokens)" />
          <UiStat label="Per hour" :value="perHour" />
          <UiStat label="LLM errors" :value="fmt(insights.errors)" :trend="insightAlert(insights, 'errors') ? -1 : undefined" hint="in range" />
          <UiStat label="Tool runs" :value="fmt(insights.tool_executions)" />
          <UiStat label="Tool errors" :value="fmt(insights.tool_errors)" :trend="insightAlert(insights, 'tool_errors') ? -1 : undefined" hint="in range" />
        </div>
        <UiSection v-if="insightProviders.length" title="Usage by provider">
          <UiCard :padded="false" class="overflow-x-auto">
            <table class="w-full min-w-[34rem] text-sm">
              <thead class="border-b border-line bg-surface-2 text-xs text-muted">
                <tr>
                  <th class="px-4 py-2.5 text-left font-medium">Provider</th>
                  <th class="px-4 py-2.5 text-right font-medium">Calls</th>
                  <th class="px-4 py-2.5 text-right font-medium">Input</th>
                  <th class="px-4 py-2.5 text-right font-medium">Output</th>
                  <th class="px-4 py-2.5 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="[name, stats] in insightProviders" :key="name" class="border-b border-line last:border-0">
                  <td class="px-4 py-2.5 font-medium">{{ name }}</td>
                  <td class="px-4 py-2.5 text-right tabular-nums">{{ fmt(stats.completions) }}</td>
                  <td class="px-4 py-2.5 text-right tabular-nums">{{ fmt(stats.input_tokens) }}</td>
                  <td class="px-4 py-2.5 text-right tabular-nums">{{ fmt(stats.output_tokens) }}</td>
                  <td class="px-4 py-2.5 text-right font-medium tabular-nums">{{ fmt(stats.input_tokens + stats.output_tokens) }}</td>
                </tr>
              </tbody>
            </table>
          </UiCard>
        </UiSection>
        <p class="text-xs text-faint">Based on {{ fmt(insights.data_points) }} points over {{ insights.span_hours.toFixed(1) }} hours.</p>
      </template>
    </template>
  </UiPage>
</template>
