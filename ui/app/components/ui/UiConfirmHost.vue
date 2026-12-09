<script setup lang="ts">
const { current, settle } = useConfirm()
const open = computed({
  get: () => !!current.value,
  set: (v) => { if (!v) settle(false) },
})
// Keep the last request rendered while the dialog animates out.
const shown = ref(current.value)
watch(current, (c) => { if (c) shown.value = c })
</script>

<template>
  <UiDialog v-model:open="open" :title="shown?.title" :description="shown?.text" role="alertdialog" :z="70" width="26rem">
    <template #footer>
      <UiButton variant="ghost" @click="settle(false)">{{ shown?.cancelLabel ?? 'Cancel' }}</UiButton>
      <UiButton :variant="shown?.danger ? 'danger' : 'solid'" autofocus @click="settle(true)">{{ shown?.confirmLabel ?? 'Confirm' }}</UiButton>
    </template>
  </UiDialog>
</template>
