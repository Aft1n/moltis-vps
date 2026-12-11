import { onScopeDispose, shallowRef, watch } from 'vue'
import { moltis } from '~/core/rpc'
import { createConnectionIndicator, type ConnectionView } from '~/utils/connectionIndicator'

/** Debounced connection view: silent for short blips, 4 s before "reconnecting", instant hide. */
export function useConnectionView() {
  const online = useOnline()
  const view = shallowRef<ConnectionView>('hidden')
  const indicator = createConnectionIndicator({ emit: (next) => { view.value = next } })
  watch(
    () => [moltis.state.status, moltis.state.everConnected, online.value] as const,
    ([status, everConnected, on]) => indicator.update({ status, everConnected, online: on }),
    { immediate: true },
  )
  onScopeDispose(() => indicator.dispose())
  return view
}
