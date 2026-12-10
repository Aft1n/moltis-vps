<script setup lang="ts">
const toast = useToast()
const { mode, resolved, cycle } = useTheme()
const motion = useLocalStorage<'full' | 'reduced'>('moltis-motion', 'full')


const themeOptions = [
  { value: 'dark', label: 'Dark', icon: 'lucide:moon' },
  { value: 'light', label: 'Light', icon: 'lucide:sun' },
  { value: 'system', label: 'System', icon: 'lucide:monitor' },
]
const motionOptions = [
  { value: 'full', label: 'Full motion', icon: 'lucide:sparkles' },
  { value: 'reduced', label: 'Reduced', icon: 'lucide:waves' },
]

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

  </div>
</template>
