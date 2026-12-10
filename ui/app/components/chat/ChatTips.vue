<script setup lang="ts">
// A single rotating tip under the composer: shows for 5s, then hides itself. The next tip in the
// rotation appears the next time it's shown (new page, or the ? button), so it never nags.
import { SHORTCUTS, shortcutLabel } from '~/composables/useShortcuts'

interface Tip { icon: string; text: string }
const tips = computed<Tip[]>(() => [
  { icon: 'lucide:command', text: `${shortcutLabel(SHORTCUTS.newChat)} new chat · ${shortcutLabel(SHORTCUTS.search)} search chats` },
  { icon: 'lucide:navigation', text: `${shortcutLabel('mod+enter')} steers: stops the current reply and sends yours instead` },
  { icon: 'lucide:image-plus', text: 'Drag, paste or attach an image and I can look at it' },
  { icon: 'lucide:layers', text: 'Several tool steps fold into one card; click it to expand each step' },
  { icon: 'lucide:mic', text: 'Tap the mic and talk; I transcribe it and answer' },
  { icon: 'lucide:brain', text: 'Say "remember …" and it lands in Memory' },
  { icon: 'lucide:alarm-clock', text: 'Routines wake me on a schedule: briefings, reminders, checks' },
  { icon: 'lucide:cpu', text: 'The chip in the composer switches models per chat' },
])

const SHOWN_MS = 5000
const KEY = 'moltis-tip-index'
const index = ref(0)
const visible = ref(false)
let hideTimer: ReturnType<typeof setTimeout> | null = null

const current = computed(() => tips.value[index.value % tips.value.length]!)

function show() {
  if (hideTimer) clearTimeout(hideTimer)
  visible.value = true
  hideTimer = setTimeout(() => {
    visible.value = false
    index.value = (index.value + 1) % tips.value.length
    try { localStorage.setItem(KEY, String(index.value)) } catch { /* private mode */ }
  }, SHOWN_MS)
}

onMounted(() => {
  let saved = 0
  try { saved = Number(localStorage.getItem(KEY)) || 0 } catch { /* private mode */ }
  index.value = saved % tips.value.length
  show()
})
onScopeDispose(() => { if (hideTimer) clearTimeout(hideTimer) })
</script>

<template>
  <div class="relative flex min-h-7 items-center justify-center">
    <Transition name="rise">
      <p v-if="visible" class="flex items-center gap-2 text-center text-[12px] text-faint" role="status" aria-live="polite">
        <Icon :name="current.icon" class="size-3.5 text-muted" aria-hidden="true" />
        <span class="max-w-[52ch]">{{ current.text }}</span>
      </p>
    </Transition>
    <UiIconButton
      v-if="!visible"
      icon="lucide:lightbulb"
      label="Show a tip"
      size="sm"
      class="opacity-50 transition-opacity hover:opacity-100"
      @click="show"
    />
  </div>
</template>
