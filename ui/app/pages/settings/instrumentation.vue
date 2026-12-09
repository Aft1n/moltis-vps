<script setup lang="ts">
import { useSettings } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { instrumentation, instrumentationLoading, instrumentationError, refreshInstrumentation, testInstrumentation } = useSettings()

onMounted(() => refreshInstrumentation())

const testing = ref(false)
async function testLangfuse() {
  testing.value = true
  try {
    const result = await testInstrumentation('langfuse')
    if (result.ok) toast.success('Langfuse reachable', 'Credentials were accepted.')
    else toast.error('Langfuse test failed', result.error)
  } catch (e) { toast.error("Couldn't test Langfuse", errMsg(e)) } finally { testing.value = false }
}

const CONTENT: Record<string, string> = { full: 'Full conversation', metadata_only: 'Metadata only', none: 'Nothing' }
const contentLabel = (mode: string) => CONTENT[mode] || mode
const deliveryLabel = (name: string) => name === 'langfuse' ? 'Langfuse traces' : name === 'langfuse-scores' ? 'Langfuse scores' : name === 'otlp' ? 'OpenTelemetry' : name === 'datadog' ? 'Datadog' : name

function formatTime(value?: string | null) {
  if (!value) return 'never'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}
const running = (name: string) => instrumentation.value?.backends.includes(name) === true
const skipped = (name: string) => instrumentation.value?.skipped.find((s) => s.name === name)?.reason
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <div v-if="instrumentationLoading && !instrumentation" class="flex flex-col gap-3"><UiSkeleton class="h-28" /><UiSkeleton class="h-40" /></div>
    <UiEmpty v-else-if="instrumentationError" icon="lucide:cloud-off" title="Couldn't load instrumentation" :text="instrumentationError">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshInstrumentation()">Try again</UiButton></template>
    </UiEmpty>

    <template v-else-if="instrumentation">
      <UiCard>
        <p class="text-[13px] leading-relaxed text-muted">
          Exports what each agent run did — LLM calls, tool calls, retrievals — to an external backend. Configure it under
          <code class="font-mono text-fg">[instrumentation]</code> in the config file, then restart. This page is read-only: it shows what's running and verifies connectivity.
        </p>
        <p v-if="!instrumentation.config.enabled" class="mt-2 text-[13px] text-warning">Instrumentation is off. Enabling it sends data about your conversations to a third party.</p>
      </UiCard>

      <UiSection title="Status" description="Runtime state of the exporter pipeline.">
        <UiCard>
          <div class="grid gap-3 sm:grid-cols-2">
            <UiStat label="Active" :value="instrumentation.active ? 'Yes' : 'No'" />
            <UiStat label="Environment" :value="instrumentation.config.environment || 'default'" />
            <UiStat label="Sample rate" :value="`${Math.round(instrumentation.config.sample_rate * 100)}%`" />
            <UiStat label="Queue capacity" :value="String(instrumentation.config.queue_capacity)" />
          </div>
          <div class="mt-4 flex flex-wrap items-center gap-2">
            <span class="text-[13px] text-faint">Backends:</span>
            <UiBadge v-if="!instrumentation.backends.length" tone="neutral">None running</UiBadge>
            <UiBadge v-for="b in instrumentation.backends" :key="b" tone="success" dot>{{ b }}</UiBadge>
          </div>
        </UiCard>
      </UiSection>

      <UiSection title="Delivery" description="What each exporter accepted, delivered, dropped and retried.">
        <UiCard :padded="false">
          <UiEmpty v-if="!instrumentation.delivery.length" icon="lucide:send" title="No exporters running" text="Delivery statistics appear once a backend starts." />
          <div v-else class="divide-y divide-line">
            <div v-for="stats in instrumentation.delivery" :key="stats.name" class="flex flex-col gap-1 px-4 py-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-sm font-medium text-fg">{{ deliveryLabel(stats.name) }}</span>
                <span class="text-[13px] text-muted">{{ stats.delivered }} delivered / {{ stats.accepted }} enqueued</span>
              </div>
              <p class="text-[12px] text-faint">{{ stats.dropped_queue_full }} queue drops · {{ stats.dropped_failed }} failed · {{ stats.retries }} retries</p>
              <p class="text-[12px] text-faint">
                Last success: {{ formatTime(stats.last_success_at) }}<span v-if="stats.last_error"> · Last error: {{ stats.last_error }} ({{ formatTime(stats.last_error_at) }})</span>
              </p>
            </div>
          </div>
        </UiCard>
      </UiSection>

      <UiSection title="Backends" description="Langfuse gets prompts and completions; APM backends get operational shape only.">
        <div class="grid gap-3">
          <UiCard>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="text-sm font-medium text-fg">Langfuse</p>
              <UiBadge :tone="running('langfuse') ? 'success' : instrumentation.config.langfuse.enabled ? 'danger' : 'neutral'" dot>{{ running('langfuse') ? 'Running' : instrumentation.config.langfuse.enabled ? 'Not running' : 'Off' }}</UiBadge>
            </div>
            <p class="mt-1 text-[13px] text-muted">Prompts, completions, sessions, inferred cost and reaction feedback.</p>
            <p v-if="skipped('langfuse')" class="mt-1 text-[13px] text-danger">Did not start: {{ skipped('langfuse') }}</p>
            <div class="mt-3 grid gap-2 text-[13px] text-muted">
              <p><span class="text-faint">Host:</span> <code class="font-mono">{{ instrumentation.config.langfuse.host || 'not set' }}</code></p>
              <p><span class="text-faint">Secret key:</span> {{ instrumentation.config.langfuse.secret_key_set ? 'configured' : 'not set' }}</p>
              <p><span class="text-faint">Captures:</span> {{ [instrumentation.config.langfuse.capture_input ? 'input' : '', instrumentation.config.langfuse.capture_output ? 'output' : '', instrumentation.config.langfuse.capture_tool_io ? 'tool I/O' : ''].filter(Boolean).join(', ') || 'structure only' }}</p>
            </div>
            <div class="mt-3"><UiButton size="sm" icon="lucide:plug-zap" :disabled="!instrumentation.config.langfuse.enabled" :loading="testing" @click="testLangfuse">Test connection</UiButton></div>
          </UiCard>

          <UiCard>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="text-sm font-medium text-fg">OpenTelemetry</p>
              <UiBadge :tone="running('otlp') ? 'success' : instrumentation.config.otlp.enabled ? 'danger' : 'neutral'" dot>{{ running('otlp') ? 'Running' : instrumentation.config.otlp.enabled ? 'Not running' : 'Off' }}</UiBadge>
            </div>
            <p class="mt-1 text-[13px] text-muted">Operational traces over OTLP for Grafana, Honeycomb or a collector.</p>
            <p v-if="skipped('otlp')" class="mt-1 text-[13px] text-danger">Did not start: {{ skipped('otlp') }}</p>
            <div class="mt-3 grid gap-2 text-[13px] text-muted">
              <p><span class="text-faint">Endpoint:</span> <code class="font-mono">{{ instrumentation.config.otlp.endpoint || 'not set' }}</code></p>
              <p><span class="text-faint">Sends:</span> {{ contentLabel(instrumentation.config.otlp.content) }}</p>
              <p><span class="text-faint">End-user id:</span> {{ instrumentation.config.otlp.emit_user_id ? 'included' : 'omitted' }}</p>
            </div>
          </UiCard>

          <UiCard>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="text-sm font-medium text-fg">Datadog</p>
              <UiBadge :tone="running('datadog') ? 'success' : instrumentation.config.datadog.enabled ? 'danger' : 'neutral'" dot>{{ running('datadog') ? 'Running' : instrumentation.config.datadog.enabled ? 'Not running' : 'Off' }}</UiBadge>
            </div>
            <p class="mt-1 text-[13px] text-muted">APM through the Datadog Agent's OTLP intake; tags are omitted to avoid cardinality billing.</p>
            <p v-if="skipped('datadog')" class="mt-1 text-[13px] text-danger">Did not start: {{ skipped('datadog') }}</p>
            <div class="mt-3 grid gap-2 text-[13px] text-muted">
              <p><span class="text-faint">Endpoint:</span> <code class="font-mono">{{ instrumentation.config.datadog.endpoint || 'not set' }}</code></p>
              <p><span class="text-faint">Service:</span> <code class="font-mono">{{ instrumentation.config.datadog.service }}</code></p>
              <p><span class="text-faint">Sends:</span> {{ contentLabel(instrumentation.config.datadog.content) }}</p>
            </div>
          </UiCard>
        </div>
      </UiSection>
    </template>
  </div>
</template>
