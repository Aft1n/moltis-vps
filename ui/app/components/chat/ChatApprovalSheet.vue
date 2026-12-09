<script setup lang="ts">
// The assistant wants to run something that needs your OK.
interface Approval { requestId: string; command: string; sessionKey?: string | null; [k: string]: unknown }
const props = defineProps<{ approvals: Approval[] }>()
const emit = defineEmits<{ resolve: [requestId: string, approved: boolean] }>()
const current = computed(() => props.approvals[0])
const open = computed({
  get: () => !!current.value,
  set: (v) => { if (!v && current.value) emit('resolve', current.value.requestId, false) },
})
const busy = ref(false)
async function decide(ok: boolean) {
  if (!current.value) return
  busy.value = true
  emit('resolve', current.value.requestId, ok)
  setTimeout(() => (busy.value = false), 300)
}
</script>

<template>
  <UiSheet v-model:open="open" side="bottom" title="Can I run this?" description="I'd like to run a command on your server. Take a look first.">
    <div v-if="current" class="flex flex-col gap-4 pb-1">
      <UiCode :code="current.command" lang="command" wrap max-height="16rem" />
      <p v-if="approvals.length > 1" class="text-[13px] text-faint">{{ approvals.length - 1 }} more waiting after this one.</p>
    </div>
    <template #footer>
      <UiButton variant="danger" icon="lucide:x" :disabled="busy" @click="decide(false)">Don't run</UiButton>
      <UiButton variant="solid" icon="lucide:check" :disabled="busy" autofocus @click="decide(true)">Allow</UiButton>
    </template>
  </UiSheet>
</template>
