<script setup lang="ts">
import { useSettings } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { identity, identityLoading, identityError, refreshIdentity, saveIdentity, gon } = useSettings()
const conn = useConnection()

const userName = ref('')
const saving = ref(false)


const version = computed(() => gon.value?.version || conn.serverVersion || '')

watch(identity, (value) => { userName.value = value?.user_name || '' }, { immediate: true })
onMounted(() => { if (!identity.value) refreshIdentity() })

async function save() {
  const name = userName.value.trim()
  if (!name) { toast.error('Name required', 'Tell me what to call you.'); return }
  saving.value = true
  try {
    await saveIdentity({ user_name: name })
    userName.value = name
    toast.success('Saved', 'Your profile is up to date.')
  } catch (e) {
    toast.error("Couldn't save profile", errMsg(e))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <UiSection title="You" description="How your assistant addresses you across web, mobile and channels.">
      <UiCard>
        <div v-if="identityLoading && !identity" class="flex flex-col gap-3">
          <UiSkeleton class="h-11 w-full" />
          <UiSkeleton class="h-11 w-40" />
        </div>
        <UiEmpty v-else-if="identityError" icon="lucide:cloud-off" title="Couldn't load your profile" :text="identityError">
          <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshIdentity()">Try again</UiButton></template>
        </UiEmpty>
        <form v-else class="flex max-w-md flex-col gap-4" @submit.prevent="save">
          <UiField label="Your name" hint="Saved to your user profile; memory settings may mirror it to USER.md." required>
            <UiInput v-model="userName" placeholder="e.g. Alice" icon="lucide:user-round" autocomplete="name" />
          </UiField>
          <div class="flex justify-end">
            <UiButton variant="solid" type="submit" :loading="saving" icon="lucide:check">Save</UiButton>
          </div>
        </form>
      </UiCard>
    </UiSection>


    <p v-if="version" class="text-xs text-faint">Moltis v{{ version }}</p>
  </div>
</template>
