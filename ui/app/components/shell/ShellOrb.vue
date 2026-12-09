<script setup lang="ts">
// App-wide orb: sleeps when disconnected, thinks while any chat is replying.
withDefaults(defineProps<{ size?: number }>(), { size: 38 })
const conn = useConnection()
const chat = useChatStore()
const state = computed(() => {
  if (conn.status === 'unauthorized') return 'error'
  if (conn.status !== 'connected') return 'sleep'
  return chat.anyReplying ? 'thinking' : 'idle'
})
</script>

<template>
  <UiOrb :state="state" :size="size" />
</template>
