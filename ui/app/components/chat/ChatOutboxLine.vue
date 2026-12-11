<script setup lang="ts">
const props = defineProps<{ sessionKey: string }>()
const outbox = useOutbox()
const online = useOnline()
const count = computed(() => outbox.countFor(props.sessionKey))
const showSent = computed(() => outbox.sent && count.value === 0)
</script>

<template>
  <Transition name="rise">
    <div v-if="count || showSent" class="mb-2 flex items-center gap-1.5 px-1 text-[12.5px] text-muted" role="status" aria-live="polite">
      <template v-if="showSent">
        <Icon name="lucide:check" class="size-3.5 text-success" aria-hidden="true" />
        <span class="text-success">Sent</span>
      </template>
      <template v-else>
        <Icon name="lucide:clock" class="size-3.5" aria-hidden="true" />
        <span v-if="online">{{ count }} message{{ count === 1 ? '' : 's' }} queued · sending when connected</span>
        <span v-else>Offline — {{ count }} message{{ count === 1 ? '' : 's' }} queued · sends when connected</span>
      </template>
    </div>
  </Transition>
</template>
