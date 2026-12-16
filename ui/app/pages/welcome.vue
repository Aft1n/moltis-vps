<script setup lang="ts">
import { carryPromptQuery } from '~/utils/chatAction'

definePageMeta({ layout: 'blank' })
useHead({ title: 'Welcome' })

const conn = useConnection()
const route = useRoute()
const push = usePush()
const install = useInstall()
const toast = useToast()
const done = useLocalStorage('moltis-tour-done', false)
const name = computed(() => conn.identity.name || 'Moltis')

type OrbState = 'idle' | 'thinking' | 'speaking' | 'listening'
interface Slide { orb: OrbState; hue: number; kicker: string; title: string; text: string; chips?: { icon: string; label: string }[] }
const slides = computed<Slide[]>(() => [
  { orb: 'speaking', hue: 0, kicker: 'Hello', title: `I'm ${name.value}.`, text: 'Your own assistant, running on your own server. Ask me anything, big or small.' },
  { orb: 'listening', hue: 18, kicker: 'Just talk', title: 'Type, talk or show me.', text: 'Hold the mic to speak, drop in photos or files, paste a screenshot. I read images too.', chips: [{ icon: 'lucide:mic', label: 'Voice' }, { icon: 'lucide:camera', label: 'Photos' }, { icon: 'lucide:paperclip', label: 'Files' }] },
  { orb: 'thinking', hue: -24, kicker: 'Your crew', title: 'A whole crew, one chat.', text: 'Create specialised helpers with their own personality, skills and tools: a researcher, a writer, a coach.', chips: [{ icon: 'lucide:microscope', label: 'Researcher' }, { icon: 'lucide:pen-line', label: 'Writer' }, { icon: 'lucide:heart-handshake', label: 'Coach' }] },
  { orb: 'idle', hue: 40, kicker: 'While you sleep', title: 'I remember and I follow up.', text: 'Routines run on a schedule, memory keeps what matters, channels let you reach me from Telegram, Discord and more.', chips: [{ icon: 'lucide:alarm-clock', label: 'Routines' }, { icon: 'lucide:brain', label: 'Memory' }, { icon: 'lucide:message-square', label: 'Channels' }] },
  { orb: 'speaking', hue: 0, kicker: 'Make it yours', title: 'Stay in the loop.', text: 'Get a nudge when a long reply is ready, and keep me one tap away.' },
])
const i = ref(0)
const dir = ref(1)
const slide = computed(() => slides.value[i.value]!)
const last = computed(() => i.value === slides.value.length - 1)

function go(n: number) {
  if (n < 0 || n >= slides.value.length) return
  dir.value = n > i.value ? 1 : -1
  i.value = n
}
async function finish() {
  done.value = true
  await navigateTo({ path: '/', query: carryPromptQuery(route.query) }, { replace: true })
}
async function enablePush() {
  try {
    await push.enable()
    toast.success("Notifications on", "I'll ping you when replies land.")
  } catch (e) {
    toast.error('Notifications are off', (e as Error).message)
  }
}

onKeyStroke('ArrowRight', () => go(i.value + 1))
onKeyStroke('ArrowLeft', () => go(i.value - 1))

const stage = useTemplateRef<HTMLElement>('stage')
const { direction, isSwiping } = useSwipe(stage, { threshold: 40 })
watch(isSwiping, (s) => {
  if (s) return
  if (direction.value === 'left') go(i.value + 1)
  else if (direction.value === 'right') go(i.value - 1)
})
</script>

