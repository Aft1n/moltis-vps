import { defineStore } from 'pinia'
import { api } from '~/core/api'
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

/** Auth state + gateway connection + bootstrap snapshot (identity, models, counts). */
export const useConnection = defineStore('connection', () => {
  const auth = ref<AuthStatus | null>(null)
  const bootstrap = ref<any>(null)
  const ready = ref(false)

  const status = computed(() => moltis.state.status)
  const serverVersion = computed(() => moltis.state.server?.version as string | undefined)
  const identity = computed(() => bootstrap.value?.identity ?? { name: 'Moltis', emoji: '🤖' })
  const models = computed<any[]>(() => bootstrap.value?.models ?? [])
  const counts = computed<Record<string, number>>(() => bootstrap.value?.counts ?? {})

  async function refreshAuth() {
    auth.value = await api<AuthStatus>('/api/auth/status')
    return auth.value
  }

  async function refreshBootstrap() {
    try { bootstrap.value = await api('/api/bootstrap') } catch { /* keep stale */ }
  }

  /** Call once at app start (route middleware does). Connects the socket when allowed. */
  async function init() {
    if (ready.value) return
    try { await refreshAuth() } catch { auth.value = null }
    if (auth.value && (auth.value.authenticated || auth.value.auth_disabled)) await connect()
    ready.value = true
  }

  async function connect() {
    await refreshBootstrap()
    moltis.connect()
    moltis.on('models.updated', () => refreshBootstrap())
    moltis.on('auth.credentials_changed', () => { refreshAuth() })
  }

  async function login(password: string) {
    await api('/api/auth/login', { method: 'POST', body: { password } })
    await refreshAuth()
    await connect()
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
    moltis.close()
    await refreshAuth().catch(() => {})
  }

  return { auth, bootstrap, ready, status, serverVersion, identity, models, counts, refreshAuth, refreshBootstrap, init, connect, login, logout }
})
