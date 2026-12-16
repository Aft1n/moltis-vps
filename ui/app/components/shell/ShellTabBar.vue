<script setup lang="ts">
import { DOCK, NAV, SETTINGS_HUB } from '~/nav'

const route = useRoute()
const more = ref(false)
const tabs = DOCK
// Memory and Skills plus the operational hub stay reachable from More on mobile (deduped by route).
const moreItems = computed(() => {
  const seen = new Set<string>()
  return [...NAV.filter((n) => !DOCK.some((d) => d.to === n.to)), ...SETTINGS_HUB].filter((n) => {
    if (seen.has(n.to)) return false
    seen.add(n.to)
    return true
  })
})
const rest = moreItems
function isActive(to: string) {
  if (to === '/') return route.path === '/' || route.path.startsWith('/c/')
  return route.path === to || route.path.startsWith(`${to}/`)
}
const moreActive = computed(() => rest.value.some((n) => isActive(n.to)))
watch(() => route.fullPath, () => (more.value = false))
</script>

<template>
  <nav class="glass relative z-30 shrink-0 border-x-0 border-b-0 pb-safe" aria-label="Primary">
    <ul class="mx-auto flex h-16 max-w-lg items-stretch px-1">
      <li v-for="t in tabs" :key="t.to" class="flex-1">
        <NuxtLink
          :to="t.to"
          :aria-current="isActive(t.to) ? 'page' : undefined"
          :class="['press group flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium', isActive(t.to) ? 'text-fg' : 'text-faint']"
        >
          <span :class="['grid h-8 place-items-center rounded-pill transition-[background-color,width] duration-500 ease-[var(--ease-spring)]', isActive(t.to) ? 'w-14 bg-accent-soft text-accent' : 'w-10']">
            <Icon :name="t.icon" class="size-[21px]" aria-hidden="true" />
          </span>
          {{ t.label }}
        </NuxtLink>
      </li>
      <li class="flex-1">
        <button
          type="button"
          :aria-expanded="more"
          :class="['press flex h-full w-full flex-col items-center justify-center gap-1 text-[11px] font-medium', moreActive ? 'text-fg' : 'text-faint']"
          @click="more = true"
        >
          <span :class="['grid h-8 place-items-center rounded-pill transition-[background-color,width] duration-500 ease-[var(--ease-spring)]', moreActive ? 'w-14 bg-accent-soft text-accent' : 'w-10']">
            <Icon name="lucide:layout-grid" class="size-[21px]" aria-hidden="true" />
          </span>
          More
        </button>
      </li>
    </ul>
    <UiSheet v-model:open="more" side="bottom" title="Everything else">
      <div class="grid grid-cols-1 gap-1.5 pb-2">
        <NuxtLink
          v-for="(n, i) in rest"
          :key="n.to"
          :to="n.to"
          :aria-current="isActive(n.to) ? 'page' : undefined"
          class="press flex animate-fade-up items-center gap-3 rounded-2xl border border-line bg-surface-2/60 px-3.5 py-2.5 text-left aria-[current=page]:border-accent aria-[current=page]:bg-accent-soft"
          :style="{ animationDelay: `${i * 30}ms` }"
        >
          <Icon :name="n.icon" class="size-5 shrink-0 text-accent" aria-hidden="true" />
          <span class="min-w-0"><span class="block text-[13.5px] font-medium text-fg">{{ n.label }}</span><span class="block truncate text-[11.5px] text-faint">{{ n.hint }}</span></span>
        </NuxtLink>
      </div>
      <div class="mt-3 border-t border-line pt-3">
        <ShellUserMenu />
      </div>
    </UiSheet>
  </nav>
</template>
