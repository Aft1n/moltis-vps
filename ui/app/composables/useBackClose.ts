// Back closes an overlay, not the page. Opening pushes one history entry; a Back press pops it
// and lands on the same URL, so nothing navigates and the chat/panel stays exactly as it was.
// Closing from the UI consumes that entry again, so the back stack keeps its original length.
// Nested overlays (panel + image viewer) unwind one Back press at a time, innermost first.
import { onScopeDispose, watch, type Ref } from 'vue'

interface Entry { id: string; close: () => void }
const stack: Entry[] = []
let expected: string | null = null
let listening = false

function listen() {
  if (listening) return
  listening = true
  window.addEventListener('popstate', () => {
    // Our own UI-close already removed the entry; this pop is the bookkeeping, not the user's Back.
    if (expected) { expected = null; return }
    stack.pop()?.close()
  })
}

export function useBackClose(open: Ref<boolean>) {
  if (!import.meta.client) return
  listen()
  const id = Math.random().toString(36).slice(2)
  let pushed = false

  watch(open, (isOpen) => {
    if (isOpen && !pushed) {
      pushed = true
      stack.push({ id, close: () => { if (open.value) open.value = false } })
      history.pushState({ ...(history.state ?? {}), moltisBackClose: id }, '')
      return
    }
    if (!isOpen && pushed) {
      pushed = false
      const i = stack.findIndex((e) => e.id === id)
      if (i !== -1) stack.splice(i, 1)
      if (history.state?.moltisBackClose === id) {
        expected = id
        history.back()
      }
    }
  }, { immediate: true })

  onScopeDispose(() => {
    const i = stack.findIndex((e) => e.id === id)
    if (i !== -1) stack.splice(i, 1)
  })
}
