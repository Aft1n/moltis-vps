<script setup lang="ts">
import { useSettings } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { remote, loadRemote, configureRemote, auth, refreshAuth } = useSettings()

onMounted(() => {
  refreshAuth()
  for (const kind of ['tailscale', 'ngrok', 'netbird', 'cloudflare'] as const) loadRemote(kind)
})

const busy = ref<string | null>(null)
const authReady = computed(() => auth.value ? (auth.value.auth_disabled ? false : auth.value.has_password === true) : true)

async function setMode(kind: 'tailscale' | 'netbird', mode: string) {
  busy.value = `${kind}:${mode}`
  try {
    await configureRemote(kind, { mode })
    await loadRemote(kind)
    toast.success(`${kind === 'tailscale' ? 'Tailscale' : 'NetBird'} set to ${mode}`)
  } catch (e) { toast.error("Couldn't apply mode", errMsg(e)) } finally { busy.value = null }
}

const ngrokForm = reactive({ enabled: false, authtoken: '', domain: '' })
const cfForm = reactive({ enabled: false, token: '', hostname: '' })

watch(() => remote.ngrok.status, (s) => {
  if (!s) return
  ngrokForm.enabled = Boolean(s.enabled)
  ngrokForm.domain = s.domain || ''
}, { immediate: true })
watch(() => remote.cloudflare.status, (s) => {
  if (!s) return
  cfForm.enabled = Boolean(s.enabled)
  cfForm.hostname = s.hostname || ''
}, { immediate: true })

async function saveNgrok() {
  busy.value = 'ngrok'
  try {
    await configureRemote('ngrok', { enabled: ngrokForm.enabled, authtoken: ngrokForm.authtoken, domain: ngrokForm.domain })
    ngrokForm.authtoken = ''
    await loadRemote('ngrok')
    toast.success('ngrok settings applied')
  } catch (e) { toast.error("Couldn't save ngrok", errMsg(e)) } finally { busy.value = null }
}
async function toggleNgrok() {
  ngrokForm.enabled = !ngrokForm.enabled
  await saveNgrok()
}

