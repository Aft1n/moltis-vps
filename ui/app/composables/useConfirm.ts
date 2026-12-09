export interface ConfirmOptions {
  title: string
  text?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

interface ConfirmRequest extends ConfirmOptions {
  resolve: (ok: boolean) => void
}

const current = shallowRef<ConfirmRequest | null>(null)

function confirm(opts: ConfirmOptions): Promise<boolean> {
  current.value?.resolve(false)
  return new Promise((resolve) => {
    current.value = { ...opts, resolve }
  })
}

function settle(ok: boolean) {
  current.value?.resolve(ok)
  current.value = null
}

/** `if (await useConfirm().confirm({ title: 'Delete?', danger: true })) ...`. Rendered by <UiConfirmHost>. */
export function useConfirm() {
  return { confirm, current, settle }
}
