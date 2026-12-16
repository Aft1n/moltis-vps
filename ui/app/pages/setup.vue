<script setup lang="ts">
import { ApiError, api } from '~/core/api'
import { carryPromptQuery } from '~/utils/chatAction'

definePageMeta({ layout: 'blank' })
useHead({ title: 'Welcome' })

const conn = useConnection()
const route = useRoute()
const { rpc, onReady } = useMoltis()
const toast = useToast()

type Step = 'hello' | 'secure' | 'recovery' | 'identity' | 'done'
const needsAuth = computed(() => !!conn.auth?.setup_required)
const step = ref<Step>('hello')
const order: Step[] = ['hello', 'secure', 'identity', 'done']
const stepIndex = computed(() => Math.max(0, order.indexOf(step.value === 'recovery' ? 'secure' : step.value)))

// ── secure ──
const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname) || location.hostname.startsWith('[')
const passkeyAvailable = computed(() => !!conn.auth?.webauthn_available && !!window.PublicKeyCredential && !isIp)
const localhostOnly = computed(() => !!conn.auth?.localhost_only)
const codeRequired = computed(() => !!conn.auth?.setup_code_required)
const method = ref<'passkey' | 'password'>('password')
watchEffect(() => { if (passkeyAvailable.value) method.value = 'passkey' })
const password = ref('')
const confirm = ref('')
const setupCode = ref('')
const passkeyName = ref('')
const saving = ref(false)
const error = ref('')
const recoveryKey = ref('')

