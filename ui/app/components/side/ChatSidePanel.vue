<script setup lang="ts">
// The Arena: a dense side panel showing what the agent is doing (tools, browser) plus a
// place for quick side questions. Everything it shows comes from the chat timeline.
import type { ChatMessage } from '~/api/chat'
import { deriveActivity, type ActivityStatus, type BrowserElement } from '~/utils/activity'

const props = defineProps<{
  messages: ChatMessage[]
  sessionKey: string
  status: { replying: boolean; thinking: boolean }
  initialTab?: 'activity' | 'ask'
  initialQuestion?: string
}>()
const emit = defineEmits<{
  action: [text: string]
  image: [url: string, all: { url: string; name?: string }[]]
  close: []
}>()

const tab = ref<string>(props.initialTab ?? 'activity')
watch(() => props.initialTab, (v) => { if (v) tab.value = v })
const activity = computed(() => deriveActivity(props.messages))
const pastSteps = computed(() => {
  const now = activity.value.current
  return now ? activity.value.steps.filter((s) => s.id !== now.id) : activity.value.steps
})
const latest = computed(() => activity.value.screenshots[0] ?? null)
const hasActivity = computed(() => activity.value.steps.length > 0 || activity.value.screenshots.length > 0)

const orbState = computed(() => (props.status.thinking ? 'thinking' : props.status.replying ? 'speaking' : 'idle'))
const statusLabel = computed(() => (props.status.thinking ? 'Thinking' : props.status.replying ? 'Working' : 'Idle'))

function iconFor(status: ActivityStatus): string {
  return { running: 'lucide:loader-circle', ok: 'lucide:check', error: 'lucide:circle-x', rejected: 'lucide:ban' }[status]
}
function toneFor(status: ActivityStatus): string {
  return { running: 'text-accent', ok: 'text-success', error: 'text-danger', rejected: 'text-warning' }[status]
}

