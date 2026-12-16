<script setup lang="ts">
withDefaults(defineProps<{ title?: string; description?: string; width?: string; z?: number; role?: 'dialog' | 'alertdialog' }>(), { width: '30rem', z: 60, role: 'dialog' })
const open = defineModel<boolean>('open', { default: false })
const titleId = useId()
const descId = useId()
</script>

<template>
  <UiOverlay :open="open" :z="z" @close="open = false">
    <div class="flex h-full items-end justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:items-center sm:p-6">
      <Transition name="dialog">
        <section
          v-if="open"
          :role="role"
          aria-modal="true"
          :aria-labelledby="title ? titleId : undefined"
          :aria-describedby="description ? descId : undefined"
          tabindex="-1"
          class="pointer-events-auto relative flex max-h-[88dvh] w-full flex-col rounded-2xl bg-surface shadow-lift outline-none"
          :style="{ maxWidth: width }"
        >
          <UiIconButton icon="lucide:x" label="Close" size="sm" class="absolute top-2.5 right-2.5" @click="open = false" />
          <header v-if="title" class="px-6 pt-6 pr-14">
            <h2 :id="titleId" class="text-title font-semibold text-fg">{{ title }}</h2>
            <p v-if="description" :id="descId" class="mt-1.5 text-[15px] leading-relaxed text-muted">{{ description }}</p>
          </header>
          <div v-if="$slots.default" class="scroll-y min-h-0 flex-1 px-6 pt-4 pb-2"><slot /></div>
          <footer v-if="$slots.footer" class="flex flex-wrap items-center justify-end gap-2 px-6 pt-4 pb-6">
            <slot name="footer" />
          </footer>
        </section>
      </Transition>
    </div>
  </UiOverlay>
</template>

<style scoped>
.dialog-enter-active { transition: transform var(--dur-calm) var(--ease-out), opacity var(--dur-quick) var(--ease-out); }
.dialog-leave-active { transition: transform var(--dur-quick) var(--ease-out), opacity var(--dur-tap) var(--ease-out); }
.dialog-enter-from, .dialog-leave-to { opacity: 0; transform: translateY(8px); }
</style>
