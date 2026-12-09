<script setup lang="ts">
// The signature avatar: a sphere of dots drawn on a canvas. State changes ease the motion
// parameters toward new targets, so idle → thinking → speaking morphs smoothly.
type OrbState = 'idle' | 'thinking' | 'speaking' | 'listening' | 'error' | 'sleep'
const props = withDefaults(defineProps<{
  state?: OrbState
  size?: number
  /** hue shift in degrees applied to the peach → periwinkle palette */
  hue?: number
  /** 0..1 live audio level (listening/speaking) */
  level?: number
  label?: string
}>(), { state: 'idle', size: 64, hue: 0, level: 0 })

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const { resolved } = useTheme()
const reduced = usePreferredReducedMotion()
const visible = useElementVisibility(canvas)
const docVisible = useDocumentVisibility()

interface Params { speed: number; swirl: number; speak: number; listen: number; err: number; sleep: number; breath: number }
const TARGETS: Record<OrbState, Params> = {
  idle: { speed: 0.25, swirl: 0, speak: 0, listen: 0, err: 0, sleep: 0, breath: 1 },
  thinking: { speed: 1.1, swirl: 1, speak: 0, listen: 0, err: 0, sleep: 0, breath: 0.4 },
  speaking: { speed: 0.45, swirl: 0, speak: 1, listen: 0, err: 0, sleep: 0, breath: 0.3 },
  listening: { speed: 0.3, swirl: 0, speak: 0, listen: 1, err: 0, sleep: 0, breath: 0.3 },
  error: { speed: 0.15, swirl: 0, speak: 0, listen: 0, err: 1, sleep: 0, breath: 0.2 },
  sleep: { speed: 0.06, swirl: 0, speak: 0, listen: 0, err: 0, sleep: 1, breath: 0.6 },
}
const cur: Params = { ...TARGETS[props.state] }
let level = 0

// Fibonacci sphere; fewer dots for small orbs keeps it legible and cheap.
const points = computed(() => {
  const n = Math.round(Math.min(340, Math.max(70, props.size * 1.6)))
  const out: Array<[number, number, number]> = []
  const g = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2
    const r = Math.sqrt(1 - y * y)
    const th = g * i
    out.push([Math.cos(th) * r, y, Math.sin(th) * r])
  }
  return out
})

let raf = 0
let t0 = 0
let last = 0
let angle = 0

function frame(now: number) {
  raf = 0
  const el = canvas.value
  if (!el) return
  const ctx = el.getContext('2d')
  if (!ctx) return
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
  last = now
  const t = (now - t0) / 1000
  const still = reduced.value === 'reduce'

  // ease params toward the target state
  const target = TARGETS[props.state]
  const k = 1 - Math.exp(-dt * 4)
  for (const key of Object.keys(cur) as (keyof Params)[]) cur[key] += (target[key] - cur[key]) * k
  level += ((props.level ?? 0) - level) * (1 - Math.exp(-dt * 12))
  angle += dt * cur.speed * (still ? 0.15 : 1)

  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const S = props.size
  if (el.width !== Math.round(S * dpr)) {
    el.width = Math.round(S * dpr)
    el.height = Math.round(S * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, S, S)

  const light = resolved.value === 'light'
  const motion = still ? 0 : 1
  const breath = 1 + Math.sin(t * (cur.sleep > 0.5 ? 0.9 : 1.6)) * 0.035 * cur.breath * motion
  const R = S * 0.37 * breath * (1 - cur.sleep * 0.1)
  const shake = Math.sin(t * 38) * cur.err * S * 0.012 * motion
  const cx = S / 2 + shake
  const cy = S / 2
  const tilt = 0.38
  const ct = Math.cos(tilt)
  const st = Math.sin(tilt)
  const dotBase = Math.max(0.9, S / 95)

  for (const [px, py, pz] of points.value) {
    const lat = Math.asin(py)
    const a = angle + cur.swirl * Math.sin(py * 3.2 + t * 2.4) * 0.9 * motion
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const x1 = px * ca + pz * sa
    const z1 = -px * sa + pz * ca
    const y2 = py * ct - z1 * st
    const z2 = py * st + z1 * ct

    let wave = 0
    if (cur.speak > 0.01) wave += cur.speak * (0.06 + level * 0.1) * Math.sin(lat * 7 - t * 9) * motion
    if (cur.listen > 0.01) wave += cur.listen * (0.035 + level * 0.16) * Math.sin(t * 7 + (1 - Math.abs(y2)) * 9) * motion
    if (cur.swirl > 0.01) wave += cur.swirl * 0.04 * Math.sin(x1 * 5 + t * 3) * motion
    const r = R * (1 + wave)

    const sx = cx + x1 * r
    const sy = cy + y2 * r
    const depth = (z2 + 1) / 2
    const size = dotBase * (0.45 + 0.85 * depth) * (1 + cur.speak * level * 0.4)
    const alpha = (0.18 + 0.82 * depth) * (1 - cur.sleep * 0.55)

    // palette: peach/amber on top → periwinkle below, shifted by `hue`, pulled to red on error
    const m = (y2 + 1) / 2
    let h = 388 - 156 * m * m + props.hue
    let s = 92 - 14 * m
    let l = (light ? 58 : 72) - (light ? 4 : 0) * m + depth * 6
    if (cur.err > 0.01) {
      h += (366 - h) * cur.err
      s += (88 - s) * cur.err
      l += ((light ? 52 : 64) - l) * cur.err
    }
    ctx.fillStyle = `hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}% / ${alpha.toFixed(3)})`
    ctx.beginPath()
    ctx.arc(sx, sy, size, 0, Math.PI * 2)
    ctx.fill()
  }

  if (visible.value && docVisible.value === 'visible') raf = requestAnimationFrame(frame)
}

function start() {
  if (!raf) raf = requestAnimationFrame(frame)
}
onMounted(() => {
  t0 = performance.now()
  start()
})
watch([visible, docVisible, () => props.state, () => props.size, resolved], () => {
  last = 0
  start()
})
onBeforeUnmount(() => cancelAnimationFrame(raf))

const glow = computed(() => ({
  idle: 'opacity-50', thinking: 'opacity-80 scale-110', speaking: 'opacity-90 scale-110', listening: 'opacity-90 scale-105', error: 'opacity-60', sleep: 'opacity-20',
}[props.state]))
</script>

<template>
  <span
    class="relative inline-grid shrink-0 place-items-center"
    :style="{ width: `${size}px`, height: `${size}px` }"
    role="img"
    :aria-label="label ?? `Assistant ${state}`"
  >
    <span
      aria-hidden="true"
      :class="['absolute inset-[12%] rounded-pill blur-[18px] transition-[opacity,scale,background] duration-700', glow]"
      :style="{ background: state === 'error' ? 'var(--c-danger)' : `radial-gradient(circle at 35% 30%, var(--c-peach), var(--c-accent) 45%, var(--c-periwinkle))`, filter: hue ? `blur(18px) hue-rotate(${hue}deg)` : undefined }"
    />
    <canvas ref="canvas" class="relative" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true" />
  </span>
</template>