const allShots = computed(() => activity.value.screenshots.map((s) => ({ url: s.url, name: s.title })))
function openImage(url: string) {
  emit('image', url, allShots.value)
}
function openLatest() {
  const shot = latest.value
  if (shot) openImage(shot.url)
}
function askScreenshot() {
  emit('action', 'Use the browser: take a screenshot of the current page and show it.')
}
function askClick(el: BrowserElement) {
  const text = el.text || el.placeholder || ''
  emit('action', `Use the browser: click element ${el.ref}${text ? ` (${text})` : ''}.`)
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-surface/40">
    <header class="flex items-center gap-2.5 border-b border-line px-3 py-2.5">
      <UiOrb :state="orbState" :size="34" />
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">
          <h2 class="text-[15px] font-semibold tracking-tight text-fg">Arena</h2>
          <UiBadge :tone="status.thinking || status.replying ? 'accent' : 'neutral'" dot>{{ statusLabel }}</UiBadge>
        </div>
        <p class="truncate text-xs text-faint">{{ activity.current?.label || 'What the agent is doing' }}</p>
      </div>
      <UiIconButton icon="lucide:x" label="Close Arena" size="sm" @click="emit('close')" />
    </header>

    <UiTabs
      v-model="tab"
      class="px-2"
      :tabs="[
        { value: 'activity', label: 'Activity', icon: 'lucide:radar', count: activity.steps.length || undefined },
        { value: 'ask', label: 'Ask', icon: 'lucide:message-circle-question' },
      ]"
    />

    <div v-if="tab === 'activity'" class="scroll-y min-h-0 flex-1">
      <div v-if="hasActivity" class="flex flex-col gap-3 px-3 py-3">
        <UiCard v-if="activity.current" :padded="false" class="border-accent/40 bg-accent-soft/40">
          <div class="flex items-center gap-3 px-3 py-2.5">
            <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <UiSpinner :size="17" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-[10.5px] font-semibold tracking-wider text-accent uppercase">Now</p>
              <p class="truncate text-sm font-semibold text-fg">{{ activity.current.label }}</p>
              <p class="truncate font-mono text-[11.5px] text-faint">{{ activity.current.name }}</p>
            </div>
          </div>
        </UiCard>

        <div v-if="pastSteps.length" class="flex flex-col gap-1.5">
          <div class="flex items-center justify-between px-1">
            <h3 class="text-[10.5px] font-semibold tracking-wider text-faint uppercase">Recent</h3>
            <span class="text-[11px] tabular-nums text-faint">{{ pastSteps.length }} steps</span>
          </div>
          <UiCard :padded="false" class="divide-y divide-line overflow-hidden">
            <div v-for="s in pastSteps" :key="s.id" class="flex min-h-11 items-center gap-2.5 px-3 py-2">
              <span class="grid size-6 shrink-0 place-items-center">
                <UiSpinner v-if="s.status === 'running'" :size="13" />
                <Icon v-else :name="iconFor(s.status)" :class="['size-4', toneFor(s.status)]" aria-hidden="true" />
              </span>
              <span class="min-w-0 flex-1 truncate text-[13px] text-fg">{{ s.label }}</span>
              <span class="max-w-24 shrink-0 truncate font-mono text-[11px] text-faint">{{ s.toolName }}</span>
            </div>
          </UiCard>
        </div>

        <section class="flex flex-col gap-2">
          <h3 class="px-1 text-[10.5px] font-semibold tracking-wider text-faint uppercase">Browser</h3>

          <div v-if="latest" class="overflow-hidden rounded-2xl border border-line bg-surface-2">
            <img
              :src="latest?.url ?? ''"
              :alt="latest?.title || 'Browser screenshot'"
              class="block max-h-64 w-full bg-surface-3 object-cover"
              loading="lazy"
              decoding="async"
            >
            <div class="flex items-center gap-2 border-t border-line px-2.5 py-2">
              <span class="min-w-0 flex-1 truncate text-xs text-faint">{{ latest?.title || 'Latest screenshot' }}</span>
              <UiButton size="sm" variant="soft" icon="lucide:maximize-2" @click="openLatest">Open</UiButton>
            </div>
          </div>
          <p v-else class="rounded-xl border border-dashed border-line px-3 py-4 text-center text-xs text-faint">
            No screenshot yet — ask the agent for one.
          </p>

          <div v-if="activity.screenshots.length > 1" class="grid grid-cols-3 gap-1.5">
            <button
              v-for="s in activity.screenshots.slice(1)"
              :key="s.url"
              type="button"
              class="press overflow-hidden rounded-xl border border-line bg-surface-3"
              :aria-label="s.title || 'Open screenshot'"
              @click="openImage(s.url)"
            >
              <img :src="s.url" :alt="s.title || 'Screenshot'" class="h-16 w-full object-cover" loading="lazy" decoding="async">
            </button>
          </div>

          <UiButton block size="sm" variant="soft" icon="lucide:camera" @click="askScreenshot">Ask for screenshot</UiButton>

          <template v-if="activity.browser?.elements.length">
            <div class="flex items-baseline justify-between gap-2 px-1">
              <h4 class="text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                Page elements · {{ activity.browser.elements.length }}
              </h4>
              <span class="text-[10.5px] text-faint">Tells the agent, not the page</span>
            </div>
            <div class="scroll-y grid max-h-56 grid-cols-2 gap-1.5">
              <button
                v-for="el in activity.browser.elements"
                :key="el.ref"
                type="button"
                class="press flex min-w-0 flex-col gap-0.5 rounded-xl border border-line bg-surface-2/60 px-2 py-1.5 text-left transition-colors hover:border-line-strong hover:bg-surface-3"
                @click="askClick(el)"
              >
                <span class="flex min-w-0 items-center gap-1.5">
                  <span class="shrink-0 rounded-md bg-surface-3 px-1 font-mono text-[10.5px] text-accent">#{{ el.ref }}</span>
                  <span class="truncate text-[10.5px] text-faint">{{ el.tag || 'element' }}</span>
                </span>
                <span class="truncate text-[12.5px] text-fg">{{ el.text || el.placeholder || '…' }}</span>
              </button>
            </div>
          </template>
        </section>
      </div>

      <UiEmpty
        v-else
        compact
        icon="lucide:radar"
        title="Nothing running"
        text="This fills up as the agent works: commands, browsing, screenshots and the page elements it can click."
      >
        <template #action>
          <UiButton size="sm" variant="soft" icon="lucide:camera" @click="askScreenshot">Ask for a screenshot</UiButton>
        </template>
      </UiEmpty>
    </div>

    <div v-else class="flex min-h-0 flex-1 flex-col px-3 pt-3 pb-3">
      <SideBtwBox :initial-question="initialQuestion" :session-key="sessionKey" />
    </div>
  </div>
</template>
