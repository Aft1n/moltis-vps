<script setup lang="ts">
const toast = useToast()
const { mode, resolved, cycle } = useTheme()
const motion = useLocalStorage<'full' | 'reduced'>('moltis-motion', 'full')
const { mode: chatWidth } = useChatWidth()
const chatWidthOptions = [
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'wide', label: 'Wide' },
  { value: 'full', label: 'Full' },
]
const chatWidthInfo = computed(() => ({
  comfortable: { label: 'Comfortable', detail: '48rem (768px) column with roomy side padding', preview: '64%' },
  wide: { label: 'Wide', detail: '68.75rem (1100px) column with the same side padding', preview: '90%' },
  full: { label: 'Full', detail: 'no max width · 8px desktop / 6px mobile side padding', preview: '100%' },
}[chatWidth.value] || { label: 'Comfortable', detail: '48rem (768px) column with roomy side padding', preview: '64%' }))
const lean = useLocalStorage('moltis-entry-lean', true)
const genUi = useLocalStorage<string>('moltis-genui', 'native')
const genUiOn = ref(true)
const officialRich = ref(false)
const followupsOn = useFollowupsEnabled()
const shareAutosend = ref(false)
const btwSync = ref(false)
function saveShareAutosend() {
  try { localStorage.setItem('moltis-share-autosend', shareAutosend.value ? '1' : '0') } catch { /* private mode */ }
  toast.success(shareAutosend.value ? 'Shared links open in chat' : 'Shared links wait in the composer', shareAutosend.value ? 'New shared links start a chat right away.' : 'Shared text lands in the composer so you can edit it first.')
}
function saveBtwSync() {
  setSidechatSync(btwSync.value)
  toast.success(btwSync.value ? 'Sidechats will sync' : 'Sidechats stay local', btwSync.value ? 'New sidechats use archived server sessions, visible on signed-in devices.' : 'Only this browser stores sidechats.')
}
onMounted(() => { btwSync.value = sidechatSyncEnabled() })
function saveGenUi() {
  try {
    localStorage.setItem('moltis-genui', genUi.value)
    localStorage.setItem('moltis-genui-enabled', genUiOn.value ? '1' : '0')
  } catch { /* private mode */ }
  toast.success('Rich replies updated', genUiOn.value ? 'Widgets are on.' : 'Plain text only.')
}
function saveOfficialRich() {
  try { localStorage.setItem('moltis-official-rich-replies', officialRich.value ? '1' : '0') } catch { /* private mode */ }
  toast.success(officialRich.value ? 'Official rich replies on' : 'Official rich replies off', officialRich.value ? 'New messages ask Moltis for its native reply directives.' : 'Back to plain replies with our widget blocks.')
}
onMounted(() => {
  try {
    genUiOn.value = localStorage.getItem('moltis-genui-enabled') !== '0'
    officialRich.value = localStorage.getItem('moltis-official-rich-replies') === '1'
    shareAutosend.value = localStorage.getItem('moltis-share-autosend') === '1'
  } catch { /* private mode */ }
})


const themeOptions = [
  { value: 'dark', label: 'Dark', icon: 'lucide:moon' },
  { value: 'light', label: 'Light', icon: 'lucide:sun' },
  { value: 'system', label: 'System', icon: 'lucide:monitor' },
]
const motionOptions = [
  { value: 'full', label: 'Full motion', icon: 'lucide:sparkles' },
  { value: 'reduced', label: 'Reduced', icon: 'lucide:waves' },
]

</script>

