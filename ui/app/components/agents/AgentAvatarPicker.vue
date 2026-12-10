<script setup lang="ts">
// 12 random characters in the chosen DiceBear style; emits the picked { seed, style } or null for default.
import { AVATAR_STYLES, agentAvatar, avatarSeed, type AvatarStyle } from '~/utils/avatar'
import type { AgentAvatar } from '~/composables/useAgentAvatars'

const model = defineModel<AgentAvatar | null>({ default: null })
const style = ref<AvatarStyle>(model.value?.style ?? 'notionists')
// The stored seed is always tile 1 so a saved avatar is visibly selected when the picker reopens.
function newSeeds(saved?: string): string[] {
  const generated = Array.from({ length: 12 }, () => avatarSeed())
  return Array.from(new Set(saved ? [saved, ...generated] : generated)).slice(0, 12)
}
const seeds = ref<string[]>(newSeeds(model.value?.seed))

const options = computed(() => seeds.value.map((seed) => ({ seed, svg: agentAvatar(seed, { size: 144, style: style.value }) })))

function shuffle() { seeds.value = newSeeds(model.value?.seed) }
function chooseStyle(s: AvatarStyle) {
  style.value = s
  if (model.value) model.value = { seed: model.value.seed, style: s }
}
const selectedSeed = computed(() => (model.value?.style === style.value ? model.value.seed : ''))
</script>
<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center gap-1.5">
      <button
        v-for="s in AVATAR_STYLES"
        :key="s" type="button" :aria-pressed="style === s"
        :class="[
          'press h-8 rounded-pill border px-3 text-[13px] font-medium capitalize transition-colors',
          style === s ? 'border-accent bg-accent-soft text-fg' : 'border-line bg-surface-2 text-muted hover:text-fg',
        ]"
        @click="chooseStyle(s)"
      >{{ s }}</button>
    </div>

    <div class="grid max-w-[19rem] grid-cols-4 gap-2" role="listbox" aria-label="Avatar">
      <button
        v-for="o in options" :key="o.seed" type="button" role="option" :aria-selected="selectedSeed === o.seed"
        :aria-label="`Avatar ${o.seed}`"
        :class="[
          'press grid aspect-square place-items-center overflow-hidden rounded-full bg-surface-3 ring-2 transition-[box-shadow,transform]',
          selectedSeed === o.seed ? 'ring-accent' : 'ring-transparent hover:ring-line-strong',
        ]"
        @click="model = { seed: o.seed, style }"
      >
        <!-- eslint-disable-next-line vue/no-v-html -- DiceBear SVG for a local random seed -->
        <span class="block h-full w-full [&>svg]:h-full [&>svg]:w-full" v-html="o.svg" />
      </button>
    </div>

    <div class="flex items-center justify-between gap-2">
      <UiButton size="sm" variant="soft" icon="lucide:shuffle" @click="shuffle">Shuffle</UiButton>
      <UiButton v-if="model" size="sm" variant="ghost" icon="lucide:rotate-ccw" @click="model = null">Reset to default</UiButton>
    </div>
  </div>
</template>
