// Composable face of the command registry: reactive version so the palette refreshes when features
// register commands at runtime. Pure matching/registry lives in ~/utils/commands.
import { getCurrentScope, onScopeDispose, ref } from 'vue'
import { commandRegistry, type CommandSource, type PaletteCommand } from '~/utils/commands'

const version = ref(0)

export function useCommands() {
  function register(input: PaletteCommand | PaletteCommand[]) {
    const remove = commandRegistry.register(input)
    version.value++
    let active = true
    const off = () => {
      if (!active) return
      active = false
      remove()
      version.value++
    }
    if (getCurrentScope()) onScopeDispose(off)
    return off
  }

  function registerSource(source: CommandSource) {
    const remove = commandRegistry.registerSource(source)
    version.value++
    let active = true
    const off = () => {
      if (!active) return
      active = false
      remove()
      version.value++
    }
    if (getCurrentScope()) onScopeDispose(off)
    return off
  }

  return {
    version,
    register,
    registerSource,
    list: () => { void version.value; return commandRegistry.list() },
    collect: (query: string) => { void version.value; return commandRegistry.collect(query) },
  }
}
