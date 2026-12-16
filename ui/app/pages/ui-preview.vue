<script setup lang="ts">
import { SAMPLES, SAMPLE_HTML } from '~/utils/genui-samples'
import { blocksMedia, mediaList, type Media } from '~/utils/media'
import type { GenBlock } from '~/utils/genui'
const variant = useLocalStorage<'native' | 'a2ui'>('moltis-genui-preview', 'native')
const NEW_BLOCK_TYPES = ['code', 'terminal', 'test-results', 'sources', 'place', 'offers', 'recipe', 'itinerary', 'receipt', 'files', 'before-after', 'flashcards'] as const
const NEW_SUMMARY = NEW_BLOCK_TYPES.join(', ')
const isNewBlock = (b: GenBlock) => (NEW_BLOCK_TYPES as readonly string[]).includes(b.type)
const newBlocks = computed(() => SAMPLES.filter(isNewBlock))
const otherBlocks = computed(() => SAMPLES.filter((b) => !isNewBlock(b)))
const totalRendered = computed(() => newBlocks.value.length + otherBlocks.value.length)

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
const toast = useToast()
function onAction(text: string) {
  toast.info('Action chip', text)
  actions.value = [...actions.value, text]
}
const htmlBlock = computed(() => [{ type: 'html' as const, html: SAMPLE_HTML }])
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
      <UiCard class="flex flex-col gap-3">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div class="min-w-0">
            <p class="text-[11px] font-semibold tracking-wide text-accent uppercase">New blocks</p>
            <h2 class="mt-1 text-[14px] leading-relaxed font-semibold break-words text-fg">New: {{ NEW_SUMMARY }}</h2>
          </div>
          <p class="shrink-0 rounded-pill bg-surface-2 px-2.5 py-1 text-[12px] tabular-nums text-muted" data-testid="rendered-block-count">
            {{ totalRendered }} blocks rendered · {{ newBlocks.length }} new
          </p>
        </div>
        <nav aria-label="New rich blocks" class="flex flex-wrap gap-1.5">
          <a
            v-for="b in newBlocks"
            :key="b.type"
            :href="`#block-${b.type}`"
            class="press inline-flex h-8 items-center rounded-pill border border-line bg-surface-2/70 px-2.5 font-mono text-[11.5px] text-fg hover:border-accent hover:text-accent"
          >{{ b.type }}</a>
        </nav>
        <p class="text-[12px] leading-relaxed text-faint">
          All blocks render in both variants; the variant switch below only changes spacing. Jump links scroll to each new block in the section underneath.
        </p>
      </UiCard>
      <UiCard class="flex flex-wrap items-center gap-3">
        <UiSegmented v-model="variant" :options="[{ value: 'native', label: 'Native', icon: 'lucide:component' }, { value: 'a2ui', label: 'A2UI', icon: 'lucide:blocks' }]" />
        <p class="text-[12.5px] text-faint">Native = our components. A2UI = Google's declarative protocol mapped onto the same widgets (tighter, flatter).</p>
        <UiButton size="sm" variant="solid" @click="apply(variant)">Use {{ variant }} for chat</UiButton>
      </UiCard>
      <section aria-labelledby="new-blocks-heading" class="flex flex-col gap-3 rounded-3xl border border-line bg-surface/50 p-4">
        <div class="flex items-center justify-between gap-2">
          <h2 id="new-blocks-heading" class="text-[14px] font-semibold text-fg">New rich blocks</h2>
          <span class="text-[12px] tabular-nums text-faint">{{ newBlocks.length }} blocks</span>
        </div>
        <div class="flex flex-col gap-3">
          <section
            v-for="(b, i) in newBlocks"
            :id="`block-${b.type}`"
            :key="b.type"
            :data-block-type="b.type"
            class="flex min-w-0 scroll-mt-6 flex-col gap-2"
          >
            <div class="flex items-center gap-2">
              <span class="rounded-pill bg-surface-3 px-2 py-0.5 font-mono text-[11px] text-muted">{{ b.type }}</span>
              <span class="text-[11.5px] tabular-nums text-faint">{{ i + 1 }} / {{ newBlocks.length }}</span>
            </div>
            <ChatGenUi :blocks="[b]" :variant="variant" @image="openImage" @action="(t) => toast.info('Action chip', t)" />
          </section>
        </div>
      </section>
      <div class="flex flex-col gap-3 rounded-3xl border border-line bg-surface/50 p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-[12.5px] text-faint">Interactive cards lock after one answer. Resetting clears every answered card on this device, chats included.</p>
          <UiButton size="sm" variant="soft" icon="lucide:rotate-ccw" @click="resetAnswered">Reset answered cards</UiButton>
        </div>
        <ChatGenUi :blocks="otherBlocks" :variant="variant" @image="openImage" @action="(t) => toast.info('Action chip', t)" />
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
