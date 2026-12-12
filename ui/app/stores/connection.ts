import { defineStore } from 'pinia'
import { api } from '~/core/api'
import { delSync, loadSync, saveSync } from '~/core/persist'
import { moltis } from '~/core/rpc'

export interface AuthStatus {
  auth_disabled: boolean
  authenticated: boolean
  has_passkeys: boolean
  has_password: boolean
  setup_required: boolean
  setup_complete: boolean
  setup_code_required: boolean
  webauthn_available: boolean
  [k: string]: unknown
}

const AUTH_KEY = 'auth'
const BOOT_KEY = 'bootstrap'

/** Auth state + gateway connection + bootstrap snapshot (identity, models, counts). */
export const useConnection = defineStore('connection', () => {
  const auth = ref<AuthStatus | null>(null)
  const bootstrap = ref<any>(null)
  const ready = ref(false)
  // True while the screen still shows cached boot state that a background refresh has not replaced.
  const stale = ref(false)

  const status = computed(() => moltis.state.status)
  const serverVersion = computed(() => moltis.state.server?.version as string | undefined)
  const identity = computed(() => bootstrap.value?.identity ?? { name: 'Moltis', emoji: '🤖' })
  const models = computed<any[]>(() => bootstrap.value?.models ?? [])
  const counts = computed<Record<string, number>>(() => bootstrap.value?.counts ?? {})

  /** Synchronous first paint: cached auth + bootstrap before any network call. */
  function hydrate() {
    const cachedAuth = loadSync<AuthStatus>(AUTH_KEY)
    const cachedBoot = loadSync<any>(BOOT_KEY)
    if (cachedAuth && !auth.value) auth.value = cachedAuth
    if (cachedBoot && !bootstrap.value) bootstrap.value = cachedBoot
    if (cachedAuth || cachedBoot) stale.value = true
  }

  async function refreshAuth() {
    auth.value = await api<AuthStatus>('/api/auth/status')
    if (auth.value) saveSync(AUTH_KEY, auth.value)
    return auth.value
  }

  async function refreshBootstrap() {
    try {
      bootstrap.value = await api('/api/bootstrap')
      saveSync(BOOT_KEY, bootstrap.value)
      stale.value = false
    } catch { /* offline: keep the cached snapshot */ }
  }

  /** Call once at app start (route middleware does). Cached state is usable before this resolves. */
  async function init() {
    if (ready.value) return
    hydrate()
    ready.value = true
    // No cache at all: still wait for auth so the first-run login/setup gate stays correct.
    if (!auth.value) {
      try { await refreshAuth() } catch { auth.value = null }
    } else {
      refreshAuth().catch(() => {})
    }
    if (auth.value && (auth.value.authenticated || auth.value.auth_disabled)) void connect()
  }

  async function connect() {
    await refreshBootstrap()
    moltis.connect()
    // Every reconnect clears the stale boot snapshot in the background.
    moltis.onReady(() => { refreshBootstrap().catch(() => {}) })
    moltis.on('models.updated', () => refreshBootstrap())
    moltis.on('auth.credentials_changed', () => { refreshAuth().catch(() => {}) })
  }

  // The socket stopped for good because the session is gone: drop the cached snapshot so the
  // login gate shows again instead of a UI that looks signed in but receives nothing.
  watch(status, (s) => {
    if (s !== 'unauthorized') return
    if (auth.value) auth.value = { ...auth.value, authenticated: false }
    delSync(AUTH_KEY)
  })

  async function login(password: string) {
    await api('/api/auth/login', { method: 'POST', body: { password } })
    await refreshAuth()
    await connect()
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
    moltis.close()
    delSync(AUTH_KEY)
    auth.value = null
    await refreshAuth().catch(() => {})
  }

  return { auth, bootstrap, ready, stale, status, serverVersion, identity, models, counts, refreshAuth, refreshBootstrap, init, connect, login, logout }
})
