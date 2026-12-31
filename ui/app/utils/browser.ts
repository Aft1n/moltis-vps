// Pure browser-control helpers for the /browser-bridge UI.
// Bridge frames are JPEG data URIs captured at `scale` (device pixel ratio), so
// screenshot pixels = CSS viewport pixels × scale.

export const CONTINUE_MESSAGE = 'I solved it in the browser, continue.'

export const DONE_MESSAGE = 'I completed the browser check / page task in the live browser. The browser and page are still open — continue now using your browser session (take a snapshot or screenshot first).'

/** `continue` emit payload: enough for the chat wiring to post the message and keep the browser session. */
export interface BrowserContinueEvent {
  message: string
  sessionKey?: string
  sessionId?: string
}

/** Response screenshot is already a data URI; tolerate a bare base64 payload too. */
export function screenshotSrc(raw: string): string {
  return raw.startsWith('data:') ? raw : `data:image/jpeg;base64,${raw}`
}

/** Accept http(s)/about: URLs, add https:// to a bare host, reject anything else. */
export function normalizeBrowserUrl(raw: string): string | null {
  const value = raw.trim()
  if (!value || /\s/.test(value)) return null
  if (/^(https?:|about:)/i.test(value)) return value
  if (/^[a-z0-9.-]+(:[0-9]+)?(\/|\?|#|$)/i.test(value) && (value.includes('.') || value.startsWith('localhost')))
    return `https://${value}`
  return null
}

export interface PointRect {
  left: number
  top: number
  width: number
  height: number
}

export interface CssPoint {
  x: number
  y: number
}

/**
 * Map a pointer in client pixels to CSS viewport pixels of a screenshot painted
 * with `object-fit: contain` inside `rect`. Handles letterboxing and non-1x
 * device scale factors; clamps to the CSS viewport so edge clicks stay valid.
 */
export function mapClientToCssPoint(
  rect: PointRect,
  naturalWidth: number,
  naturalHeight: number,
  clientX: number,
  clientY: number,
  scale = 1,
): CssPoint | null {
  if (!(naturalWidth > 0) || !(naturalHeight > 0) || !(rect.width > 0) || !(rect.height > 0)) return null
  const s = scale > 0 ? scale : 1
  const fit = Math.min(rect.width / naturalWidth, rect.height / naturalHeight)
  const paintedW = naturalWidth * fit
  const paintedH = naturalHeight * fit
  const left = rect.left + (rect.width - paintedW) / 2
  const top = rect.top + (rect.height - paintedH) / 2
  const px = (clientX - left) / fit
  const py = (clientY - top) / fit
  const cssW = naturalWidth / s
  const cssH = naturalHeight / s
  return {
    x: Math.min(Math.max(px / s, 0), cssW),
    y: Math.min(Math.max(py / s, 0), cssH),
  }
}

/** Largest box with the image's aspect ratio that fits inside the container. */
export function fitImageBox(containerW: number, containerH: number, naturalW: number, naturalH: number): { width: number; height: number } {
  if (!(containerW > 0) || !(containerH > 0) || !(naturalW > 0) || !(naturalH > 0)) return { width: 0, height: 0 }
  const fit = Math.min(containerW / naturalW, containerH / naturalH)
  return { width: naturalW * fit, height: naturalH * fit }
}

/** Done message the chat sends back to the agent; the browser stays open. */
export function browserDoneDigest(title: string, url: string): string {
  const where = [title && `Page: ${title}`, url && `URL: ${url}`].filter(Boolean).join(' — ')
  return where ? `${DONE_MESSAGE}\n${where}` : DONE_MESSAGE
}

export const VIEWPORT_PRESETS = [
  { value: 'fit', label: 'Fit screen' },
  { value: 'desktop', label: 'Desktop' },
  { value: 'wide', label: 'Wide' },
  { value: 'mobile', label: 'Mobile' },
] as const

export type ViewportPreset = (typeof VIEWPORT_PRESETS)[number]['value']
