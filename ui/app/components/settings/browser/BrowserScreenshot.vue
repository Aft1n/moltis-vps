<script setup lang="ts">
import { useMoltis } from '~/composables/useMoltis'
import { errMsg } from '~/api/shared'

defineProps<{ enabled?: boolean }>()

interface BrowserResponse {
  success: boolean
  session_id: string
  sandboxed?: boolean
  screenshot?: string
  screenshot_scale?: number
  error?: string
  duration_ms: number
}

interface Shot { src: string; sessionId: string; at: Date; bytes: number; scale?: number; durationMs: number }

const { rpc } = useMoltis()
const toast = useToast()
const shot = ref<Shot | null>(null)
const taking = ref(false)
const closing = ref(false)

const pad = (n: number) => String(n).padStart(2, '0')
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
const kb = (bytes: number) => bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(2)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

/** Base64 payload size: 3/4 of the encoded length, minus padding. */
function pngBytes(dataUri: string) {
  const b64 = dataUri.slice(dataUri.indexOf(',') + 1)
  const tail = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return Math.round((b64.length - tail) * 3 / 4)
}

async function takeShot() {
  taking.value = true
  try {
    const res = await rpc<BrowserResponse>(
      'browser.request',
      { action: 'screenshot', browser: 'auto', sandbox: false, timeout_ms: 30_000 },
      90_000,
    )
    if (!res?.success || !res.screenshot) throw new Error(res?.error || 'The browser returned no image.')
    shot.value = {
      src: res.screenshot,
      sessionId: res.session_id,
      at: new Date(),
      bytes: pngBytes(res.screenshot),
      scale: res.screenshot_scale,
      durationMs: res.duration_ms,
    }
    toast.success('Screenshot taken', `${res.duration_ms} ms · ${kb(shot.value.bytes)}`)
  } catch (e) {
    toast.error("Couldn't take a screenshot", errMsg(e, 'The browser service did not answer.'))
  } finally {
    taking.value = false
  }
}

async function closeSession() {
  const s = shot.value
  if (!s) return
  closing.value = true
  try {
    await rpc('browser.request', { action: 'close', session_id: s.sessionId, sandbox: false })
    shot.value = null
    toast.success('Browser session closed')
  } catch (e) {
    toast.error("Couldn't close the session", errMsg(e))
  } finally {
    closing.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <UiButton variant="solid" icon="lucide:camera" :loading="taking" :disabled="enabled === false" @click="takeShot">
        Take a test screenshot
      </UiButton>
      <UiButton v-if="shot" icon="lucide:x" :loading="closing" :disabled="taking" @click="closeSession">
        Close session
      </UiButton>
      <span class="text-[13px] text-faint">
        Starts a throwaway session on the host, captures the current (blank) page and closes with one click.
      </span>
    </div>

    <div v-if="!enabled" class="rounded-xl border border-line bg-surface-2/60 px-3.5 py-3 text-[13px] text-faint">
      The browser tool is off in the config, so requests are refused until it is enabled and Moltis restarts.
    </div>

    <div v-else-if="!shot" class="rounded-xl border border-dashed border-line px-3.5 py-8 text-center">
      <Icon name="lucide:image" class="mx-auto size-6 text-faint" aria-hidden="true" />
      <p class="mt-2 text-[13px] text-faint">No screenshot yet. The image appears here with its timestamp and size.</p>
    </div>

    <template v-else>
      <img :src="shot.src" alt="Browser test screenshot" class="max-w-full rounded-xl border border-line bg-surface-2" :style="{ maxHeight: '360px' }">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-faint">
        <UiBadge tone="success" dot>Captured</UiBadge>
        <span class="font-mono">{{ clock(shot.at) }}</span>
        <span>{{ kb(shot.bytes) }} PNG</span>
        <span>{{ shot.durationMs }} ms</span>
        <span v-if="shot.scale && shot.scale !== 1">×{{ shot.scale }} scale</span>
        <span class="truncate">session <code class="font-mono text-fg">{{ shot.sessionId }}</code></span>
      </div>
    </template>
  </div>
</template>
