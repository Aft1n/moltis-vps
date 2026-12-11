<script setup lang="ts">
// Which MCP servers (connected apps) a crew member may use. Lists the servers configured on this Moltis,
// plus any saved name that is no longer configured, so nothing in the preset is silently dropped.
import { useTools } from '~/api/tools'

const mode = defineModel<'all' | 'allow' | 'deny'>('mode', { required: true })
const servers = defineModel<string[]>('servers', { required: true })
const { servers: configured, mcpLoading } = useTools()

const rows = computed(() => {
  const known = configured.value.map((s) => ({
    name: s.name,
    label: s.display_name || s.name,
    tools: s.tool_count,
    tone: s.enabled === false ? 'bg-faint' : s.state === 'running' ? 'bg-success' : s.state === 'dead' ? 'bg-danger' : s.state === 'connecting' ? 'bg-warning' : 'bg-faint',
    status: s.enabled === false ? 'disabled' : s.state || 'stopped',
    missing: false,
  }))
  const names = new Set(known.map((r) => r.name))
  const missing = servers.value.filter((n) => !names.has(n)).map((n) => ({ name: n, label: n, tools: undefined, tone: 'bg-danger', status: 'not configured', missing: true }))
  return [...known, ...missing]
})

function toggle(name: string, on: boolean) {
  servers.value = on ? [...servers.value, name] : servers.value.filter((n) => n !== name)
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <UiSegmented
      v-model="mode"
      size="sm"
      block
      label="Connected apps"
      :options="[{ value: 'all', label: 'All connected apps' }, { value: 'allow', label: 'Only these' }, { value: 'deny', label: 'All except' }]"
    />
    <div v-if="mcpLoading && !rows.length" class="flex flex-col gap-2"><UiSkeleton class="h-10" /><UiSkeleton class="h-10" /></div>
    <p v-else-if="!rows.length" class="rounded-xl border border-line bg-surface-2 p-3 text-[13px] text-muted">
      No apps connected yet.
      <NuxtLink to="/tools" class="font-medium text-accent hover:underline">Connect one in Tools</NuxtLink>
    </p>
    <ul v-else :class="['divide-y divide-line rounded-xl border border-line bg-surface-2 px-3', mode === 'all' && 'opacity-60']">
      <li v-for="r in rows" :key="r.name" class="py-1.5">
        <UiCheckbox
          :model-value="mode === 'all' || servers.includes(r.name) !== (mode === 'deny')"
          :disabled="mode === 'all'"
          @update:model-value="(on: boolean) => toggle(r.name, mode === 'deny' ? !on : on)"
        >
          <span class="flex min-w-0 items-center gap-2">
            <span :class="['size-2 shrink-0 rounded-pill', r.tone]" aria-hidden="true" />
            <span class="truncate">{{ r.label }}</span>
            <span class="shrink-0 text-xs text-faint">
              <template v-if="r.tools !== undefined">{{ r.tools }} tool{{ r.tools === 1 ? '' : 's' }} · </template>{{ r.status }}
            </span>
          </span>
        </UiCheckbox>
      </li>
    </ul>
    <p v-if="mode !== 'all'" class="text-xs text-faint">
      {{ mode === 'allow' ? 'Only checked apps are available to them.' : 'Unchecked apps are blocked for them.' }}
    </p>
  </div>
</template>
