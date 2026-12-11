// The one place that decides when the connection UI may appear. A socket blip must stay silent:
// a reconnecting state is shown only after `RECONNECT_GRACE_MS` of continuous disconnection, and
// hides the instant the socket is back. Boot and auth bootstrap stay quiet; a real offline
// browser gets an immediate, single "offline" state.
export type ConnStatusLike = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'unauthorized'
export type ConnectionView = 'hidden' | 'offline' | 'reconnecting' | 'unauthorized'

export const RECONNECT_GRACE_MS = 4000

export interface ConnectionInput {
  status: ConnStatusLike
  /** False until the socket has completed one hello; before that there is nothing to reconnect. */
  everConnected: boolean
  online: boolean
}

export interface ConnectionIndicatorOptions {
  emit: (view: ConnectionView) => void
  graceMs?: number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (timer: unknown) => void
}

export function createConnectionIndicator(options: ConnectionIndicatorOptions) {
  const graceMs = options.graceMs ?? RECONNECT_GRACE_MS
  const later = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const cancel = options.clearTimer ?? ((timer) => clearTimeout(timer as number))
  let input: ConnectionInput = { status: 'idle', everConnected: false, online: true }
  let view: ConnectionView = 'hidden'
  let timer: unknown = null
  let disposed = false

  const stop = () => { if (timer !== null) { cancel(timer); timer = null } }
  const set = (next: ConnectionView) => { if (next !== view) { view = next; options.emit(next) } }
  const disconnected = () => input.online && input.status === 'reconnecting' && input.everConnected

  // The grace timer fires while the socket is still down: promote to the reconnecting banner.
  const grace = () => {
    timer = null
    if (disposed) return
    if (disconnected()) return set('reconnecting')
    update(input)
  }

  function update(next: ConnectionInput) {
    input = next
    if (disposed) return
    if (!input.online) { stop(); return set('offline') }
    if (input.status === 'unauthorized') { stop(); return set('unauthorized') }
    if (!disconnected()) { stop(); return set('hidden') }
    // Already shown, or the first blip: start the 4 s clock exactly once.
    if (timer === null && view !== 'reconnecting') timer = later(grace, graceMs)
  }

  return {
    update,
    dispose() { disposed = true; stop() },
    get view() { return view },
  }
}
