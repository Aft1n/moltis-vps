// Shared open state for the global command palette (sidebar/header buttons and ⌘K all reach it).
export function useCommandPalette() {
  const open = useState('moltis-command-palette', () => false)
  return {
    open,
    openPalette: () => { open.value = true },
    closePalette: () => { open.value = false },
    togglePalette: () => { open.value = !open.value },
  }
}
