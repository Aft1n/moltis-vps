<script setup lang="ts">
const toast = useToast()
const { mode, resolved, cycle } = useTheme()
const motion = useLocalStorage<'full' | 'reduced'>('moltis-motion', 'full')
const language = useLocalStorage<string>('moltis-locale', 'auto')

const themeOptions = [
  { value: 'dark', label: 'Dark', icon: 'lucide:moon' },
  { value: 'light', label: 'Light', icon: 'lucide:sun' },
  { value: 'system', label: 'System', icon: 'lucide:monitor' },
]
const motionOptions = [
  { value: 'full', label: 'Full motion', icon: 'lucide:sparkles' },
  { value: 'reduced', label: 'Reduced', icon: 'lucide:waves' },
]

function applyLanguage() {
  toast.success('Language updated', language.value === 'auto' ? 'Following your browser.' : 'Saved for this device.')
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <UiSection title="Theme" description="Dark is the default; light flips every surface.">
      <UiCard>
        <div class="flex flex-col gap-4">
          <UiSegmented v-model="mode" :options="themeOptions" block />
          <p class="text-[13px] text-faint">Currently showing <strong class="text-fg">{{ resolved }}</strong>.</p>
          <div>
            <UiButton icon="lucide:refresh-cw" size="sm" @click="cycle()">Cycle theme</UiButton>
          </div>
        </div>
      </UiCard>
    </UiSection>

    <UiSection title="Motion" description="Reduce animation for calmer scrolling and transitions.">
      <UiCard>
        <UiSegmented v-model="motion" :options="motionOptions" block />
      </UiCard>
    </UiSection>

    <UiSection title="Language" description="UI language for this browser.">
      <UiCard>
        <div class="flex max-w-md flex-col gap-4">
          <UiField label="Language">
            <UiSelect v-model="language" :options="[
              { value: 'auto', label: 'Browser default' },
              { value: 'en', label: 'English' },
              { value: 'fr', label: 'Français' },
              { value: 'zh', label: '简体中文' },
              { value: 'zh-TW', label: '繁體中文（臺灣）' },
            ]" />
          </UiField>
          <div class="flex justify-end"><UiButton variant="solid" icon="lucide:check" @click="applyLanguage">Apply language</UiButton></div>
        </div>
      </UiCard>
    </UiSection>
  </div>
</template>
