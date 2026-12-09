<script setup lang="ts">
const props = defineProps<{ title?: string; subtitle?: string; icon?: string; back?: string; wide?: boolean; flush?: boolean }>()
const scroller = useTemplateRef<HTMLElement>('scroller')
const y = ref(0)
function onScroll(e: Event) { y.value = (e.target as HTMLElement).scrollTop }
const scrolled = computed(() => y.value > 8)
useHead({ title: () => props.title })
defineExpose({ scroller })
</script>

<template>
  <div ref="scroller" class="scroll-y relative h-full" @scroll.passive="onScroll">
    <div :class="['mx-auto flex min-h-full flex-col px-4 pt-5 pb-12 sm:px-6 sm:pt-8', wide ? 'max-w-6xl' : 'max-w-3xl']">
      <header v-if="title || back || $slots.actions" class="mb-5 flex items-start gap-3 sm:mb-7">
        <UiIconButton v-if="back" icon="lucide:arrow-left" label="Back" :to="back" variant="soft" class="-ml-1" />
        <span v-if="icon" class="hidden size-12 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent sm:grid" aria-hidden="true">
          <Icon :name="icon" class="size-6" />
        </span>
        <div class="min-w-0 flex-1 animate-fade-up">
          <h1 v-if="title" class="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-fg sm:text-[2rem]">{{ title }}</h1>
          <p v-if="subtitle" class="mt-1 text-[15px] text-muted">{{ subtitle }}</p>
        </div>
        <div v-if="$slots.actions" class="flex shrink-0 flex-wrap items-center justify-end gap-2"><slot name="actions" /></div>
      </header>
      <div v-if="$slots.tabs" :class="['sticky top-0 z-20 -mx-4 mb-5 px-4 transition-[background-color,box-shadow] sm:-mx-6 sm:px-6', scrolled && 'glass border-x-0 border-t-0']">
        <slot name="tabs" />
      </div>
      <div :class="['flex flex-1 flex-col', !flush && 'gap-6']">
        <slot />
      </div>
    </div>
  </div>
</template>
