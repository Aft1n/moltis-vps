<script setup lang="ts">
import { NAV } from '~/nav'
import CrewStack from '~/components/shell/CrewStack.vue'

const route = useRoute()
const conn = useConnection()
const drawer = ref(false)
const onChat = computed(() => route.path === '/' || route.path.startsWith('/c/'))
const section = computed(() => NAV.find((n) => n.to !== '/' && (route.path === n.to || route.path.startsWith(`${n.to}/`)))?.label)
const crew = useCrew()
const roster = computed(() => [...crew.members.value, ...crew.teams.value])
const activeAgent = computed(() => {
  if (route.path === '/' && typeof route.query.agent === 'string') return route.query.agent
  return crew.sessionAgentId(route.path.startsWith('/c/') ? decodeURIComponent(String(route.params.key ?? '')) : 'main')
})
watch(() => route.fullPath, () => (drawer.value = false))
</script>

<template>
  <header class="glass relative z-30 shrink-0 border-x-0 border-t-0 pt-safe">
    <div class="flex h-14 items-center gap-1.5 px-2">
      <UiIconButton v-if="onChat" icon="lucide:menu" label="Your chats" @click="drawer = true" />
      <NuxtLink v-else to="/" class="press grid size-11 place-items-center rounded-pill" aria-label="Home">
        <ShellOrb :size="30" />
      </NuxtLink>
      <div class="flex min-w-0 flex-1 items-center justify-center gap-2">
        <ShellOrb v-if="onChat" :size="26" />
        <span class="truncate text-[17px] font-semibold tracking-tight text-fg">{{ onChat ? conn.identity.name || 'Moltis' : section || 'Moltis' }}</span>
      </div>
      <UiIconButton v-if="onChat" icon="lucide:square-pen" label="New chat" to="/" />
      <ShellUserMenu v-else compact align="end" />
    </div>
    <UiSheet v-model:open="drawer" side="left" width="22rem">
      <template #header>
        <div class="flex items-center gap-2.5">
          <ShellOrb :size="34" />
          <span class="text-lg font-semibold tracking-tight">{{ conn.identity.name || 'Moltis' }}</span>
        </div>
      </template>
      <div class="-mx-3 flex h-full flex-col">
        <section v-if="roster.length" class="shrink-0 px-4 pb-3" aria-label="Crew">
          <CrewStack :agents="roster" :active-id="activeAgent" :size="34" :max="6" @pick="(id) => navigateTo({ path: '/', query: { agent: id } })" @more="navigateTo('/agents')" />
        </section>
        <ChatSessionList class="min-h-0 flex-1" @navigate="drawer = false" />
      </div>
      <template #footer>
        <ShellUserMenu class="mr-auto" />
      </template>
    </UiSheet>
  </header>
</template>