const toBuf = (b64: string) => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '='))
  return Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer
}
const toB64 = (buf: ArrayBuffer) => {
  let s = ''
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function checkCode() {
  if (codeRequired.value && !setupCode.value.trim()) {
    error.value = 'Enter the setup code printed in the server log.'
    return false
  }
  return true
}

async function afterAuth() {
  await conn.refreshAuth()
  await conn.connect()
}

async function savePassword() {
  error.value = ''
  if (password.value || !localhostOnly.value) {
    if (password.value.length < 12) return (error.value = 'Use at least 12 characters.')
    if (password.value !== confirm.value) return (error.value = "Those passwords don't match.")
  }
  if (!checkCode()) return
  saving.value = true
  try {
    const body: Record<string, string> = password.value ? { password: password.value } : {}
    if (codeRequired.value) body.setup_code = setupCode.value.trim()
    const res = await api<{ recovery_key?: string } | null>('/api/auth/setup', { method: 'POST', body })
    await afterAuth()
    if (res?.recovery_key) {
      recoveryKey.value = res.recovery_key
      step.value = 'recovery'
    } else step.value = 'identity'
  } catch (e) {
    error.value = e instanceof ApiError ? (typeof e.data === 'string' ? e.data : e.message) : (e as Error).message
  } finally {
    saving.value = false
  }
}

async function registerPasskey() {
  error.value = ''
  if (!checkCode()) return
  saving.value = true
  try {
    const codeBody = codeRequired.value ? { setup_code: setupCode.value.trim() } : {}
    const begin = await api<{ options: { publicKey: Record<string, any> }; challenge_id: string }>('/api/auth/setup/passkey/register/begin', { method: 'POST', body: codeBody })
    const pk = begin.options.publicKey
    pk.challenge = toBuf(pk.challenge)
    pk.user.id = toBuf(pk.user.id)
    for (const c of pk.excludeCredentials ?? []) c.id = toBuf(c.id)
    const cred = await navigator.credentials.create({ publicKey: pk as PublicKeyCredentialCreationOptions }) as PublicKeyCredential | null
    if (!cred) throw new Error('Passkey registration was cancelled.')
    const att = cred.response as AuthenticatorAttestationResponse
    await api('/api/auth/setup/passkey/register/finish', {
      method: 'POST',
      body: {
        challenge_id: begin.challenge_id,
        name: passkeyName.value.trim() || `${navigator.platform || 'This device'} passkey`,
        credential: {
          id: cred.id,
          rawId: toB64(cred.rawId),
          type: cred.type,
          response: { attestationObject: toB64(att.attestationObject), clientDataJSON: toB64(att.clientDataJSON) },
        },
        ...codeBody,
      },
    })
    await afterAuth()
    step.value = 'identity'
  } catch (e) {
    const err = e as Error
    error.value = err.name === 'NotAllowedError' ? 'Passkey registration was cancelled.' : err instanceof ApiError && typeof err.data === 'string' ? err.data : err.message
  } finally {
    saving.value = false
  }
}

// ── identity ──
const EMOJIS = ['🤖', '🦊', '🦉', '🐙', '🐝', '🌱', '🌞', '🪐', '🐳', '🦄', '🐧', '🍄', '⚡', '🔮', '🧭', '🫧']
const userName = ref('')
const agentName = ref('')
const emoji = ref('🤖')
const vibe = ref('')
const identityError = ref('')
onReady(async () => {
  try {
    const id = await rpc<Record<string, string>>('agent.identity.get')
    userName.value ||= id.user_name ?? ''
    if (!agentName.value) agentName.value = id.name && id.name.toLowerCase() !== 'moltis' ? id.name : ''
    if (id.emoji) emoji.value = id.emoji
    vibe.value ||= id.theme ?? ''
  } catch { /* first run: nothing saved yet */ }
})

async function saveIdentity() {
  identityError.value = ''
  if (!userName.value.trim()) return (identityError.value = 'What should I call you?')
  saving.value = true
  try {
    await rpc('agent.identity.update', {
      name: agentName.value.trim() || 'Moltis',
      emoji: emoji.value,
      theme: vibe.value.trim(),
      user_name: userName.value.trim(),
      user_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
    await conn.refreshBootstrap()
    step.value = 'done'
  } catch (e) {
    identityError.value = (e as Error).message || 'Could not save'
  } finally {
    saving.value = false
  }
}

function start() {
  step.value = needsAuth.value ? 'secure' : 'identity'
}
async function finish() {
  await navigateTo({ path: '/welcome', query: carryPromptQuery(route.query) }, { replace: true })
}
function copyRecovery() {
  navigator.clipboard?.writeText(recoveryKey.value).then(() => toast.success('Recovery key copied'))
}

const orb = computed(() => ({ hello: 'speaking', secure: saving.value ? 'thinking' : 'idle', recovery: 'idle', identity: saving.value ? 'thinking' : 'listening', done: 'speaking' }[step.value] as 'idle'))
</script>

<template>
  <div class="flex min-h-full flex-col items-center px-5 py-8 sm:justify-center">
    <div class="flex w-full max-w-md flex-col">
      <div class="mb-6 flex items-center justify-between">
        <UiOrb :state="orb" :size="step === 'hello' || step === 'done' ? 120 : 56" class="transition-[width,height] duration-500" />
        <ol class="flex gap-1.5" aria-label="Setup progress">
          <li
            v-for="(s, i) in order"
            :key="s"
            :aria-current="i === stepIndex ? 'step' : undefined"
            :class="['h-1.5 rounded-pill transition-[width,background-color] duration-500 ease-[var(--ease-spring)]', i === stepIndex ? 'w-7 bg-accent' : i < stepIndex ? 'w-3 bg-accent/50' : 'w-3 bg-line-strong']"
          />
        </ol>
      </div>

      <Transition name="rise" mode="out-in">
        <section v-if="step === 'hello'" key="hello" class="flex flex-col gap-4">
          <h1 class="text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.03em] text-fg">Hi there.<br><span class="text-gradient">Let's get you set up.</span></h1>
          <p class="text-[16px] leading-relaxed text-muted">A couple of quick questions and your assistant is ready. It runs on your own server, so what you share stays yours.</p>
          <UiButton variant="solid" size="lg" icon-right="lucide:arrow-right" class="mt-4 self-start" autofocus @click="start">Let's go</UiButton>
        </section>

        <section v-else-if="step === 'secure'" key="secure" class="flex flex-col gap-5">
          <div>
            <h1 class="text-[1.75rem] font-semibold tracking-tight text-fg">Lock the door</h1>
            <p class="mt-1.5 text-[15px] text-muted">Only you should be able to talk to your assistant.</p>
          </div>
          <UiSegmented
            v-if="passkeyAvailable"
            v-model="method"
            block
            label="Sign-in method"
            :options="[{ value: 'passkey', label: 'Passkey', icon: 'lucide:fingerprint' }, { value: 'password', label: 'Password', icon: 'lucide:key-round' }]"
          />
          <UiField v-if="codeRequired" label="Setup code" hint="Printed in the server log when Moltis started.">
            <UiInput v-model="setupCode" icon="lucide:hash" placeholder="123456" inputmode="numeric" autocomplete="one-time-code" />
          </UiField>

          <form v-if="method === 'password'" class="flex flex-col gap-4" @submit.prevent="savePassword">
            <UiField label="Password" :hint="localhostOnly ? 'Optional on localhost. At least 12 characters if set.' : 'At least 12 characters. A short sentence works great.'">
              <UiInput v-model="password" type="password" autocomplete="new-password" autofocus />
            </UiField>
            <UiField label="Once more">
              <UiInput v-model="confirm" type="password" autocomplete="new-password" />
            </UiField>
            <p v-if="error" role="alert" class="text-sm text-danger">{{ error }}</p>
            <UiButton type="submit" variant="solid" size="lg" block :loading="saving">Continue</UiButton>
          </form>
          <div v-else class="flex flex-col gap-4">
            <p class="text-[15px] leading-relaxed text-muted">Use Face ID, Touch ID, Windows Hello or a security key. No password to remember.</p>
            <UiField label="Name this passkey" hint="Helps you tell devices apart later.">
              <UiInput v-model="passkeyName" placeholder="e.g. My phone" />
            </UiField>
            <p v-if="error" role="alert" class="text-sm text-danger">{{ error }}</p>
            <UiButton variant="solid" size="lg" block icon="lucide:fingerprint" :loading="saving" @click="registerPasskey">Create passkey</UiButton>
          </div>
        </section>

        <section v-else-if="step === 'recovery'" key="recovery" class="flex flex-col gap-4">
          <h1 class="text-[1.75rem] font-semibold tracking-tight text-fg">Save your recovery key</h1>
          <p class="text-[15px] leading-relaxed text-muted">It unlocks your encrypted secrets if you ever forget your password. Keep it somewhere safe. You won't see it again.</p>
          <button type="button" class="press rounded-2xl border border-dashed border-accent/60 bg-accent-soft p-4 text-left font-mono text-[15px] break-all text-fg" @click="copyRecovery">
            {{ recoveryKey }}
            <span class="mt-2 flex items-center gap-1.5 font-sans text-xs text-accent"><Icon name="lucide:copy" class="size-3.5" />Tap to copy</span>
          </button>
          <UiButton variant="solid" size="lg" block class="mt-2" @click="step = 'identity'">I saved it</UiButton>
        </section>

        <section v-else-if="step === 'identity'" key="identity" class="flex flex-col gap-5">
          <div>
            <h1 class="text-[1.75rem] font-semibold tracking-tight text-fg">Nice to meet you</h1>
            <p class="mt-1.5 text-[15px] text-muted">Tell me your name and give me one, too.</p>
          </div>
          <form class="flex flex-col gap-4" @submit.prevent="saveIdentity">
            <UiField label="Your name" required>
              <UiInput v-model="userName" placeholder="e.g. Alice" autocomplete="given-name" autofocus />
            </UiField>
            <UiField label="My name" hint="Leave empty to keep “Moltis”.">
              <UiInput v-model="agentName" placeholder="e.g. Dot, Rex, Juniper" />
            </UiField>
            <div class="flex flex-col gap-2">
              <span class="text-sm font-medium text-fg">Pick my face</span>
              <div class="grid grid-cols-8 gap-1.5" role="radiogroup" aria-label="Emoji">
                <button
                  v-for="e in EMOJIS"
                  :key="e"
                  type="button"
                  role="radio"
                  :aria-checked="emoji === e"
                  :class="['press grid aspect-square place-items-center rounded-xl text-2xl transition-colors', emoji === e ? 'bg-accent-soft ring-2 ring-accent' : 'bg-surface-2 hover:bg-surface-3']"
                  @click="emoji = e"
                >{{ e }}</button>
              </div>
            </div>
            <UiField label="My vibe" hint="A few words: wise owl, chill fox, witty robot…">
              <UiInput v-model="vibe" placeholder="warm, curious, a little nerdy" />
            </UiField>
            <p v-if="identityError" role="alert" class="text-sm text-danger">{{ identityError }}</p>
            <UiButton type="submit" variant="solid" size="lg" block :loading="saving" :disabled="conn.status !== 'connected'">
              {{ conn.status === 'connected' ? 'Continue' : 'Connecting…' }}
            </UiButton>
          </form>
        </section>

        <section v-else key="done" class="flex flex-col gap-4">
          <h1 class="text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.03em] text-fg">
            {{ emoji }} {{ agentName.trim() || 'Moltis' }} is ready<span class="text-gradient">.</span>
          </h1>
          <p class="text-[16px] leading-relaxed text-muted">Want a 20-second tour of what I can do?</p>
          <div v-if="!conn.counts.providers" class="flex items-start gap-3 rounded-2xl bg-warning-soft p-4 text-[14px] text-warning">
            <Icon name="lucide:plug" class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <span>I still need a brain: connect an AI provider in <NuxtLink to="/models" class="font-semibold underline underline-offset-2">Models</NuxtLink>.</span>
          </div>
          <div class="mt-3 flex flex-wrap gap-2">
            <UiButton variant="solid" size="lg" icon-right="lucide:sparkles" autofocus @click="finish">Show me around</UiButton>
            <UiButton variant="ghost" size="lg" to="/">Skip to chat</UiButton>
          </div>
        </section>
      </Transition>
    </div>
  </div>
</template>
