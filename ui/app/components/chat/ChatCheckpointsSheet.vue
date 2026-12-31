<script setup lang="ts">
import { errMsg } from '~/api/shared'
import { useMoltis } from '~/composables/useMoltis'
import {
  CHECKPOINT_RPC_SESSION, buildListCheckpointsCommand, buildRestoreCheckpointCommand,
  canRestoreTurn, filterCheckpointTurns, formatCheckpointAge, friendlyRestoreError,
  parseCheckpointOutput, parseRestoreOutput, restoreOrder, summarizeRestore,
  type CheckpointTurn, type RestoreOutcome,
} from '~/utils/checkpoints'

const props = defineProps<{ sessionKey: string }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ close: []; restored: [result: { ok: boolean; text: string }] }>()

const { rpc } = useMoltis()
const { confirm } = useConfirm()

const loading = ref(false)
const error = ref('')
const turns = ref<CheckpointTurn[]>([])
const scope = ref<'this' | 'all'>('this')
const now = ref(Date.now())
const restoringKey = ref<string | null>(null)
const resultKey = ref<string | null>(null)
const outcomes = ref<RestoreOutcome[]>([])
const restoreError = ref('')

const visible = computed(() => filterCheckpointTurns(turns.value, scope.value === 'this' ? props.sessionKey : null))
const emptyTitle = computed(() => scope.value === 'this' ? 'No file checkpoints for this chat' : 'No file checkpoints yet')
const emptyText = computed(() => scope.value === 'this' && turns.value.length
  ? 'Checkpoints were recorded in other chats. Show all chats to see them.'
  : 'Moltis snapshots Write/Edit/MultiEdit files automatically before each change.')

function turnKey(turn: CheckpointTurn, index: number) {
  return turn.run_id || turn.checkpoints[0]?.id || `turn-${index}`
}

async function send(command: string, timeoutMs: number): Promise<string> {
  const res = await rpc<{ text?: string } | string>('chat.send_sync', {
    text: command,
    _ephemeral: true,
    _session_key: CHECKPOINT_RPC_SESSION,
    _tool_policy: { allow: ['exec'] },
  }, timeoutMs)
  return (typeof res === 'string' ? res : res?.text) || ''
}

async function load() {
  loading.value = true
  error.value = ''
  now.value = Date.now()
  resultKey.value = null
  outcomes.value = []
  restoreError.value = ''
  try {
    turns.value = parseCheckpointOutput(await send(buildListCheckpointsCommand(), 60_000))
  } catch (e) {
    error.value = friendlyRestoreError(errMsg(e, "Couldn't load checkpoints"))
  } finally {
    loading.value = false
  }
}

async function restoreTurn(turn: CheckpointTurn, index: number) {
  if (restoringKey.value || !canRestoreTurn(turn)) return
  const key = turnKey(turn, index)
  const files = restoreOrder(turn)
  const removes = files.some((c) => !c.existed)
  const preview = files.slice(0, 4).map((c) => c.source_path).join('\n')
  const more = files.length > 4 ? `\n…and ${files.length - 4} more` : ''
  const ok = await confirm({
    title: `Restore ${files.length} file${files.length === 1 ? '' : 's'}?`,
    text: `The current contents of these files will be replaced by their pre-edit snapshots:\n${preview}${more}${removes ? '\nFiles created after the snapshot will be removed.' : ''}`,
    confirmLabel: 'Restore files',
    danger: true,
  })
  if (!ok) return
  restoringKey.value = key
  resultKey.value = key
  outcomes.value = []
  restoreError.value = ''
  const results: RestoreOutcome[] = []
  for (const c of files) {
    try {
      const parsed = parseRestoreOutput(await send(buildRestoreCheckpointCommand(c.id), 120_000))
      results.push({
        id: c.id,
        sourcePath: c.source_path,
        ok: parsed.ok,
        error: parsed.ok ? undefined : friendlyRestoreError(parsed.error || 'Restore failed'),
      })
    } catch (e) {
      results.push({ id: c.id, sourcePath: c.source_path, ok: false, error: friendlyRestoreError(errMsg(e, 'Restore failed')) })
    }
    outcomes.value = [...results]
  }
  const summary = summarizeRestore(results)
  if (summary.restored > 0) emit('restored', { ok: summary.ok, text: summary.text })
  else restoreError.value = summary.text
  restoringKey.value = null
}

