// Shared "Suggested follow-ups" preference (Settings → Appearance). Auto = on, Off = hidden.
import { useLocalStorage } from '@vueuse/core'
import type { Ref } from 'vue'

let pref: Ref<boolean> | null = null

export function useFollowupsEnabled(): Ref<boolean> {
  pref ??= useLocalStorage<boolean>('moltis-followups', true)
  return pref
}
