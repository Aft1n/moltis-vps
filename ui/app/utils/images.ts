// Image helpers for chat attachments: shrink photos before they go over the WebSocket (512 KB frame cap).

export interface CompressedImage {
  dataUrl: string
  name: string
  width: number
  height: number
  /** Decoded byte size of the encoded image (not the base64 length). */
  bytes: number
}

export interface CompressOptions {
  /** Longest edge in px after scaling (never upscales). */
  maxEdge?: number
  /** Encoder quality 0..1 for webp/jpeg. */
  quality?: number
}

/** Read any File/Blob as a data URL. */
export function fileToDataUrl(file: Blob): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error ?? new Error('Could not read file'))
  reader.readAsDataURL(file)
  return promise
}

const dataUrlBytes = (dataUrl: string) => Math.round(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4)

// Decodes with EXIF orientation applied: createImageBitmap's 'from-image', or <img> (browsers orient it by default).
async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
  } catch {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.src = url
    try {
      await img.decode()
    } catch {
      URL.revokeObjectURL(url)
      throw new Error('This image format is not supported by your browser')
    }
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) }
  }
}

/**
 * Downscale + re-encode an image (webp, or jpeg where webp encoding is unsupported).
 * Small jpeg/webp files that need no resize are passed through untouched.
 */
export async function compressImage(file: File, { maxEdge = 1600, quality = 0.82 }: CompressOptions = {}): Promise<CompressedImage> {
  const img = await decode(file)
  try {
    const scale = Math.min(1, maxEdge / Math.max(img.width, img.height, 1))
    const width = Math.max(1, Math.round(img.width * scale))
    const height = Math.max(1, Math.round(img.height * scale))
    if (scale === 1 && file.size <= 300 * 1024 && /^image\/(jpeg|webp)$/.test(file.type)) {
      const dataUrl = await fileToDataUrl(file)
      return { dataUrl, name: file.name, width, height, bytes: file.size }
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas is not available')
    ctx.drawImage(img.source, 0, 0, width, height)
    let dataUrl = canvas.toDataURL('image/webp', quality)
    if (!dataUrl.startsWith('data:image/webp')) {
      // JPEG has no alpha: paint transparent pixels white instead of black.
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, width, height)
      dataUrl = canvas.toDataURL('image/jpeg', quality)
    }
    const ext = dataUrl.startsWith('data:image/webp') ? 'webp' : 'jpg'
    const name = `${file.name.replace(/\.[^.]+$/, '') || 'image'}.${ext}`
    return { dataUrl, name, width, height, bytes: dataUrlBytes(dataUrl) }
  } finally {
    img.close()
  }
}
