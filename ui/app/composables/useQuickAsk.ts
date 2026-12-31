// Shared open state for the Quick Ask overlay (⌘., the palette command and shell buttons all reach it).
export function useQuickAsk() {
  const open = useState('moltis-quick-ask-open', () => false)
  const seed = useState('moltis-quick-ask-seed', () => '')
  return {
    open,
    seed,
    openQuickAsk: (text = '') => {
      seed.value = text
      open.value = true
    },
    closeQuickAsk: () => { open.value = false },
  }
}
