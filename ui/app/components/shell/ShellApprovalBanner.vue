<script setup lang="ts">
import { useChatStore } from '~/stores/chat'
import { approvalBanner } from '~/utils/approvalAlerts'

const chat = useChatStore()
const { open } = useApprovalAlerts()

const banner = computed(() => approvalBanner(chat.approvals))
const first = computed(() => chat.approvals[0])
const count = computed(() => banner.value?.count ?? 0)

function review() {
  if (first.value) open(first.value)
}
</script>

<template>
  <Transition name="approval-banner">
    <div v-if="first" class="relative z-40 overflow-hidden" role="alert" aria-live="assertive">
      <div class="flex items-center gap-2.5 bg-warning-soft px-4 py-2 text-[13px] font-medium text-warning">
        <Icon name="lucide:shield-alert" class="size-4 shrink-0" aria-hidden="true" />
        <span v-if="banner" class="min-w-0 flex-1 truncate">
          Approval needed:
          <code class="font-mono text-[12px]">{{ banner.label.replace("Approval needed: ", "") }}</code>
          <span v-if="count > 1" class="text-[12px] opacity-80">· +{{ count - 1 }} more</span>
        </span>
        <button
          type="button"
          class="press shrink-0 rounded-pill bg-warning px-3 py-1 text-xs font-semibold text-bg"
          @click="review"
        >
          Review
        </button>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.approval-banner-enter-active, .approval-banner-leave-active { transition: grid-template-rows 0.3s var(--ease-out), opacity 0.25s; display: grid; }
.approval-banner-enter-from, .approval-banner-leave-to { grid-template-rows: 0fr; opacity: 0; }
.approval-banner-enter-to, .approval-banner-leave-from { grid-template-rows: 1fr; }
</style>
