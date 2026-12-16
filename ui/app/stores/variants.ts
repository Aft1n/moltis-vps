// Answer variants persisted per session in IndexedDB via core/persist.
import { defineStore } from 'pinia'
import { reactive } from 'vue'
import { del as idbDel, get as idbGet, set as idbSet } from '~/core/persist'
import {
  activeVariant, appendVariant, sanitizeVariantSet, stepVariant, variantKey, variantLookupKeys,
  type VariantMessage, type VariantSet,
} from '~/utils/variants'

const storeKey = (sessionKey: string) => `variants:${sessionKey}`

export const useVariantsStore = defineStore('variants', () => {
  const sessions = reactive<Record<string, Record<string, VariantSet>>>({})
  const loaded = new Set<string>()
  const loading = new Map<string, Promise<void>>()
  const warned = new Set<string>()

  async function load(sessionKey: string): Promise<void> {
    if (loaded.has(sessionKey)) return
    const inflight = loading.get(sessionKey)
    if (inflight) return inflight
    const p = (async () => {
      const env = await idbGet<Record<string, unknown>>(storeKey(sessionKey))
      const bucket: Record<string, VariantSet> = {}
      for (const [k, v] of Object.entries(env?.data ?? {})) {
        const set = sanitizeVariantSet(v)
        if (set) bucket[k] = set
      }
      if (Object.keys(bucket).length) sessions[sessionKey] = bucket
      loaded.add(sessionKey)
    })().finally(() => { loading.delete(sessionKey) })
    loading.set(sessionKey, p)
    return p
  }

  function locate(sessionKey: string, msg: VariantMessage): { key: string; set: VariantSet } | null {
    const bucket = sessions[sessionKey]
    if (!bucket) return null
    for (const key of variantLookupKeys(msg)) {
      const set = bucket[key]
      if (set?.variants.length) return { key, set }
    }
    return null
  }

  function get(sessionKey: string, msg: VariantMessage): VariantSet | undefined {
    return locate(sessionKey, msg)?.set
  }

  function display(sessionKey: string, msg: VariantMessage): string {
    return activeVariant(get(sessionKey, msg), msg.text ?? '')
  }

  async function persist(sessionKey: string): Promise<void> {
    await idbSet(storeKey(sessionKey), sessions[sessionKey] ?? {})
  }

  /** Append a regenerated answer to the slot's existing variants and make it active. */
  async function regenerate(sessionKey: string, msg: VariantMessage, previous: string[], newText: string): Promise<VariantSet | null> {
    let set = previous.length ? sanitizeVariantSet({ variants: previous, active: previous.length - 1 }) : null
    set = appendVariant(set, newText)
    if (!set) return null
    const bucket = sessions[sessionKey] ?? (sessions[sessionKey] = {})
    bucket[variantKey(msg)] = set
    await persist(sessionKey)
    return set
  }

  /** Replace a slot's variants directly (used by tests/import paths). */
  async function setFor(sessionKey: string, msg: VariantMessage, texts: string[], active?: number): Promise<VariantSet | null> {
    const set = sanitizeVariantSet({ variants: texts, active: active ?? texts.length - 1, updatedAt: Date.now() })
    if (!set) return null
    const bucket = sessions[sessionKey] ?? (sessions[sessionKey] = {})
    bucket[variantKey(msg)] = set
    await persist(sessionKey)
    return set
  }

  function step(sessionKey: string, msg: VariantMessage, delta: number): VariantSet | undefined {
    const hit = locate(sessionKey, msg)
    if (!hit) return undefined
    const next = stepVariant(hit.set, delta)
    if (next === hit.set) return hit.set
    sessions[sessionKey]![hit.key] = next
    void persist(sessionKey)
    return next
  }

  /** True the first time a session switches variants (drives the one-time context warning). */
  function warnOnce(sessionKey: string): boolean {
    if (warned.has(sessionKey)) return false
    warned.add(sessionKey)
    return true
  }

  /** Carry variants to a forked/replacement session key (rewind/undo/regenerate keep the prefix). */
  async function copySession(from: string, to: string): Promise<void> {
    const src = sessions[from]
    if (!src || !Object.keys(src).length) return
    sessions[to] = JSON.parse(JSON.stringify(src)) as Record<string, VariantSet>
    loaded.add(to)
    await persist(to)
  }

  async function removeSession(sessionKey: string): Promise<void> {
    delete sessions[sessionKey]
    loaded.add(sessionKey)
    await idbDel(storeKey(sessionKey))
  }

  return { sessions, load, get, display, regenerate, setFor, step, warnOnce, copySession, removeSession }
})
