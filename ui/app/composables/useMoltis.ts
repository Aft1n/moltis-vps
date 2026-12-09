import { moltis } from '~/core/rpc'

/** Gateway access for components: `const { rpc, on, onReady, state } = useMoltis()`. */
export function useMoltis() {
  const scope = getCurrentScope()
  const offs: Array<() => void> = []
  // Listeners registered through this wrapper are removed when the component/scope is disposed.
  const track = (off: () => void) => {
    offs.push(off)
    if (scope) onScopeDispose(off)
    return off
  }
  return {
    rpc: moltis.rpc.bind(moltis),
    on: <T = any>(event: string, h: Parameters<typeof moltis.on<T>>[1]) => track(moltis.on<T>(event, h)),
    onReady: (h: () => void) => track(moltis.onReady(h)),
    state: moltis.state,
  }
}

/**
 * Load data with an RPC call; refetches on reconnect. `data` is a shallow ref.
 *   const { data, pending, error, refresh } = useRpcQuery('cron.list')
 */
export function useRpcQuery<T = any>(method: string, params: Record<string, unknown> = {}, opts: { refreshOn?: string[] } = {}) {
  const data = shallowRef<T | null>(null)
  const pending = ref(false)
  const error = ref<Error | null>(null)
  async function refresh() {
    pending.value = true
    try {
      data.value = await moltis.rpc<T>(method, params)
      error.value = null
    } catch (e) {
      error.value = e as Error
    } finally {
      pending.value = false
    }
  }
  const { onReady, on } = useMoltis()
  onReady(refresh)
  for (const ev of opts.refreshOn ?? []) on(ev, refresh)
  return { data, pending, error, refresh }
}
