<script setup lang="ts">
withDefaults(defineProps<{ code: string; lang?: string; wrap?: boolean; maxHeight?: string }>(), { maxHeight: '24rem' })
</script>

<template>
  <div class="group relative overflow-hidden rounded-2xl border border-line bg-surface-2/80">
    <div class="flex h-9 items-center justify-between border-b border-line pr-1 pl-3.5">
      <span class="font-mono text-[11px] tracking-wide text-faint uppercase">{{ lang || 'text' }}</span>
      <UiCopy :value="code" label="Copy code" />
    </div>
    <pre :class="['scroll-y overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed text-fg', wrap ? 'break-words whitespace-pre-wrap' : 'whitespace-pre']" :style="{ maxHeight }"><code>{{ code }}</code></pre>
  </div>
</template>
