<script setup lang="ts">
// Create or edit a team: a lead persona that delegates to crew members via spawn_agent (see `teamCharter`).
import { errMsg } from '~/api/shared'
import { TEAM_MODES, teamCharter, type PresetSummary, type TeamMode, type TeamSpec } from '~/utils/crew'

const props = defineProps<{ teamId?: string }>()
const emit = defineEmits<{ saved: [id: string] }>()
const open = defineModel<boolean>('open', { default: false })

const crew = useCrew()
const toast = useToast()
const MAX = 8

const name = ref('')
const goal = ref('')
const mode = ref<TeamMode>('delegate')
const selected = ref<string[]>([])
const tried = ref(false)
const saving = ref(false)
const filled = ref(false)
const nameInput = useTemplateRef<{ focus: () => void }>('nameInput')
const modeName = useId()

const team = computed(() => (props.teamId ? crew.byId(props.teamId) : undefined))

watch(open, async (v) => {
  if (!v) return
  name.value = ''
  goal.value = ''
  mode.value = 'delegate'
  selected.value = []
  tried.value = false
  filled.value = false
  await nextTick()
  nameInput.value?.focus()
}, { immediate: true })

// Edit mode: prefill once the team's soul (with its spec) has loaded.
watch([open, team], ([v, t]) => {
  if (!v || filled.value || !t?.loaded) return
  filled.value = true
  name.value = t.name
  goal.value = t.team?.goal ?? t.role
  mode.value = t.team?.mode ?? 'delegate'
  selected.value = [...(t.team?.members ?? [])]
}, { immediate: true })

const relay = computed(() => mode.value === 'relay')
const picked = computed(() => selected.value.map((id) => crew.byId(id)).filter((m) => m !== undefined))
// Relay: selected members first, in order, so the up/down buttons read naturally.
const rows = computed(() => relay.value
  ? [...picked.value, ...crew.members.value.filter((m) => !selected.value.includes(m.id))]
  : crew.members.value)

function toggle(id: string, on: boolean) {
  if (on && !selected.value.includes(id) && selected.value.length < MAX) selected.value = [...selected.value, id]
  else if (!on) selected.value = selected.value.filter((x) => x !== id)
}
function moveBy(id: string, d: -1 | 1) {
  const list = [...selected.value]
  const i = list.indexOf(id)
  const j = i + d
  if (i < 0 || j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j]!, list[i]!]
  selected.value = list
}

const bare = (p: PresetSummary) => !p.model && !p.toolsAllow.length && !p.toolsDeny.length && !p.delegateOnly
  && p.mcpMode === 'all' && !p.sandbox && !p.skillsAllow.length && !p.skillsDeny.length
const needsProfile = computed(() => picked.value.some((m) => m.loaded && bare(m.preset)))

const nameError = computed(() => (tried.value && !name.value.trim() ? 'Give the team a name.' : ''))
const membersError = computed(() => (tried.value && selected.value.length < 2 ? 'Pick at least 2 members.' : ''))

const spec = computed<TeamSpec>(() => ({ members: selected.value, mode: mode.value, goal: goal.value.trim() || undefined }))
const charter = computed(() => teamCharter({
  name: name.value.trim() || 'Untitled team',
  spec: spec.value,
  members: picked.value.map((m) => ({ id: m.id, name: m.name, role: m.role })),
}))

