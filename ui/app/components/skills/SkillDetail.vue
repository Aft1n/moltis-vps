<script setup lang="ts">
import { shortSha, type SkillDetail } from '~/api/skills'

const props = defineProps<{ detail: SkillDetail; source?: string }>()

const meta = computed(() => {
  const d = props.detail
  const bits: string[] = []
  if (d.author) bits.push(`by ${d.author}`)
  if (d.version) bits.push(`v${d.version}`)
  if (d.commit_sha) bits.push(`commit ${shortSha(d.commit_sha)}`)
  if (d.license) bits.push(d.license)
  return bits
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center gap-2">
      <UiBadge :tone="detail.enabled ? 'success' : 'neutral'" :dot="detail.enabled">{{ detail.enabled ? 'Enabled' : 'Not installed' }}</UiBadge>
      <UiBadge v-if="source || detail.source" tone="neutral">{{ source || detail.source }}</UiBadge>
      <UiBadge v-if="detail.category" tone="accent">{{ detail.category }}</UiBadge>
      <UiBadge v-if="detail.trusted" tone="success" icon="lucide:shield-check">Trusted</UiBadge>
      <UiBadge v-if="detail.quarantined" tone="warning" icon="lucide:shield-alert">Quarantined</UiBadge>
      <UiBadge v-if="detail.drifted" tone="warning" icon="lucide:git-compare">Changed upstream</UiBadge>
      <UiBadge v-if="detail.protected" tone="info" icon="lucide:lock">Protected</UiBadge>
    </div>

    <p v-if="detail.description" class="text-[15px] leading-relaxed text-muted">{{ detail.description }}</p>

    <div v-if="meta.length || detail.homepage" class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-faint">
      <span v-for="m in meta" :key="m" class="inline-flex items-center gap-1">
        <Icon name="lucide:info" class="size-3.5" aria-hidden="true" />{{ m }}
      </span>
      <a v-if="detail.homepage" :href="detail.homepage" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-accent hover:underline">
        <Icon name="lucide:external-link" class="size-3.5" aria-hidden="true" />{{ detail.homepage.replace(/^https?:\/\//, '') }}
      </a>
    </div>

    <div v-if="detail.quarantine_reason" class="rounded-xl border border-warning/40 bg-warning-soft px-3 py-2 text-[13px] text-warning">
      {{ detail.quarantine_reason }}
    </div>

    <div v-if="detail.missing_bins?.length" class="rounded-xl border border-line bg-surface-2 px-3 py-2 text-[13px] text-muted">
      <span class="font-medium text-fg">Needs these commands: </span>
      <span class="font-mono text-warning">{{ detail.missing_bins.join(', ') }}</span>
    </div>

    <div v-if="detail.provenance?.original_source" class="text-[13px] text-faint">
      Originally from <span class="font-mono text-muted">{{ detail.provenance.original_source }}</span>
      <span v-if="detail.provenance.original_commit_sha"> · {{ shortSha(detail.provenance.original_commit_sha) }}</span>
    </div>

    <div v-if="detail.body" class="flex flex-col gap-2">
      <span class="text-[11px] font-medium tracking-wide text-faint uppercase">SKILL.md source</span>
      <UiCode :code="detail.body" lang="markdown" wrap max-height="24rem" />
    </div>
    <UiEmpty v-else compact icon="lucide:file-question" title="No SKILL.md preview" text="This skill doesn't expose its source file." />
  </div>
</template>
