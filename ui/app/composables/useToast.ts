export type ToastTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'accent'

export interface Toast {
  id: number
  title: string
  text?: string
  tone: ToastTone
  duration: number
  action?: { label: string; onSelect: () => void }
  link?: { label: string; to: string }
}

export interface ToastInput {
  title: string
  text?: string
  tone?: ToastTone
  /** ms; 0 keeps it until dismissed */
  duration?: number
  action?: { label: string; onSelect: () => void }
  /** Optional in-app link (e.g. "View memory"). */
  link?: { label: string; to: string }
}

const toasts = ref<Toast[]>([])
let seq = 0

function dismiss(id: number) {
  toasts.value = toasts.value.filter((t) => t.id !== id)
}

function push(input: ToastInput) {
  const toast: Toast = { id: ++seq, tone: 'neutral', duration: 4200, ...input }
  toasts.value = [...toasts.value.slice(-3), toast]
  if (toast.duration > 0) setTimeout(() => dismiss(toast.id), toast.duration)
  return toast.id
}

/** `const toast = useToast(); toast.success('Saved')`. Rendered by <UiToaster> in app.vue. */
export function useToast() {
  return {
    toasts,
    push,
    dismiss,
    success: (title: string, text?: string) => push({ title, text, tone: 'success' }),
    error: (title: string, text?: string) => push({ title, text, tone: 'danger', duration: 6500 }),
    info: (title: string, text?: string) => push({ title, text, tone: 'info' }),
  }
}
