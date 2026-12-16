<script setup lang="ts">
import { ApiError } from '~/core/api'
import { carryPromptQuery } from '~/utils/chatAction'

definePageMeta({ layout: 'blank' })
useHead({ title: 'Sign in' })

const conn = useConnection()
const route = useRoute()
const password = ref('')
const loading = ref(false)
const error = ref('')
const retryIn = ref(0)
const shake = ref(false)

const hasPasskeys = computed(() => !!conn.auth?.has_passkeys)
const showPassword = computed(() => !!conn.auth?.has_password || !hasPasskeys.value)
const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname) || location.hostname.startsWith('[')
const passkeyOk = computed(() => hasPasskeys.value && !!window.PublicKeyCredential)
const orbState = computed(() => (error.value ? 'error' : loading.value ? 'thinking' : password.value ? 'listening' : 'idle'))
const typingLevel = ref(0)
watch(password, () => {
  typingLevel.value = 1
  setTimeout(() => (typingLevel.value = 0), 120)
  error.value = ''
})

const greeting = (() => {
  const h = new Date().getHours()
  return h < 5 ? 'Up late?' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
})()

const timer = useIntervalFn(() => {
  if (retryIn.value > 0) retryIn.value--
  else timer.pause()
}, 1000, { immediate: false })

function fail(msg: string) {
  error.value = msg
  shake.value = true
  setTimeout(() => (shake.value = false), 500)
}

async function submit() {
  if (retryIn.value > 0 || loading.value || !password.value) return
  loading.value = true
  error.value = ''
  try {
    await conn.login(password.value)
    await navigateTo({ path: '/', query: carryPromptQuery(route.query) }, { replace: true })
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) {
      retryIn.value = Math.max(1, Math.ceil(Number(e.data?.retry_after_seconds) || 30))
      timer.resume()
      fail('Too many attempts. Take a breath and try again shortly.')
    } else if (e instanceof ApiError && e.status === 401) {
      fail("That password didn't work.")
    } else {
      fail((e as Error).message || 'Sign in failed')
    }
  } finally {
    loading.value = false
  }
}

// ── passkeys (base64url <-> ArrayBuffer for WebAuthn) ──
const toBuf = (b64: string) => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '='))
  return Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer
}
const toB64 = (buf: ArrayBuffer) => {
  let s = ''
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function passkey() {
  if (isIp) return fail(`Passkeys need a domain name, not ${location.hostname}.`)
  loading.value = true
  error.value = ''
  try {
    const begin = await fetch('/api/auth/passkey/auth/begin', { method: 'POST' })
    if (!begin.ok) throw new Error((await begin.text()) || 'Could not start passkey sign-in')
    const data = await begin.json() as { options: { publicKey: Record<string, any> }; challenge_id: string }
    const pk = data.options.publicKey
    pk.challenge = toBuf(pk.challenge)
    for (const c of pk.allowCredentials ?? []) c.id = toBuf(c.id)
    const cred = await navigator.credentials.get({ publicKey: pk as PublicKeyCredentialRequestOptions }) as PublicKeyCredential | null
    if (!cred) throw new Error('Passkey sign-in was cancelled')
    const r = cred.response as AuthenticatorAssertionResponse
    const finish = await fetch('/api/auth/passkey/auth/finish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challenge_id: data.challenge_id,
        credential: {
          id: cred.id,
          rawId: toB64(cred.rawId),
          type: cred.type,
          response: {
            authenticatorData: toB64(r.authenticatorData),
            clientDataJSON: toB64(r.clientDataJSON),
            signature: toB64(r.signature),
            userHandle: r.userHandle ? toB64(r.userHandle) : null,
          },
        },
      }),
    })
    if (!finish.ok) throw new Error((await finish.text()) || 'Passkey sign-in failed')
    await conn.refreshAuth()
    await conn.connect()
    await navigateTo({ path: '/', query: carryPromptQuery(route.query) }, { replace: true })
  } catch (e) {
    const err = e as Error
    fail(err.name === 'NotAllowedError' ? 'Passkey sign-in was cancelled.' : err.message)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="flex min-h-full flex-col items-center justify-center px-5 py-10">
    <div class="flex w-full max-w-sm flex-col items-center">
      <div class="animate-fade-up">
        <UiOrb :state="orbState" :size="148" :level="typingLevel" label="Moltis" />
      </div>
      <h1 class="mt-6 animate-fade-up text-center text-[2rem] leading-tight font-semibold tracking-[-0.025em] text-fg [animation-delay:60ms]">
        {{ greeting }}<span class="text-gradient">.</span>
      </h1>
      <p class="mt-2 animate-fade-up text-center text-[15px] text-muted [animation-delay:120ms]">Sign in to pick up where you left off.</p>

      <div :class="['mt-8 w-full animate-fade-up [animation-delay:180ms]', shake && 'login-shake']">
        <form v-if="showPassword" class="flex flex-col gap-3" @submit.prevent="submit">
          <UiField :error="error || undefined">
            <UiInput
              v-model="password"
              type="password"
              placeholder="Your password"
              icon="lucide:key-round"
              size="lg"
              autocomplete="current-password"
              autofocus
              aria-label="Password"
            />
          </UiField>
          <UiButton type="submit" variant="solid" size="lg" block :loading="loading" :disabled="retryIn > 0 || !password" icon-right="lucide:arrow-right">
            {{ retryIn > 0 ? `Try again in ${retryIn}s` : 'Sign in' }}
          </UiButton>
        </form>
        <p v-else-if="error" role="alert" class="mb-3 text-center text-sm text-danger">{{ error }}</p>

        <template v-if="passkeyOk">
          <div v-if="showPassword" class="my-5 flex items-center gap-3 text-xs text-faint">
            <span class="h-px flex-1 bg-line" />or<span class="h-px flex-1 bg-line" />
          </div>
          <UiButton :variant="showPassword ? 'soft' : 'solid'" size="lg" block icon="lucide:fingerprint" :loading="loading && !showPassword" @click="passkey">
            Sign in with a passkey
          </UiButton>
        </template>
      </div>
    </div>
    <p class="mt-12 text-center text-xs text-faint">Moltis · your assistant, on your own server</p>
  </div>
</template>

<style scoped>
.login-shake { animation: login-shake 0.45s var(--ease-out); }
@keyframes login-shake {
  20% { transform: translateX(-8px); }
  40% { transform: translateX(7px); }
  60% { transform: translateX(-4px); }
  80% { transform: translateX(2px); }
}
</style>
