// Global keyboard shortcuts (one place for the key map, the handler and the labels shown in tooltips).
import { NAV } from '~/nav'

export interface ShortcutHint {
  keys: string // e.g. 'mod+k'
  label: string
}

const isMac = () => typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent)

/** Platform-aware label for a bind string: 'mod+k' -> '⌘K' / 'Ctrl+K'. */
export function shortcutLabel(bind: string): string {
  const mod = isMac() ? '⌘' : 'Ctrl+'
  return bind
    .split('+')
    .map((part) => {
      if (part === 'mod') return mod
      if (part === 'shift') return isMac() ? '⇧' : 'Shift'
      if (part === 'alt') return isMac() ? '⌥' : 'Alt'
      if (part === ',') return ','
      if (part === '\\') return '\\'
      if (part === 'enter') return 'Enter'
      return part.toUpperCase()
    })
    .join(isMac() ? '' : '+')
}

const NAV_INDEX_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

/** Shortcut bind for a nav route, derived from its position in NAV (mod+1..mod+9). */
export function navShortcut(to: string): string | null {
  const i = NAV.findIndex((n) => n.to === to)
  const k = NAV_INDEX_KEYS[i]
  return k ? `mod+${k}` : null
}

export const SHORTCUTS = {
  newChat: 'mod+n',
  search: 'mod+k',
  quickAsk: 'mod+.',
  settings: 'mod+,',
  sidebar: 'mod+b',
  composer: 'mod+enter',
} as const

function matches(e: KeyboardEvent, bind: string): boolean {
  const parts = bind.split('+')
  const mod = parts.includes('mod')
  const shift = parts.includes('shift')
  const alt = parts.includes('alt')
  const key = parts.at(-1)!
  if (mod !== (e.metaKey || e.ctrlKey)) return false
  if (shift !== e.shiftKey) return false
  if (alt !== e.altKey) return false
  return e.key.toLowerCase() === key.toLowerCase()
}

/**
 * Install the global shortcut handler. Call once from the app shell.
 * `toggleSidebar` is a shell concern passed in by the layout; ⌘K opens the global command palette.
 */
export function useShortcuts(opts: { toggleSidebar?: () => void } = {}) {
  const router = useRouter()
  function onKeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing) return
    const target = e.target as HTMLElement | null
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)

    // Shortcuts that must also work while typing in the composer/inputs.
    if (matches(e, SHORTCUTS.newChat) || matches(e, SHORTCUTS.search) || matches(e, SHORTCUTS.quickAsk) || matches(e, SHORTCUTS.settings) || matches(e, SHORTCUTS.sidebar)) {
      e.preventDefault()
      if (matches(e, SHORTCUTS.newChat)) { void router.push('/'); return }
      if (matches(e, SHORTCUTS.search)) { window.dispatchEvent(new CustomEvent('moltis:open-palette')); return }
      if (matches(e, SHORTCUTS.quickAsk)) { window.dispatchEvent(new CustomEvent('moltis:open-quick-ask')); return }
      if (matches(e, SHORTCUTS.settings)) { void router.push('/settings'); return }
      opts.toggleSidebar?.()
      return
    }
    if (typing) return

    // Plain keys while not typing.
    if (e.key === '/') { e.preventDefault(); window.dispatchEvent(new CustomEvent('moltis:focus-composer')); return }
    if (e.key === 'Escape') { window.dispatchEvent(new CustomEvent('moltis:escape')); return }

    const navKey = NAV_INDEX_KEYS.find((k) => matches(e, `mod+${k}`))
    if (navKey) {
      const item = NAV[Number(navKey) - 1]
      if (item) { e.preventDefault(); void router.push(item.to) }
    }
  }
  onMounted(() => window.addEventListener('keydown', onKeydown))
  onScopeDispose(() => window.removeEventListener('keydown', onKeydown))
}
