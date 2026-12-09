<script setup lang="ts">
import { isDiscoveredSource, type SkillDetailData } from '~/api/skills'
import { useSkills } from '~/api/skills'
import { errMsg } from '~/api/shared'

const route = useRoute()
const toast = useToast()
const { confirm } = useConfirm()
const { detail, setEnabled } = useSkills()

const name = computed(() => decodeURIComponent(String(route.params.name ?? '')))
const source = computed(() => String(route.query.source ?? ''))
const skill = shallowRef<SkillDetailData | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
const busy = ref(false)

const discovered = computed(() => isDiscoveredSource(skill.value?.source || source.value))
const protectedSkill = computed(() => discovered.value && !!skill.value?.protected)

async function load() {
  loading.value = true
  error.value = null
  try { skill.value = await detail(source.value, name.value) }
  catch (e) { error.value = errMsg(e, 'Could not load this skill') }
  finally { loading.value = false }
}
watch([name, source], load, { immediate: true })

async function toggle() {
  const d = skill.value
  if (!d || busy.value || protectedSkill.value) return
  if (discovered.value && d.enabled) {
    if (!await confirm({ title: `Delete "${d.name}"?`, text: 'The skill file is removed from disk.', confirmLabel: 'Delete', danger: true })) return
  }
  busy.value = true
  try {
    await setEnabled(source.value, d.name, !d.enabled)
    toast.success(d.enabled ? (discovered.value ? 'Deleted' : 'Disabled') : 'Enabled', d.name)
    await load()
  } catch (e) { toast.error("Couldn't update skill", errMsg(e)) }
  finally { busy.value = false }
}
</script>

<template>
  <UiPage :title="skill?.display_name || name" :subtitle="skill?.description" icon="lucide:sparkles" back="/skills">
    <template #actions>
      <UiButton
        v-if="skill"
        :variant="protectedSkill ? 'soft' : discovered && skill.enabled ? 'danger' : skill.enabled ? 'soft' : 'solid'"
        :loading="busy"
        :disabled="protectedSkill"
        @click="toggle"
      >
        {{ protectedSkill ? 'Protected' : discovered && skill.enabled ? 'Delete' : skill.enabled ? 'Disable' : 'Enable' }}
      </UiButton>
    </template>

    <div v-if="loading" class="flex flex-col gap-3">
      <UiSkeleton class="h-8 w-1/2" />
      <UiSkeleton class="h-24" />
      <UiSkeleton class="h-64" />
    </div>
    <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load this skill" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="load">Try again</UiButton></template>
    </UiEmpty>
    <SkillDetail v-else-if="skill" :detail="skill" :source="source" />
  </UiPage>
</template>
