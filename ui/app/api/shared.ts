// Small helpers shared by every app/api/<domain>.ts module. See docs/API-MAP.md ("Shared").
import { createSharedComposable } from '@vueuse/core'
import { shallowRef } from 'vue'
import { api } from '~/core/api'
import { moltis } from '~/core/rpc'
import { useMoltis } from '~/composables/useMoltis'

/** One shared instance per app while at least one component uses it (ref-counted, listeners auto-removed). */
export { createSharedComposable }

/** Human message from any thrown value (RpcFailure, ApiError, Error, string). */
export function errMsg(e: unknown, fallback = 'Something went wrong'): string {
  if (typeof e === 'string') return e || fallback
  if (e && typeof e === 'object' && 'message' in e && typeof e.message === 'string') return e.message || fallback
  return fallback
}

/** Payload as an array: accepts a bare array or `{ [key]: [...] }` (servers mix both shapes). */
export function asArray<T>(payload: unknown, key?: string): T[] {
  if (Array.isArray(payload)) return payload as T[]
  if (key && payload && typeof payload === 'object' && key in payload) {
    const inner: unknown = Reflect.get(payload, key)
    if (Array.isArray(inner)) return inner as T[]
  }
  return []
}

/** Resolves once the gateway socket is connected and subscribed (immediately if it already is). */
export function whenConnected(): Promise<void> {
  if (moltis.state.status === 'connected') return Promise.resolve()
  const { promise, resolve } = Promise.withResolvers<void>()
  const off = moltis.onReady(() => {
    off()
    resolve()
  })
  return promise
}

/**
 * Subscribe to extra server events not in core SUBSCRIBED_EVENTS (subscribe is additive server-side).
 * Re-subscribes on every reconnect. Call inside a component/effect scope.
 */
export function subscribeExtra(events: string[]) {
  const { rpc, onReady } = useMoltis()
  onReady(() => {
    rpc('subscribe', { events }).catch(() => { /* best effort */ })
  })
}

export function uuid(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`
}

/** Last path segment ("media/main/voice-1.webm" -> "voice-1.webm"). */
export const baseName = (path: string) => path.split('/').pop() || path

/** Feature flags and server info injected for the native UI (`GET /api/gon`). Only the fields we use are typed. */
export interface Gon {
  version?: string
  identity?: { name?: string; emoji?: string; theme?: string | null; user_name?: string; soul?: string }
  tts_enabled?: boolean
  stt_enabled?: boolean
  voice_enabled?: boolean
  terminal_enabled?: boolean
  connectors_enabled?: boolean
  graphql_enabled?: boolean
  reasoning_default?: string | null
  vault_status?: string
  update?: { available?: boolean; latest_version?: string; release_url?: string }
  mem?: { process: number; available: number; total: number; localLlamaCpp?: number }
  deploy_platform?: string | null
  git_branch?: string | null
  started_at?: number
  counts?: Record<string, number>
  heartbeat_config?: Record<string, unknown>
  channel_descriptors?: unknown[]
  channels_offered?: string[]
  webhook_profiles?: unknown[]
  sandbox?: Record<string, unknown>
  [k: string]: unknown
}

/** Shared `/api/gon` snapshot (feature flags like tts_enabled, reasoning_default, update, vault_status). */
export const useGon = createSharedComposable(() => {
  const gon = shallowRef<Gon | null>(null)
  async function refresh() {
    try { gon.value = await api<Gon>(`/api/gon?_=${Date.now()}`) } catch { /* keep stale */ }
    return gon.value
  }
  const { onReady, on } = useMoltis()
  onReady(refresh)
  on('update.available', (p: Gon['update']) => { if (gon.value) gon.value = { ...gon.value, update: p } })
  return { gon, refresh }
})