watch(open, (isOpen, wasOpen) => {
  if (isOpen) {
    scope.value = 'this'
    void load()
  } else if (wasOpen) {
    emit('close')
  }
}, { immediate: true })
</script>

<template>
  <UiSheet v-model:open="open" side="right" title="File checkpoints" description="Snapshots Moltis took before editing files." width="34rem">
    <div class="flex flex-col gap-3">
      <p class="rounded-2xl border border-line bg-surface-2/50 px-3 py-2 text-[12px] leading-relaxed text-faint">
        Moltis snapshots Write/Edit/MultiEdit files automatically before each change. Restoring replaces current file contents — it does not rewind chat messages (use Rewind on a message for that).
      </p>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <UiSegmented
          v-model="scope"
          size="sm"
          label="Checkpoint scope"
          :options="[{ value: 'this', label: 'This chat' }, { value: 'all', label: 'All chats' }]"
        />
        <span v-if="loading" class="flex items-center gap-2 text-[12px] text-faint"><UiSpinner :size="14" /> Loading…</span>
      </div>

      <div v-if="loading && !turns.length" class="flex flex-col gap-3">
        <UiSkeleton class="h-24" /><UiSkeleton class="h-24" />
      </div>
      <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load checkpoints" :text="error">
        <template #action><UiButton icon="lucide:rotate-ccw" @click="load()">Try again</UiButton></template>
      </UiEmpty>
      <UiEmpty v-else-if="!visible.length" icon="lucide:history" :title="emptyTitle" :text="emptyText">
        <template v-if="scope === 'this' && turns.length" #action>
          <UiButton icon="lucide:list" @click="scope = 'all'">Show all chats</UiButton>
        </template>
      </UiEmpty>

      <div v-else class="flex flex-col gap-3">
        <UiCard v-for="(turn, index) in visible" :key="turnKey(turn, index)" class="flex flex-col gap-2.5">
          <div class="flex items-start gap-2">
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
                {{ formatCheckpointAge(turn.created_at, now) }}
                <UiBadge tone="neutral">{{ turn.checkpoints.length }} file{{ turn.checkpoints.length === 1 ? '' : 's' }}</UiBadge>
                <span v-if="scope === 'all' && turn.session_key" class="truncate font-mono text-[11px] font-normal text-faint">{{ turn.session_key }}</span>
              </p>
              <p class="mt-0.5 truncate font-mono text-[11px] text-faint" :title="turn.run_id">
                {{ turn.run_id ? `Run ${turn.run_id.slice(0, 8)}` : 'Checkpoint' }}
              </p>
            </div>
            <UiButton
              size="sm"
              icon="lucide:rotate-ccw"
              :loading="restoringKey === turnKey(turn, index)"
              :disabled="!canRestoreTurn(turn) || !!restoringKey"
              @click="restoreTurn(turn, index)"
            >
              Restore files
            </UiButton>
          </div>

          <ul class="flex flex-col divide-y divide-line rounded-xl border border-line bg-surface-2/40">
            <li v-for="c in turn.checkpoints" :key="c.id" class="flex items-start gap-2 px-3 py-2">
              <Icon :name="c.source_kind === 'directory' ? 'lucide:folder' : 'lucide:file'" class="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden="true" />
              <div class="min-w-0 flex-1">
                <p class="break-all font-mono text-[12px] text-fg">{{ c.source_path }}</p>
                <p class="text-[11px] text-faint">{{ c.existed ? (c.reason || 'Snapshot before edit') : 'New file — restore removes it' }}</p>
              </div>
            </li>
          </ul>

          <div v-if="resultKey === turnKey(turn, index) && (outcomes.length || restoreError)" class="flex flex-col gap-1 rounded-xl border border-line px-3 py-2 text-[12px]" role="status" aria-live="polite">
            <p v-for="o in outcomes" :key="o.id" :class="o.ok ? 'text-success' : 'text-danger'">
              {{ o.ok ? 'Restored' : 'Failed' }} <span class="break-all font-mono">{{ o.sourcePath }}</span><template v-if="!o.ok"> — {{ o.error }}</template>
            </p>
            <p v-if="restoreError" class="text-danger">{{ restoreError }}</p>
          </div>
        </UiCard>
      </div>
    </div>

    <template #footer>
      <UiButton variant="ghost" @click="open = false">Close</UiButton>
      <UiButton icon="lucide:refresh-cw" :loading="loading" @click="load()">Refresh</UiButton>
    </template>
  </UiSheet>
</template>
