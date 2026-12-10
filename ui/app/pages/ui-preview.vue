<script setup lang="ts">
import { SAMPLES, SAMPLE_HTML } from '~/utils/genui-samples'
const variant = useLocalStorage<'native' | 'a2ui'>('moltis-genui-preview', 'native')
const blocks = computed(() => SAMPLES)
const htmlBlock = computed(() => [{ type: 'html' as const, html: SAMPLE_HTML }])
const toast = useToast()
function apply(v: 'native' | 'a2ui') {
  localStorage.setItem('moltis-genui', v)
  localStorage.setItem('moltis-genui-enabled', '1')
  toast.success('Renderer switched', v === 'native' ? 'Native widgets for future replies.' : 'A2UI mapping for future replies.')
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
      <div class="grid gap-3 rounded-3xl border border-line bg-surface/50 p-4">
        <ChatGenUi :blocks="blocks" :variant="variant" @action="(t) => toast.info('Action chip', t)" />
      </div>
      <div class="rounded-3xl border border-dashed border-line p-4">
        <p class="mb-2 text-[12.5px] text-faint">Sandboxed HTML artifact (only renders when the HTML renderer is enabled):</p>
        <ChatGenUi :blocks="htmlBlock" variant="native" />
      </div>
    </div>
  </UiPage>
</template>
