<script setup lang="ts">
import { useSkills } from '~/api/skills'
import { useTools } from '~/api/tools'
import { useChannels } from '~/api/channels'

useHead({ title: 'Plugins & add-ons' })

type Tone = 'success' | 'neutral' | 'danger' | 'warning'
interface Badge { text: string; tone: Tone }
interface Card { to: string; icon: string; title: string; blurb: string; badges: Badge[]; action: string }

const { skills, loading: skillsLoading, error: skillsError, refresh: refreshSkills } = useSkills()
const {
  servers, accounts, datasets, mcpLoading, mcpError, connectorsLoading, connectorsError,
  refreshMcp, refreshConnectors,
} = useTools()
const { channels, loading: channelsLoading, error: channelsError, refresh: refreshChannels } = useChannels()

onMounted(() => {
  if (!skills.value.length) refreshSkills()
  if (!servers.value.length) refreshMcp()
  if (!accounts.value.length) refreshConnectors()
  if (!channels.value.length) refreshChannels()
})

const unavailable = (err: string | null | undefined, loading: boolean, empty: boolean): Badge[] => {
  if (err) return [{ text: 'Unavailable', tone: 'danger' }]
  if (loading && empty) return [{ text: 'Loading…', tone: 'neutral' }]
  return []
}

const skillBadges = computed<Badge[]>(() => {
  if (skillsError.value) return [{ text: 'Unavailable', tone: 'danger' }]
  if (skillsLoading.value && !skills.value.length) return [{ text: 'Loading…', tone: 'neutral' }]
  const enabled = skills.value.filter((s) => s.enabled).length
  return [
    { text: `${skills.value.length} installed`, tone: 'neutral' },
    { text: `${enabled} enabled`, tone: enabled ? 'success' : 'warning' },
  ]
})

const mcpBadges = computed<Badge[]>(() => {
  const fallback = unavailable(mcpError.value, mcpLoading.value, !servers.value.length)
  if (fallback.length) return fallback
  const running = servers.value.filter((s) => s.state === 'running').length
  const failing = servers.value.filter((s) => s.state === 'dead' || s.auth_state === 'failed').length
  return [
    { text: `${running} running`, tone: running ? 'success' : 'neutral' },
    { text: `${servers.value.length} configured`, tone: 'neutral' },
    ...(failing ? [{ text: `${failing} failing`, tone: 'danger' as Tone }] : []),
  ]
})

const connectorBadges = computed<Badge[]>(() => {
  const fallback = unavailable(connectorsError.value, connectorsLoading.value, !accounts.value.length)
  if (fallback.length) return fallback
  return [
    { text: `${accounts.value.length} account${accounts.value.length === 1 ? '' : 's'}`, tone: accounts.value.length ? 'success' : 'neutral' },
    { text: `${datasets.value.length} dataset${datasets.value.length === 1 ? '' : 's'}`, tone: 'neutral' },
  ]
})

const channelBadges = computed<Badge[]>(() => {
  const fallback = unavailable(channelsError.value, channelsLoading.value, !channels.value.length)
  if (fallback.length) return fallback
  const connected = channels.value.filter((c) => c.status === 'connected').length
  return [
    { text: `${connected} connected`, tone: connected ? 'success' : 'neutral' },
    { text: `${channels.value.length} configured`, tone: 'neutral' },
  ]
})

const cards = computed<Card[]>(() => [
  {
    to: '/skills',
    icon: 'lucide:sparkles',
    title: 'Skills',
    blurb: 'Procedural knowledge the assistant loads on demand: bundled packs, repositories and personal skills.',
    badges: skillBadges.value,
    action: 'Manage skills',
  },
  {
    to: '/tools',
    icon: 'lucide:blocks',
    title: 'MCP servers',
    blurb: 'Model Context Protocol servers that add external tools over stdio, SSE or HTTP.',
    badges: mcpBadges.value,
    action: 'Manage servers',
  },
  {
    to: '/tools',
    icon: 'lucide:cable',
    title: 'Connectors',
    blurb: 'Calendar, Gmail, Himalaya email and channel history feeding datasets the assistant can query.',
    badges: connectorBadges.value,
    action: 'Manage connectors',
  },
  {
    to: '/channels',
    icon: 'lucide:messages-square',
    title: 'Channels',
    blurb: 'Slack, Discord, Matrix, Teams and WhatsApp accounts the assistant can answer in.',
    badges: channelBadges.value,
    action: 'Manage channels',
  },
])

const automation: Card[] = [
  {
    to: '/advanced/hooks',
    icon: 'lucide:webhook',
    title: 'Hooks',
    blurb: 'Shell commands run on lifecycle events: before and after tool calls, prompts and messages.',
    badges: [],
    action: 'Open hooks',
  },
  {
    to: '/advanced/webhooks',
    icon: 'lucide:send',
    title: 'Webhooks',
    blurb: 'HTTP endpoints notified when events happen, with delivery history and retries.',
    badges: [],
    action: 'Open webhooks',
  },
]
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <UiCard>
      <p class="text-[13px] leading-relaxed text-muted">
        One place to see what is installed and whether it is working. Each add-on keeps its own management page;
        these cards show live counts only.
      </p>
    </UiCard>

    <UiSection title="Installed add-ons" description="Skills, external tools, data sources and messaging.">
      <div class="grid gap-3 sm:grid-cols-2">
        <NuxtLink v-for="card in cards" :key="card.title" :to="card.to" class="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <UiCard interactive>
            <div class="flex items-start gap-3">
              <span class="hidden size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent sm:grid" aria-hidden="true">
                <Icon :name="card.icon" class="size-5" />
              </span>
              <div class="min-w-0 flex-1">
                <h3 class="text-[15px] font-semibold text-fg">{{ card.title }}</h3>
                <p class="mt-1 text-[13px] leading-snug text-muted">{{ card.blurb }}</p>
              </div>
            </div>
            <div class="mt-3 flex flex-wrap items-center gap-1.5">
              <UiBadge v-for="badge in card.badges" :key="badge.text" :tone="badge.tone" dot>{{ badge.text }}</UiBadge>
              <span class="ml-auto inline-flex items-center gap-1 text-[13px] font-medium text-accent">
                {{ card.action }}<Icon name="lucide:arrow-right" class="size-3.5" aria-hidden="true" />
              </span>
            </div>
          </UiCard>
        </NuxtLink>
      </div>
    </UiSection>

    <UiSection title="Automation" description="React to what the assistant does.">
      <div class="grid gap-3 sm:grid-cols-2">
        <NuxtLink v-for="card in automation" :key="card.title" :to="card.to" class="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <UiCard interactive>
            <div class="flex items-start gap-3">
              <span class="hidden size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent sm:grid" aria-hidden="true">
                <Icon :name="card.icon" class="size-5" />
              </span>
              <div class="min-w-0 flex-1">
                <h3 class="text-[15px] font-semibold text-fg">{{ card.title }}</h3>
                <p class="mt-1 text-[13px] leading-snug text-muted">{{ card.blurb }}</p>
              </div>
            </div>
            <p class="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-accent">
              {{ card.action }}<Icon name="lucide:arrow-right" class="size-3.5" aria-hidden="true" />
            </p>
          </UiCard>
        </NuxtLink>
      </div>
    </UiSection>
  </div>
</template>
