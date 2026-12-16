<script setup lang="ts">
import { SAMPLES, SAMPLE_HTML } from '~/utils/genui-samples'
import { blocksMedia, mediaList, type Media } from '~/utils/media'
import type { GenBlock } from '~/utils/genui'
const variant = useLocalStorage<'native' | 'a2ui'>('moltis-genui-preview', 'native')
const blocks = computed(() => SAMPLES)

// The gallery here is a real image surface: it opens the same viewer as chat, with every
// gallery image in the sample set so swiping can be tried without asking a model.
const lightbox = reactive({ open: false, index: 0, images: [] as Media[] })
function openImage(url: string, all?: Media[]) {
  const list = mediaList(url, blocksMedia(SAMPLES), all)
  lightbox.images = list
  lightbox.index = Math.max(0, list.findIndex((i) => i.url === url))
  lightbox.open = true
}

// Harness: bot-wall handoff card, the Canvas dock it opens, and XSS-safety checks.
const browserSample: GenBlock[] = [{ type: 'browser', url: 'https://example.com/checkout', title: 'Example checkout', reason: 'Cloudflare asks for a human check', site: 'example.com' }]
const unsafeSample: GenBlock[] = [{ type: 'browser', url: 'javascript:alert(1)', title: 'Unsafe address', reason: 'must stay inert' }]
const canvasOpen = ref(false)
const actions = ref<string[]>([])
function onAction(text: string) {
  actions.value = [...actions.value, text]
}
const htmlBlock = computed(() => [{ type: 'html' as const, html: SAMPLE_HTML }])
const toast = useToast()
function apply(v: 'native' | 'a2ui') {
  localStorage.setItem('moltis-genui', v)
  localStorage.setItem('moltis-genui-enabled', '1')
  toast.success('Renderer switched', v === 'native' ? 'Native widgets for future replies.' : 'A2UI mapping for future replies.')
}
// Answered cards (confirm, form, poll, chips) lock for good; the gallery needs a way back to fresh.
function resetAnswered() {
  try { localStorage.removeItem('moltis:gen-resolved') } catch { /* private mode */ }
  location.reload()
}
</script>

<template>
  <UiPage title="UI gallery" subtitle="Every generative-UI block, plus the two renderer variants. Pick one and replies use it." icon="lucide:layout-gallery" back="/settings/appearance" wide>
    <template #actions><UiButton variant="soft" icon="lucide:arrow-left" to="/settings/appearance">Appearance</UiButton></template>
    <div class="flex flex-col gap-4">
      <UiCard class="flex flex-wrap items-center gap-3">
        <UiSegmented v-model="variant" :options="[{ value: 'native', label: 'Native', icon: 'lucide:component' }, { value: 'a2ui', label: 'A2UI', icon: 'lucide:blocks' }]" />
        <p class="text-[12.5px] text-faint">Native = our components. A2UI = Google's declarative protocol mapped onto the same widgets (tighter, flatter).</p>
        <UiButton size="sm" variant="solid" @click="apply(variant)">Use {{ variant }} for chat</UiButton>
      </UiCard>
      <div class="flex flex-col gap-3 rounded-3xl border border-line bg-surface/50 p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-[12.5px] text-faint">Interactive cards lock after one answer. Resetting clears every answered card on this device, chats included.</p>
          <UiButton size="sm" variant="soft" icon="lucide:rotate-ccw" @click="resetAnswered">Reset answered cards</UiButton>
        </div>
        <ChatGenUi :blocks="blocks" :variant="variant" @image="openImage" @action="(t) => toast.info('Action chip', t)" />
      </div>
      <div class="rounded-3xl border border-dashed border-line p-4">
        <p class="mb-2 text-[12.5px] text-faint">Sandboxed HTML artifact (only renders when the HTML renderer is enabled):</p>
        <ChatGenUi :blocks="htmlBlock" variant="native" />
      </div>

      <div data-testid="browser-handoff" class="flex flex-col gap-3 rounded-3xl border border-line bg-surface/50 p-4">
        <div class="flex items-center justify-between gap-2">
          <p class="text-[12.5px] text-faint">Bot-wall handoff (Solve opens the side panel browser pane; Done emits the page digest once):</p>
          <span class="rounded-pill bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-muted">actions <span data-testid="action-count">{{ actions.length }}</span></span>
        </div>
        <ChatGenUi :blocks="browserSample" variant="native" @action="onAction" />
        <ChatGenUi :blocks="unsafeSample" variant="native" @action="onAction" />
        <ul v-if="actions.length" class="flex flex-col gap-1">
          <li v-for="(a, i) in actions" :key="i" class="whitespace-pre-wrap text-[11.5px] text-faint">{{ a.slice(0, 2000) }}</li>
        </ul>
      </div>

      <SideDock
        v-model:open="canvasOpen"
        :messages="[]"
        session-key="main"
        :status="{ replying: false, thinking: false }"
        @action="onAction"
        @image="openImage"
      />
      <ChatLightbox v-model:open="lightbox.open" v-model:index="lightbox.index" :images="lightbox.images" />
    </div>
  </UiPage>
</template>
