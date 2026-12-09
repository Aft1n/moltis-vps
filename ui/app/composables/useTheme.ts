export type ThemeMode = 'dark' | 'light' | 'system'

const KEY = 'moltis-theme'

/** Theme preference (persisted) + the resolved scheme. The `theme` plugin applies it to <html>. */
export function useTheme() {
  const mode = useLocalStorage<ThemeMode>(KEY, 'system')
  const prefersLight = usePreferredColorScheme()
  const resolved = computed<'dark' | 'light'>(() =>
    mode.value === 'system' ? (prefersLight.value === 'light' ? 'light' : 'dark') : mode.value,
  )
  function cycle() {
    mode.value = mode.value === 'system' ? 'dark' : mode.value === 'dark' ? 'light' : 'system'
  }
  return { mode, resolved, cycle }
}