<template>
  <div class="flex animate-fade-up flex-col gap-8">
    <UiSection title="Theme" description="Dark is the default; light flips every surface.">
      <UiCard>
        <div class="flex flex-col gap-4">
          <UiSegmented v-model="mode" :options="themeOptions" block />
          <p class="text-[13px] text-faint">Currently showing <strong class="text-fg">{{ resolved }}</strong>.</p>
          <div>
            <UiButton icon="lucide:refresh-cw" size="sm" @click="cycle()">Cycle theme</UiButton>
          </div>
        </div>
      </UiCard>
    </UiSection>
    <UiSection title="Chat width" description="How much of the window conversations use. Transcript, composer, tables and empty states follow it.">
      <UiCard class="flex flex-col gap-4">
        <UiSegmented v-model="chatWidth" :options="chatWidthOptions" block label="Chat width" />
        <div class="rounded-xl bg-surface-2/60 p-3" aria-hidden="true">
          <div class="mx-auto flex h-12 items-center justify-center rounded-lg bg-surface px-2 transition-[max-width] duration-200" :style="{ width: '100%', maxWidth: chatWidthInfo.preview }">
            <div class="flex h-full w-full items-center justify-center rounded-md border border-dashed border-accent/40 bg-accent-soft px-3 text-[12px] font-medium text-accent">
              <span class="truncate">Message column preview</span>
            </div>
          </div>
        </div>
        <p class="text-[13px] text-faint" data-chat-width-preview aria-live="polite">
          Preview: <strong class="text-fg">{{ chatWidthInfo.label }}</strong> — {{ chatWidthInfo.detail }}.
        </p>
      </UiCard>
    </UiSection>

    <UiSection title="Rich replies" description="Let replies include small charts, tables, checklists, timelines and cards instead of plain text.">
      <UiCard class="flex flex-col gap-4">
        <UiSwitch v-model="genUiOn" label="Generative UI blocks" description="The assistant can draw widgets by emitting a ```ui JSON block. Data only: no scripts, no HTML." @update:model-value="saveGenUi" />
        <UiField label="Renderer" hint="Native is built on this app's components. A2UI maps Google's declarative protocol onto the same widgets. HTML artifacts are sandboxed and off by default because they can run scripts.">
          <UiSelect v-model="genUi" :options="[
            { value: 'native', label: 'Native blocks (default)' },
            { value: 'a2ui', label: 'A2UI components' },
            { value: 'html', label: 'Sandboxed HTML artifacts (experimental)' },
          ]" @update:model-value="saveGenUi" />
        </UiField>
        <UiSwitch v-model="officialRich" label="Official rich replies" description="Send richReplies: true with each message so Moltis v2 can emit its native reply directives. Ignored by v1 servers; off by default." @update:model-value="saveOfficialRich" />
        <UiSwitch v-model="followupsOn" label="Suggested follow-ups" description="Auto shows up to 3 next-step chips under the latest reply; Off hides them." />
        <UiSwitch v-model="shareAutosend" label="Open shared links in chat automatically" description="When you share a link to Moltis, send it as a new chat right away. Off puts the shared text in the composer so you can edit first." @update:model-value="saveShareAutosend" />
        <UiButton size="sm" variant="soft" icon="lucide:layout-gallery" to="/ui-preview">See every block in the UI gallery</UiButton>
        <p class="text-[12.5px] leading-relaxed text-faint">Install the <strong class="text-fg">rich-replies</strong> skill in your agent so it actually uses these blocks; the skill ships with this stack.</p>
      </UiCard>
    </UiSection>


    <UiSection title="Launchpad" description="The entry chat pinned at the top of your chat list. It is the one thread that should never grow into a monster.">
      <UiCard class="flex flex-col gap-3">
        <UiSwitch v-model="lean" label="Keep Launchpad lean" description="After a reply, summarise Launchpad once it is 70% full (at most every 10 minutes), and every 20 messages save 5 durable facts to memory." />
        <p class="text-[12.5px] leading-relaxed text-faint">Compaction and memory extraction use the model you already picked; the throwaway digest session is deleted afterwards.</p>
      </UiCard>
    </UiSection>

    <UiSection title="Sidechats" description="Where side panel sidechats live. Local is private to this browser; synced sidechats are ordinary server history, available on every signed-in device.">
      <UiCard class="flex flex-col gap-3">
        <UiSwitch v-model="btwSync" label="Sync sidechats across devices" description="On: new sidechats and moved Elaborate threads become archived server sessions (“↳ btw · <title>”), hidden from your main chat list. Off: only this browser has them." @update:model-value="saveBtwSync" />
        <p class="text-[12.5px] leading-relaxed text-faint">Turning this off never deletes server copies; they are simply hidden here. Existing local threads are not uploaded automatically.</p>
      </UiCard>
    </UiSection>

    <UiSection title="Motion" description="Reduce animation for calmer scrolling and transitions.">
      <UiCard>
        <UiSegmented v-model="motion" :options="motionOptions" block />
      </UiCard>
    </UiSection>

  </div>
</template>
