#!/usr/bin/env node
// Renders the dot-orb app icon to PNG/SVG with plain Node (zlib only, no deps).
// Usage: node scripts/make-icons.mjs  → writes public/icons/* and public/favicon.svg
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const outDir = join(root, 'icons')
mkdirSync(outDir, { recursive: true })

const BG = [29, 26, 23] // warm graphite, matches --c-bg (dark)

// ── colour helpers ──
function hsl(h, s, l) {
  s /= 100; l /= 100
  const k = (n) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}

// ── the orb: same maths as UiOrb.vue, one frozen frame ──
function orbDots(n = 260) {
  const g = Math.PI * (3 - Math.sqrt(5))
  const tilt = 0.38, a = 0.6
  const dots = []
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2
    const r = Math.sqrt(1 - y * y)
    const th = g * i
    const px = Math.cos(th) * r, pz = Math.sin(th) * r
    const x1 = px * Math.cos(a) + pz * Math.sin(a)
    const z1 = -px * Math.sin(a) + pz * Math.cos(a)
    const y2 = y * Math.cos(tilt) - z1 * Math.sin(tilt)
    const z2 = y * Math.sin(tilt) + z1 * Math.cos(tilt)
    const depth = (z2 + 1) / 2
    const m = (y2 + 1) / 2
    dots.push({ x: x1, y: y2, depth, color: hsl((388 - 156 * m * m) % 360, 92 - 14 * m, 72 + depth * 6), alpha: 0.18 + 0.82 * depth })
  }
  return dots.sort((p, q) => p.depth - q.depth)
}
const DOTS = orbDots()

/**
 * @param size  pixel size
 * @param opts.bg       fill background (rounded square unless fullBleed)
 * @param opts.scale    orb radius as a fraction of size
 * @param opts.mono     white dots only (notification badge)
 */
function render(size, { bg = true, fullBleed = false, scale = 0.33, mono = false, glow = true } = {}) {
  const px = new Float32Array(size * size * 4) // premultiplied RGBA 0..1
  const blend = (i, r, g, b, a) => {
    px[i] = r * a + px[i] * (1 - a)
    px[i + 1] = g * a + px[i + 1] * (1 - a)
    px[i + 2] = b * a + px[i + 2] * (1 - a)
    px[i + 3] = a + px[i + 3] * (1 - a)
  }
  const c = size / 2
  const radius = fullBleed ? 0 : size * 0.225
  if (bg) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      // rounded-rect coverage
      let cov = 1
      if (radius) {
        const dx = Math.max(radius - x - 0.5, 0, x + 0.5 - (size - radius))
        const dy = Math.max(radius - y - 0.5, 0, y + 0.5 - (size - radius))
        cov = Math.min(1, Math.max(0, radius - Math.hypot(dx, dy) + 0.5))
      }
      if (cov <= 0) continue
      // faint warm vignette
      const v = 1 - Math.hypot(x - c, y - c * 0.8) / (size * 0.9) * 0.25
      blend((y * size + x) * 4, (BG[0] / 255) * v + 0.012, (BG[1] / 255) * v + 0.008, (BG[2] / 255) * v, cov)
    }
  }
  const R = size * scale
  if (glow && !mono) {
    const gr = R * 1.25
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c) / gr
      if (d >= 1) continue
      const t = (y - (c - gr)) / (2 * gr)
      const tt = Math.min(1, Math.max(0, t)); const col = [255 - 105 * tt, 176 - 16 * tt, 120 + 125 * tt]
      const a = (1 - d) ** 2 * 0.28
      const i = (y * size + x) * 4
      if (!bg && px[i + 3] === 0) blend(i, col[0] / 255, col[1] / 255, col[2] / 255, a * 0.6)
      else blend(i, col[0] / 255, col[1] / 255, col[2] / 255, a)
    }
  }
  const dotBase = Math.max(0.9, (R / 0.37) / 95) * 1.15
  for (const d of DOTS) {
    const sx = c + d.x * R, sy = c + d.y * R
    const r = dotBase * (0.45 + 0.85 * d.depth)
    const [cr, cg, cb] = mono ? [255, 255, 255] : d.color
    const alpha = mono ? 0.35 + 0.65 * d.depth : d.alpha
    for (let y = Math.floor(sy - r - 1); y <= Math.ceil(sy + r + 1); y++) {
      if (y < 0 || y >= size) continue
      for (let x = Math.floor(sx - r - 1); x <= Math.ceil(sx + r + 1); x++) {
        if (x < 0 || x >= size) continue
        const cov = Math.min(1, Math.max(0, r - Math.hypot(x + 0.5 - sx, y + 0.5 - sy) + 0.5))
        if (cov > 0) blend((y * size + x) * 4, cr / 255, cg / 255, cb / 255, cov * alpha)
      }
    }
  }
  // un-premultiply to 8-bit RGBA
  const out = Buffer.alloc(size * size * 4)
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3]
    out[i] = a ? Math.round(Math.min(1, px[i] / a) * 255) : 0
    out[i + 1] = a ? Math.round(Math.min(1, px[i + 1] / a) * 255) : 0
    out[i + 2] = a ? Math.round(Math.min(1, px[i + 2] / a) * 255) : 0
    out[i + 3] = Math.round(a * 255)
  }
  return out
}

// ── minimal PNG encoder ──
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

const targets = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['maskable-512.png', 512, { fullBleed: true, scale: 0.26 }],
  ['maskable-192.png', 192, { fullBleed: true, scale: 0.26 }],
  ['apple-touch-icon.png', 180, { fullBleed: true, scale: 0.3 }],
  ['favicon-32.png', 32, { bg: false, scale: 0.44, glow: false }],
  ['badge-96.png', 96, { bg: false, mono: true, scale: 0.42, glow: false }],
]
for (const [name, size, opts] of targets) {
  writeFileSync(join(outDir, name), png(size, render(size, opts)))
  console.log('wrote', join('public/icons', name))
}

// SVG favicon (also used as the in-app splash/logo) built from the same dots.
const svgDots = DOTS.map((d) => {
  const [r, g, b] = d.color.map(Math.round)
  return `<circle cx="${(32 + d.x * 21).toFixed(2)}" cy="${(32 + d.y * 21).toFixed(2)}" r="${(0.75 * (0.45 + 0.85 * d.depth)).toFixed(2)}" fill="rgb(${r},${g},${b})" fill-opacity="${d.alpha.toFixed(2)}"/>`
}).join('')
writeFileSync(join(root, 'favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="rgb(${BG.join(',')})"/>${svgDots}</svg>\n`)
console.log('wrote public/favicon.svg')
