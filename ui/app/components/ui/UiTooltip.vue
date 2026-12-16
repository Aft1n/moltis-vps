<script setup lang="ts">
// Hover/focus hint, teleported to <body>: the sidebar rail clips (and stacks under chat content)
// any absolutely-positioned popup, so this measures the trigger and renders a fixed-position layer.
const props = withDefaults(defineProps<{ text: string; side?: 'top' | 'bottom' | 'right' | 'left'; disabled?: boolean }>(), { side: 'top', disabled: false })
const id = useId()
const show = ref(false)
const anchor = useTemplateRef<HTMLElement>('anchor')
const tip = useTemplateRef<HTMLElement>('tip')
const pos = reactive({ top: 0, left: 0 })
let timer: ReturnType<typeof setTimeout> | null = null
let stripped: { el: HTMLElement; title: string } | null = null

/** Tooltip text replaces the native title, so no browser duplicate can show. */
function stripNativeTitle() {
  const el = anchor.value?.firstElementChild as HTMLElement | null
  if (!el || stripped) return
  const title = el.getAttribute('title')
  if (title) { stripped = { el, title }; el.removeAttribute('title') }
}

async function place() {
  await nextTick()
  const a = anchor.value, t = tip.value
  if (!a || !t) return
  const r = a.getBoundingClientRect()
  const w = t.offsetWidth, h = t.offsetHeight, gap = 8, pad = 8
  let top = r.top + r.height / 2 - h / 2
  let left = r.right + gap
  if (props.side === 'top') { left = r.left + r.width / 2 - w / 2; top = r.top - h - gap }
  else if (props.side === 'bottom') { left = r.left + r.width / 2 - w / 2; top = r.bottom + gap }
  else if (props.side === 'left') { left = r.left - w - gap; top = r.top + r.height / 2 - h / 2 }
  const vw = window.innerWidth, vh = window.innerHeight
  if (props.side === 'right' && left + w > vw - pad) left = r.left - w - gap
  if (props.side === 'left' && left < pad) left = r.right + gap
  if (props.side === 'top' && top < pad) top = r.bottom + gap
  if (props.side === 'bottom' && top + h > vh - pad) top = r.top - h - gap
  pos.left = Math.max(pad, Math.min(left, vw - w - pad))
  pos.top = Math.max(pad, Math.min(top, vh - h - pad))
}

function open() {
  if (props.disabled) return
  stripNativeTitle()
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { show.value = true; void place() }, 250)
}
function close() {
  if (timer) { clearTimeout(timer); timer = null }
  show.value = false
}
const reposition = () => { if (show.value) void place() }
useEventListener(window, 'resize', reposition)
useEventListener(window, 'scroll', reposition, { capture: true, passive: true })
onBeforeUnmount(() => {
  close()
  if (stripped) stripped.el.setAttribute('title', stripped.title)
  stripped = null
})
</script>

<template>
  <span
    ref="anchor"
    class="relative inline-flex"
    :aria-describedby="show ? id : undefined"
    @mouseenter="open"
    @mouseleave="close"
    @focusin="open"
    @focusout="close"
  >
    <slot />
  </span>
  <Teleport to="body">
    <Transition name="pop">
      <span
        v-if="show"
        :id="id"
        ref="tip"
        role="tooltip"
        class="pointer-events-none fixed z-[var(--z-tooltip)] w-max max-w-60 rounded-xl bg-fg px-2.5 py-1.5 text-xs font-medium text-bg shadow-lift"
        :style="{ top: `${pos.top}px`, left: `${pos.left}px` }"
      >{{ text }}</span>
    </Transition>
  </Teleport>
</template>