<template>
  <div class="flex min-h-full flex-col px-5 pt-4 pb-6">
    <div class="flex items-center justify-end">
      <UiButton v-if="!last" variant="ghost" size="sm" @click="finish">Skip</UiButton>
    </div>
    <div ref="stage" class="mx-auto flex w-full max-w-md flex-1 touch-pan-y flex-col justify-center select-none">
      <div class="mb-8 flex justify-center">
        <UiOrb :state="slide.orb" :hue="slide.hue" :size="200" :level="slide.orb === 'listening' ? 0.4 : 0.25" />
      </div>
      <Transition :name="dir > 0 ? 'slide-next' : 'slide-prev'" mode="out-in">
        <section :key="i" class="flex flex-col gap-3" aria-live="polite">
          <span class="text-[13px] font-medium text-accent">{{ slide.kicker }}</span>
          <h1 class="text-[2.1rem] leading-[1.08] font-semibold tracking-[-0.03em] text-fg">{{ slide.title }}</h1>
          <p class="text-[16px] leading-relaxed text-muted">{{ slide.text }}</p>
          <div v-if="slide.chips" class="mt-2 flex flex-wrap gap-2">
            <span
              v-for="c in slide.chips"
              :key="c.label"
              class="inline-flex items-center gap-1.5 rounded-pill bg-surface-2 px-3 py-1.5 text-[13px] text-muted"
            ><Icon :name="c.icon" class="size-4 shrink-0" aria-hidden="true" />{{ c.label }}</span>
          </div>
          <div v-if="last" class="mt-4 flex flex-col gap-2.5">
            <div v-if="push.needsInstall.value" class="rounded-2xl border border-line bg-surface p-3.5 text-[13px] leading-relaxed text-muted">
              Safari only allows notifications for an installed app: use <strong class="text-fg">File → Add to Dock</strong> (macOS) or Share → Add to Home Screen (iOS), open Moltis from there, then turn them on in Settings → Notifications.
            </div>
            <div v-else-if="push.supported" class="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3.5">
              <Icon name="lucide:bell-ring" class="size-5 shrink-0 text-accent" aria-hidden="true" />
              <span class="min-w-0 flex-1 text-[15px] text-fg">Notifications</span>
              <UiBadge v-if="push.subscribed.value" tone="success" icon="lucide:check">On</UiBadge>
              <UiButton v-else-if="!push.needsInstall.value" size="sm" :loading="push.busy.value" @click="enablePush">Turn on</UiButton>
              <UiBadge v-else tone="warning">Add to Dock first</UiBadge>
            </div>
            <div v-if="install.canInstall.value" class="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3.5">
              <Icon name="lucide:smartphone" class="size-5 shrink-0 text-accent" aria-hidden="true" />
              <span class="min-w-0 flex-1 text-[15px] text-fg">
                Add to home screen
                <span v-if="install.isIOS.value" class="block text-[13px] text-muted">Share → “Add to Home Screen”</span>
              </span>
              <UiButton v-if="!install.isIOS.value" size="sm" @click="install.install()">Install</UiButton>
            </div>
          </div>
        </section>
      </Transition>
    </div>
    <div class="mx-auto flex w-full max-w-md items-center justify-between gap-4 pt-6">
      <div class="flex gap-1.5" role="tablist" aria-label="Tour steps">
        <button
          v-for="(_, n) in slides"
          :key="n"
          type="button"
          role="tab"
          :aria-selected="n === i"
          :aria-label="`Step ${n + 1}`"
          class="press grid h-11 place-items-center"
          @click="go(n)"
        >
          <span :class="['block h-2 rounded-pill transition-colors duration-[var(--dur-quick)] ease-[var(--ease-standard)]', n === i ? 'w-7 bg-accent' : 'w-2 bg-line-strong']" />
        </button>
      </div>
      <UiButton v-if="!last" variant="solid" size="lg" icon-right="lucide:arrow-right" @click="go(i + 1)">Next</UiButton>
      <UiButton v-else variant="solid" size="lg" icon-right="lucide:message-circle" @click="finish">Start chatting</UiButton>
    </div>
  </div>
</template>

<style scoped>
.slide-next-enter-active, .slide-prev-enter-active { transition: opacity 0.3s var(--ease-out), transform 0.55s var(--ease-spring); }
.slide-next-leave-active, .slide-prev-leave-active { transition: opacity 0.15s var(--ease-out), transform 0.2s var(--ease-out); }
.slide-next-enter-from { opacity: 0; transform: translateX(32px); }
.slide-next-leave-to { opacity: 0; transform: translateX(-24px); }
.slide-prev-enter-from { opacity: 0; transform: translateX(-32px); }
.slide-prev-leave-to { opacity: 0; transform: translateX(24px); }
</style>