async function saveCloudflare() {
  busy.value = 'cloudflare'
  try {
    await configureRemote('cloudflare', { enabled: cfForm.enabled, token: cfForm.token, hostname: cfForm.hostname })
    cfForm.token = ''
    await loadRemote('cloudflare')
    toast.success('Cloudflare Tunnel settings applied')
  } catch (e) { toast.error("Couldn't save Cloudflare Tunnel", errMsg(e)) } finally { busy.value = null }
}
async function toggleCloudflare() {
  cfForm.enabled = !cfForm.enabled
  await saveCloudflare()
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <p class="text-[13px] leading-relaxed text-faint">Expose this gateway beyond localhost. Modes that bind to the public internet need password authentication configured.</p>

    <UiCard v-if="!authReady" class="border-warning/40 bg-warning-soft/20">
      <p class="text-[13px] leading-relaxed text-muted">Authentication isn't configured yet, so remote visitors would see the setup screen. <NuxtLink to="/settings/security" class="text-accent underline">Set up authentication</NuxtLink> first.</p>
    </UiCard>

    <!-- Tailscale -->
    <UiSection title="Tailscale" description="Tailnet-only HTTPS (serve) or public HTTPS (funnel), proxied to the local gateway.">
      <UiCard>
        <div v-if="remote.tailscale.loading && !remote.tailscale.status" class="text-[13px] text-muted">Checking Tailscale…</div>
        <template v-else>
          <p v-if="remote.tailscale.error" class="mb-3 text-[13px] text-danger">{{ remote.tailscale.error }}</p>
          <div v-if="remote.tailscale.status?.installed !== false" class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <UiBadge :tone="remote.tailscale.status?.tailscale_up ? 'success' : 'warning'" dot>
                {{ remote.tailscale.status?.tailscale_up ? 'Connected' : 'Not connected' }}
              </UiBadge>
              <span v-if="remote.tailscale.status?.version">v{{ String(remote.tailscale.status.version).split('-')[0] }}</span>
              <span v-if="remote.tailscale.status?.tailnet">{{ remote.tailscale.status.tailnet }}</span>
              <span v-if="remote.tailscale.status?.tailscale_ip" class="font-mono">{{ remote.tailscale.status.tailscale_ip }}</span>
            </div>
            <div>
              <p class="mb-2 text-[13px] font-medium text-fg">Mode</p>
              <UiSegmented
                :model-value="remote.tailscale.status?.mode || 'off'"
                :options="[{ value: 'off', label: 'Off' }, { value: 'serve', label: 'Serve' }, { value: 'funnel', label: 'Funnel' }]"
                :disabled="busy === 'tailscale:off' || busy === 'tailscale:serve' || busy === 'tailscale:funnel'"
                @update:model-value="(m: string | number | undefined) => setMode('tailscale', String(m))"
              />
            </div>
            <div v-if="remote.tailscale.status?.url" class="flex flex-col gap-1 text-[13px]">
              <span class="text-faint">URL</span>
              <a :href="remote.tailscale.status.url" target="_blank" rel="noopener" class="break-all font-mono text-accent">{{ remote.tailscale.status.url }}</a>
            </div>
            <p v-if="remote.tailscale.status?.passkey_warning" class="text-[13px] text-warning">{{ remote.tailscale.status.passkey_warning }}</p>
          </div>
          <div v-else class="flex flex-wrap items-center gap-3">
            <span class="text-[13px] text-muted">The <code class="font-mono">tailscale</code> CLI wasn't found on this machine.</span>
            <a href="https://tailscale.com/download" target="_blank" rel="noopener" class="press inline-flex h-9 items-center gap-1.5 rounded-pill border border-line bg-surface-2 px-3.5 text-sm font-medium text-fg">Install Tailscale</a>
            <UiButton size="sm" icon="lucide:rotate-ccw" @click="loadRemote('tailscale')">Re-check</UiButton>
          </div>
        </template>
      </UiCard>
    </UiSection>

    <!-- ngrok -->
    <UiSection title="ngrok" description="Public HTTPS without installing an external binary. Changes apply immediately.">
      <UiCard>
        <div v-if="remote.ngrok.loading && !remote.ngrok.status" class="text-[13px] text-muted">Checking ngrok…</div>
        <template v-else-if="!remote.ngrok.unsupported">
          <p v-if="remote.ngrok.error" class="mb-3 text-[13px] text-danger">{{ remote.ngrok.error }}</p>
          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2/60 p-3">
              <div>
                <p class="text-sm font-medium text-fg">ngrok is {{ ngrokForm.enabled ? 'enabled' : 'disabled' }}</p>
                <p class="text-[13px] text-muted">{{ remote.ngrok.status?.authtoken_source === 'config' ? 'Token stored in config' : remote.ngrok.status?.authtoken_source === 'env' ? 'Using NGROK_AUTHTOKEN from the environment' : 'No token configured yet' }}</p>
              </div>
              <UiButton size="sm" :loading="busy === 'ngrok'" @click="toggleNgrok">{{ ngrokForm.enabled ? 'Disable' : 'Enable' }}</UiButton>
            </div>
            <form class="flex flex-col gap-3" @submit.prevent="saveNgrok">
              <UiField label="Authtoken" hint="Leave blank to keep the current token.">
                <UiInput v-model="ngrokForm.authtoken" type="password" placeholder="Paste your ngrok authtoken" />
              </UiField>
              <UiField label="Reserved domain" hint="Optional. A stable domain keeps passkeys working across restarts.">
                <UiInput v-model="ngrokForm.domain" placeholder="team-gateway.ngrok.app" />
              </UiField>
              <div v-if="remote.ngrok.status?.public_url" class="text-[13px]">
                <span class="text-faint">Public URL</span>
                <a :href="remote.ngrok.status.public_url" target="_blank" rel="noopener" class="block break-all font-mono text-accent">{{ remote.ngrok.status.public_url }}</a>
              </div>
              <p v-if="remote.ngrok.status?.passkey_warning" class="text-[13px] text-warning">{{ remote.ngrok.status.passkey_warning }}</p>
              <div><UiButton variant="solid" type="submit" :loading="busy === 'ngrok'" icon="lucide:check">Save ngrok settings</UiButton></div>
            </form>
          </div>
        </template>
        <UiEmpty v-else icon="lucide:unplug" title="ngrok isn't available" :text="remote.ngrok.error || 'This server build has no ngrok feature.'" />
      </UiCard>
    </UiSection>

    <!-- NetBird -->
    <UiSection title="NetBird" description="Private peer-to-peer mesh access; there is no public funnel mode.">
      <UiCard>
        <div v-if="remote.netbird.loading && !remote.netbird.status" class="text-[13px] text-muted">Checking NetBird…</div>
        <template v-else>
          <p v-if="remote.netbird.error" class="mb-3 text-[13px] text-danger">{{ remote.netbird.error }}</p>
          <div v-if="remote.netbird.status?.installed !== false" class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <UiBadge :tone="remote.netbird.status?.netbird_up ? 'success' : 'warning'" dot>{{ remote.netbird.status?.netbird_up ? 'Connected' : 'Not connected' }}</UiBadge>
              <span v-if="remote.netbird.status?.peer_ip" class="font-mono">{{ remote.netbird.status.peer_ip }}</span>
              <span v-if="remote.netbird.status?.dns_name" class="font-mono">{{ remote.netbird.status.dns_name }}</span>
            </div>
            <UiSegmented
              :model-value="remote.netbird.status?.mode || 'off'"
              :options="[{ value: 'off', label: 'Off' }, { value: 'serve', label: 'Serve' }]"
              :disabled="busy === 'netbird:off' || busy === 'netbird:serve'"
              @update:model-value="(m: string | number | undefined) => setMode('netbird', String(m))"
            />
            <a v-if="remote.netbird.status?.url" :href="remote.netbird.status.url" target="_blank" rel="noopener" class="break-all font-mono text-[13px] text-accent">{{ remote.netbird.status.url }}</a>
          </div>
          <div v-else class="flex flex-wrap items-center gap-3">
            <span class="text-[13px] text-muted">The <code class="font-mono">netbird</code> CLI wasn't found on this machine.</span>
            <a href="https://docs.netbird.io/how-to/installation" target="_blank" rel="noopener" class="press inline-flex h-9 items-center gap-1.5 rounded-pill border border-line bg-surface-2 px-3.5 text-sm font-medium text-fg">Install NetBird</a>
            <UiButton size="sm" icon="lucide:rotate-ccw" @click="loadRemote('netbird')">Re-check</UiButton>
          </div>
        </template>
      </UiCard>
    </UiSection>

    <!-- Cloudflare Tunnel -->
    <UiSection title="Cloudflare Tunnel" description="Public HTTPS through a Cloudflare-managed tunnel.">
      <UiCard>
        <div v-if="remote.cloudflare.loading && !remote.cloudflare.status" class="text-[13px] text-muted">Checking Cloudflare Tunnel…</div>
        <template v-else-if="!remote.cloudflare.unsupported">
          <p v-if="remote.cloudflare.error" class="mb-3 text-[13px] text-danger">{{ remote.cloudflare.error }}</p>
          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2/60 p-3">
              <div>
                <p class="text-sm font-medium text-fg">Tunnel is {{ cfForm.enabled ? 'enabled' : 'disabled' }}</p>
                <p class="text-[13px] text-muted">{{ remote.cloudflare.status?.token_source === 'config' ? 'Token stored in config' : 'No token configured yet' }}</p>
              </div>
              <UiButton size="sm" :loading="busy === 'cloudflare'" @click="toggleCloudflare">{{ cfForm.enabled ? 'Disable' : 'Enable' }}</UiButton>
            </div>
            <form class="flex flex-col gap-3" @submit.prevent="saveCloudflare">
              <UiField label="Tunnel token" hint="Leave blank to keep the current token.">
                <UiInput v-model="cfForm.token" type="password" placeholder="Cloudflare tunnel token" />
              </UiField>
              <UiField label="Hostname" hint="The public hostname routed through the tunnel.">
                <UiInput v-model="cfForm.hostname" placeholder="gateway.example.com" />
              </UiField>
              <div v-if="remote.cloudflare.status?.public_url" class="text-[13px]">
                <span class="text-faint">Public URL</span>
                <a :href="remote.cloudflare.status.public_url" target="_blank" rel="noopener" class="block break-all font-mono text-accent">{{ remote.cloudflare.status.public_url }}</a>
              </div>
              <p v-if="remote.cloudflare.status?.passkey_warning" class="text-[13px] text-warning">{{ remote.cloudflare.status.passkey_warning }}</p>
              <div><UiButton variant="solid" type="submit" :loading="busy === 'cloudflare'" icon="lucide:check">Save tunnel settings</UiButton></div>
            </form>
          </div>
        </template>
        <UiEmpty v-else icon="lucide:unplug" title="Cloudflare Tunnel isn't available" :text="remote.cloudflare.error || 'This server build has no Cloudflare Tunnel feature.'" />
      </UiCard>
    </UiSection>
  </div>
</template>
