<script setup lang="ts">
const install = useInstall()
const route = useRoute()
const show = computed(() => install.shouldPrompt.value && !route.path.startsWith('/c/'))
</script>

<template>
  <Transition name="rise">
    <div
      v-if="show"
      class="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[var(--z-panel)] mx-auto max-w-md lg:right-6 lg:bottom-6 lg:left-auto lg:mx-0"
      role="region"
      aria-label="Install Moltis"
    >
      <div class="flex items-center gap-3 rounded-2xl bg-surface p-3 pr-2 shadow-lift">
        <UiOrb :size="44" />
        <div class="min-w-0 flex-1">
          <p class="text-[15px] font-semibold text-fg">Keep me on your home screen</p>
          <p v-if="install.isIOS.value" class="text-[13px] leading-snug text-muted">
            Tap <Icon name="lucide:share" class="inline size-3.5 align-[-2px]" aria-label="Share" /> then “Add to Home Screen”.
          </p>
          <p v-else class="text-[13px] leading-snug text-muted">Opens instantly, works offline, can notify you.</p>
        </div>
        <UiButton v-if="!install.isIOS.value" size="sm" variant="solid" @click="install.install()">Install</UiButton>
        <UiIconButton icon="lucide:x" label="Not now" size="sm" @click="install.dismiss()" />
      </div>
    </div>
  </Transition>
</template>
