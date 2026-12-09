<script setup lang="ts">
useHead({ titleTemplate: (t?: string) => (t && t !== 'Moltis' ? `${t} · Moltis` : 'Moltis') })
</script>

<template>
  <MotionConfig reduced-motion="user">
    <NuxtLayout>
      <NuxtPage :transition="{ name: 'page', mode: 'out-in' }" />
    </NuxtLayout>
    <UiToaster />
    <UiConfirmHost />
  </MotionConfig>
</template>
