<script setup lang="ts">
const { toasts, dismiss } = useToast()
const icons: Record<string, string> = {
  neutral: 'lucide:bell', accent: 'lucide:sparkles', success: 'lucide:circle-check', warning: 'lucide:triangle-alert', danger: 'lucide:circle-x', info: 'lucide:info',
}
const tones: Record<string, string> = {
  neutral: 'text-muted', accent: 'text-accent', success: 'text-success', warning: 'text-warning', danger: 'text-danger', info: 'text-info',
}
</script>

<template>
  <div
    aria-live="polite"
    class="pointer-events-none fixed inset-x-0 top-0 z-[var(--z-toast)] flex flex-col items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:inset-x-auto sm:top-auto sm:right-0 sm:bottom-0 sm:items-end sm:p-5"
  >
    <TransitionGroup name="toast">
      <div
        v-for="t in toasts"
        :key="t.id"
        :role="t.tone === 'danger' ? 'alert' : 'status'"
        class="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl bg-surface py-2 pr-1 pl-3.5 shadow-lift"
      >
        <Icon :name="icons[t.tone] ?? 'lucide:bell'" :class="['mt-0.5 size-5 shrink-0', tones[t.tone]]" aria-hidden="true" />
        <div class="min-w-0 flex-1 py-px">
          <p class="text-[15px] font-medium text-fg">{{ t.title }}</p>
          <p v-if="t.text" class="mt-0.5 text-[13px] leading-snug text-muted">{{ t.text }}</p>
        </div>
        <NuxtLink v-if="t.link" :to="t.link.to" class="press inline-flex min-h-11 shrink-0 items-center rounded-pill px-3 text-sm font-medium text-muted hover:bg-surface-3 hover:text-fg" @click="dismiss(t.id)">
          {{ t.link.label }}
        </NuxtLink>
        <button v-if="t.action" type="button" class="press min-h-11 shrink-0 rounded-pill px-3 text-sm font-semibold text-accent hover:bg-accent-soft" @click="t.action.onSelect(); dismiss(t.id)">
          {{ t.action.label }}
        </button>
        <button type="button" aria-label="Dismiss" class="press grid size-11 shrink-0 place-items-center rounded-pill text-faint hover:bg-surface-3 hover:text-fg" @click="dismiss(t.id)">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-enter-active { transition: transform 220ms var(--ease-out), opacity var(--dur-quick) var(--ease-out); }
.toast-leave-active { transition: transform var(--dur-tap) var(--ease-out), opacity var(--dur-tap) var(--ease-out); }
.toast-enter-from { opacity: 0; transform: translateY(-6px); }
.toast-leave-to { opacity: 0; transform: scale(0.98); }
.toast-move { transition: transform 220ms var(--ease-out); }
@media (min-width: 640px) { .toast-enter-from { transform: translateY(6px); } }
</style>