async function save() {
  tried.value = true
  if (!name.value.trim() || selected.value.length < 2) return
  saving.value = true
  try {
    const goalText = goal.value.trim()
    const id = await crew.saveTeam({ id: props.teamId, name: name.value.trim(), spec: { ...spec.value }, role: goalText || undefined })
    toast.success('Team ready — start a chat with it')
    emit('saved', id)
    open.value = false
  } catch (e) {
    toast.error("Couldn't save team", errMsg(e))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiSheet v-model:open="open" side="right" width="34rem" :title="teamId ? 'Edit team' : 'New team'" description="A lead hands work to members and brings back one answer.">
    <form id="team-sheet-form" class="flex flex-col gap-6 pt-1" novalidate @submit.prevent="save">
      <UiField label="Name" required :error="nameError">
        <UiInput ref="nameInput" v-model="name" placeholder="Launch squad" autocomplete="off" maxlength="60" />
      </UiField>

      <UiField label="Purpose" hint="One sentence. The lead keeps it in mind for every task.">
        <UiInput v-model="goal" placeholder="Ship clear, checked release notes" autocomplete="off" maxlength="160" />
      </UiField>

      <fieldset class="flex flex-col gap-2">
        <legend class="mb-1.5 text-sm font-medium text-fg">How they work</legend>
        <label
          v-for="m in TEAM_MODES"
          :key="m.value"
          :class="[
            'press flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent',
            mode === m.value ? 'border-accent bg-accent-soft' : 'border-line bg-surface-2/60 hover:border-line-strong',
          ]"
        >
          <input v-model="mode" type="radio" :name="modeName" :value="m.value" class="sr-only">
          <Icon :name="m.icon" :class="['mt-0.5 size-5 shrink-0', mode === m.value ? 'text-accent' : 'text-muted']" aria-hidden="true" />
          <span class="min-w-0">
            <span class="block text-[15px] font-medium text-fg">{{ m.label }}</span>
            <span class="mt-0.5 block text-[13px] leading-snug text-muted">{{ m.hint }}</span>
          </span>
        </label>
      </fieldset>

      <fieldset class="flex flex-col gap-1" :aria-describedby="membersError ? 'team-members-error' : undefined">
        <legend class="mb-1.5 flex w-full items-baseline justify-between text-sm font-medium text-fg">
          <span>Members</span>
          <span class="text-[13px] font-normal text-faint">{{ selected.length }} / {{ MAX }}</span>
        </legend>
        <p v-if="relay" class="mb-1 text-[13px] text-faint">Order matters: each member builds on the one before.</p>

        <UiEmpty v-if="!crew.members.value.length" icon="lucide:users-round" title="No crew members yet" compact text="Create at least two agents on the Crew page, then group them here." />

        <TransitionGroup v-else tag="ul" name="team-row" class="flex flex-col">
          <li v-for="m in rows" :key="m.id" class="flex items-center gap-2 border-b border-line py-1.5 last:border-b-0">
            <UiCheckbox
              :model-value="selected.includes(m.id)"
              :disabled="!selected.includes(m.id) && selected.length >= MAX"
              class="min-w-0 flex-1"
              @update:model-value="toggle(m.id, $event)"
            >
              <span class="flex min-w-0 items-center gap-2.5">
                <UiAgentAvatar :id="m.id" :name="m.name" :size="28" :accent="selected.includes(m.id)" />
                <span class="min-w-0">
                  <span class="flex items-center gap-1.5">
                    <span v-if="relay && selected.includes(m.id)" class="text-[13px] font-semibold tabular-nums text-accent">{{ selected.indexOf(m.id) + 1 }}.</span>
                    <span class="truncate font-medium">{{ m.name }}</span>
                  </span>
                  <span v-if="m.role" class="block truncate text-[13px] text-muted">{{ m.role }}</span>
                  <span v-if="m.caps.length" class="mt-1 flex flex-wrap gap-1">
                    <UiBadge v-for="c in m.caps" :key="c.key" :icon="c.icon">{{ c.label }}</UiBadge>
                  </span>
                </span>
              </span>
            </UiCheckbox>
            <span v-if="relay && selected.includes(m.id)" class="flex shrink-0">
              <UiIconButton icon="lucide:arrow-up" size="sm" :label="`Move ${m.name} earlier`" :disabled="selected.indexOf(m.id) === 0" @click="moveBy(m.id, -1)" />
              <UiIconButton icon="lucide:arrow-down" size="sm" :label="`Move ${m.name} later`" :disabled="selected.indexOf(m.id) === selected.length - 1" @click="moveBy(m.id, 1)" />
            </span>
          </li>
        </TransitionGroup>

        <p v-if="membersError" id="team-members-error" role="alert" class="mt-1 flex items-center gap-1.5 text-[13px] text-danger">
          <Icon name="lucide:circle-alert" class="size-3.5 shrink-0" aria-hidden="true" />{{ membersError }}
        </p>
        <p v-if="needsProfile" class="mt-1 text-[13px] leading-snug text-faint">A small delegation profile is created for them automatically.</p>
      </fieldset>

      <section aria-label="Preview" class="flex flex-col gap-3 border-t border-line pt-5">
        <div class="flex items-center gap-3">
          <UiAgentAvatar :id="teamId || `team-${name || 'new'}`" :name="name || 'New team'" :size="36" />
          <div class="min-w-0">
            <p class="truncate font-semibold text-fg">{{ name.trim() || 'Untitled team' }}</p>
            <p class="truncate text-[13px] text-muted">{{ goal.trim() || TEAM_MODES.find((x) => x.value === mode)?.label }}</p>
          </div>
        </div>
        <ul v-if="picked.length" class="flex flex-wrap items-center gap-y-1 pl-1" aria-label="Selected members">
          <li v-for="m in picked" :key="m.id" class="-ml-1.5 first:ml-0">
            <UiAgentAvatar :id="m.id" :name="m.name" :size="28" ring />
          </li>
        </ul>
        <details class="group">
          <summary class="press inline-flex cursor-pointer list-none items-center gap-1.5 rounded-pill text-sm text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
            <Icon name="lucide:chevron-right" class="size-4 transition-transform duration-200 group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
            What the lead is told
          </summary>
          <UiCode :code="charter" lang="charter" wrap max-height="18rem" class="mt-2" />
        </details>
      </section>
    </form>

    <template #footer>
      <UiButton variant="ghost" @click="open = false">Cancel</UiButton>
      <UiButton variant="solid" type="submit" form="team-sheet-form" icon="lucide:users-round" :loading="saving">Save team</UiButton>
    </template>
  </UiSheet>
</template>

<style scoped>
.team-row-move { transition: transform 0.3s var(--ease-out); }
@media (prefers-reduced-motion: reduce) { .team-row-move { transition: none; } }
</style>
