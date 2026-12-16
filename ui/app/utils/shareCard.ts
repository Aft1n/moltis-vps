// "Copy as card": render a message (or selection) to a PNG entirely with Canvas 2D.
// No html-to-image / foreignObject: deterministic text layout, rounded card, brand footer.

export interface CardOptions {
  title?: string
  subtitle?: string
  brand?: string
  width?: number
  maxChars?: number
}

const COLORS = {
  bg: '#1d1a17',
  panel: '#272320',
  fg: '#f2eadf',
  muted: '#b9a99a',
  accent: '#f0a04b',
  line: 'rgba(255, 255, 255, 0.12)',
}

const FONT_STACK = '"Bricolage Grotesque Variable", ui-sans-serif, system-ui, -apple-system, sans-serif'

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = Infinity): string[] {
  const out: string[] = []
  for (const paragraph of text.replace(/\r\n/g, '\n').split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean)
    if (!words.length) { out.push(''); continue }
    let line = ''
    const pushLine = () => { if (line) { out.push(line); line = '' } }
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (ctx.measureText(candidate).width <= maxWidth) { line = candidate; continue }
      if (line) { out.push(line); line = '' }
      // A single word wider than the card: break it by characters.
      let chunk = ''
      for (const ch of word) {
        if (ctx.measureText(chunk + ch).width > maxWidth && chunk) { out.push(chunk); chunk = ch }
        else chunk += ch
      }
      line = chunk
    }
    pushLine()
    if (out.length >= maxLines) break
  }
  if (out.length > maxLines) {
    const cut = out.slice(0, maxLines)
    const last = cut[maxLines - 1] ?? ''
    cut[maxLines - 1] = `${last.slice(0, Math.max(0, last.length - 1))}…`
    return cut
  }
  return out
}

export function renderCardCanvas(text: string, opts: CardOptions = {}): HTMLCanvasElement {
  const width = opts.width ?? 1080
  const pad = 56
  const maxText = opts.maxChars ?? 4000
  const body = (text ?? '').trim().slice(0, maxText)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available in this browser')
  const inner = width - pad * 2
  const title = (opts.title ?? '').trim().slice(0, 120)
  const subtitle = (opts.subtitle ?? '').trim().slice(0, 160)
  const brand = (opts.brand ?? 'Moltis').trim()

  ctx.font = `600 34px ${FONT_STACK}`
  const titleLines = title ? wrapText(ctx, title, inner, 2) : []
  ctx.font = `400 22px ${FONT_STACK}`
  const metaLines = subtitle ? wrapText(ctx, subtitle, inner, 2) : []
  ctx.font = `400 30px ${FONT_STACK}`
  const lines = wrapText(ctx, body || '(empty)', inner, 70)

  const titleH = titleLines.length ? titleLines.length * 42 + 18 : 0
  const metaH = metaLines.length ? metaLines.length * 30 + 14 : 0
  const bodyH = lines.length * 46
  const footerH = 44
  const height = Math.max(260, pad * 2 + titleH + metaH + bodyH + 28 + footerH)
  const scale = Math.min(2, 4096 / height)
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  ctx.scale(scale, scale)

  // Card background + hairline border.
  const r = 28
  ctx.fillStyle = COLORS.bg
  ctx.beginPath()
  ctx.roundRect(0, 0, width, height, r)
  ctx.fill()
  ctx.strokeStyle = COLORS.line
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(1, 1, width - 2, height - 2, r)
  ctx.stroke()

  let y = pad
  if (titleLines.length) {
    ctx.fillStyle = COLORS.fg
    ctx.font = `600 34px ${FONT_STACK}`
    ctx.textBaseline = 'top'
    for (const line of titleLines) { ctx.fillText(line, pad, y); y += 42 }
    y += 18
  }
  if (metaLines.length) {
    ctx.fillStyle = COLORS.accent
    ctx.font = `500 22px ${FONT_STACK}`
    for (const line of metaLines) { ctx.fillText(line, pad, y); y += 30 }
    y += 14
  }
  ctx.fillStyle = COLORS.fg
  ctx.font = `400 30px ${FONT_STACK}`
  for (const line of lines) {
    if (line) ctx.fillText(line, pad, y)
    y += 46
  }
  // Footer: brand + timestamp.
  ctx.fillStyle = COLORS.line
  ctx.fillRect(pad, height - pad - footerH + 6, inner, 1)
  ctx.fillStyle = COLORS.muted
  ctx.font = `500 19px ${FONT_STACK}`
  const stamp = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  ctx.fillText(brand, pad, height - pad - 22)
  ctx.textAlign = 'right'
  ctx.fillText(stamp, width - pad, height - pad - 22)
  ctx.textAlign = 'left'
  return canvas
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const { promise, resolve, reject } = Promise.withResolvers<Blob>()
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not render the card'))), 'image/png')
  return promise
}

/** Render the text to a PNG card, copy it to the clipboard, or download the PNG when clipboard images are unavailable. */
export async function copyTextAsCard(text: string, opts: CardOptions = {}): Promise<'copied' | 'downloaded'> {
  try { await document.fonts?.ready } catch { /* system font fallback */ }
  const canvas = renderCardCanvas(text, opts)
  const blob = await canvasBlob(canvas)
  const canWrite = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
  if (canWrite) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      return 'copied'
    } catch { /* permission or unsupported: fall through to download */ }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `moltis-card-${new Date().toISOString().slice(0, 10)}.png`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
  return 'downloaded'
}
