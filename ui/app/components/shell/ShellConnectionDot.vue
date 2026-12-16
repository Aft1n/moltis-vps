<script setup lang="ts">
const conn = useConnection()
const info = computed(() => ({
  connected: { cls: 'bg-success', label: 'Connected' },
  connecting: { cls: 'bg-warning animate-pulse', label: 'Connecting…' },
  reconnecting: { cls: 'bg-warning animate-pulse', label: 'Reconnecting…' },
  unauthorized: { cls: 'bg-danger', label: 'Signed out' },
  idle: { cls: 'bg-faint', label: 'Offline' },
}[conn.status]))
</script>

<template>
  <span class="relative inline-flex size-2" role="status" :aria-label="info.label" :title="info.label">
    <span :class="['size-2 rounded-pill ring-2 ring-bg', info.cls]" />
  </span>
</template>
