<script setup lang="ts">
const areas = [
  { to: '/advanced/logs', label: 'Logs', icon: 'lucide:scroll-text', hint: 'Watch the server think out loud, live.', tone: 'text-accent' },
  { to: '/advanced/usage', label: 'Usage', icon: 'lucide:chart-line', hint: 'Tokens, requests, tools and memory over time.', tone: 'text-success' },
  { to: '/advanced/hooks', label: 'Hooks', icon: 'lucide:webhook', hint: 'Scripts that react to lifecycle events.', tone: 'text-warning' },
  { to: '/advanced/webhooks', label: 'Webhooks', icon: 'lucide:radio-tower', hint: 'Let GitHub, Stripe and others talk to your assistant.', tone: 'text-info' },
  { to: '/advanced/nodes', label: 'Nodes', icon: 'lucide:network', hint: 'Pair remote machines and watch their telemetry.', tone: 'text-accent' },
  { to: '/advanced/network', label: 'Network', icon: 'lucide:shield-check', hint: 'Every outbound request your assistant makes.', tone: 'text-success' },
  { to: '/advanced/sandbox', label: 'Sandboxes', icon: 'lucide:box', hint: 'Container images, running boxes and disk use.', tone: 'text-warning' },
  { to: '/advanced/terminal', label: 'Terminal', icon: 'lucide:square-terminal', hint: 'A real shell on the host, from your browser.', tone: 'text-info' },
]
</script>

<template>
  <UiPage title="Advanced" subtitle="The knobs, wires and logs behind your assistant." icon="lucide:wrench" wide>
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <NuxtLink v-for="(a, i) in areas" :key="a.to" :to="a.to" class="group block animate-fade-up" :style="{ animationDelay: `${i * 40}ms` }">
        <UiCard interactive class="flex h-full items-start gap-4">
          <span class="grid size-11 shrink-0 place-items-center rounded-2xl bg-surface-2 ring-1 ring-line">
            <Icon :name="a.icon" :class="['size-5', a.tone]" aria-hidden="true" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="flex items-center gap-1 text-[15px] font-semibold text-fg">{{ a.label }}
              <Icon name="lucide:chevron-right" class="size-4 text-faint transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </span>
            <span class="mt-1 block text-[13px] leading-snug text-muted">{{ a.hint }}</span>
          </span>
        </UiCard>
      </NuxtLink>
    </div>
  </UiPage>
</template>
