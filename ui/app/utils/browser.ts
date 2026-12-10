// Browser-control helpers for the gateway `browser.request` RPC.
// Schema: crates/browser/src/types.rs (BrowserAction, BrowserRequest, BrowserResponse).
// Screenshots are PNG data URIs captured at `screenshot_scale` (device scale factor),
// so screenshot pixels = CSS viewport pixels × scale.

export type BrowserKey = 'Enter' | 'Tab' | 'Escape' | 'Backspace'

export type BrowserAction =
  | { action: 'navigate'; url: string }
  | { action: 'screenshot'; full_page?: boolean; highlight_ref?: number }
  | { action: 'snapshot' }
  | { action: 'click'; ref_: number }
  | { action: 'type'; ref_: number; text: string }
  | { action: 'scroll'; ref_?: number; x?: number; y?: number }
  | { action: 'evaluate'; code: string }
  | { action: 'get_url' }
  | { action: 'get_title' }
  | { action: 'back' }
  | { action: 'forward' }
  | { action: 'refresh' }

export interface BrowserRefElementBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface BrowserRefElement {
  ref_: number
  tag: string
  role?: string | null
  text?: string | null
  href?: string | null
  placeholder?: string | null
  value?: string | null
  aria_label?: string | null
  visible: boolean
  interactive: boolean
  bounds?: BrowserRefElementBounds | null
}

export interface BrowserSnapshot {
  url: string
  title: string
  content?: string | null
  elements: BrowserRefElement[]
  viewport: { width: number; height: number }
}

export interface BrowserResponse {
  success: boolean
  session_id: string
  sandboxed?: boolean
  error?: string | null
  screenshot?: string | null
  screenshot_scale?: number | null
  snapshot?: BrowserSnapshot | null
  result?: unknown
  url?: string | null
  title?: string | null
}

export const CONTINUE_MESSAGE = 'I solved it in the browser, continue.'

/** `continue` emit payload: enough for the chat wiring to post the message and keep the browser session. */
export interface BrowserContinueEvent {
  message: string
  sessionKey?: string
  sessionId?: string
}

/** Response screenshot is already a data URI; tolerate a bare base64 payload too. */
export function screenshotSrc(raw: string): string {
  return raw.startsWith('data:') ? raw : `data:image/png;base64,${raw}`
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

/**
 * Element under a CSS-viewport point. The snapshot assigns one ref per visible
 * interactive element and returns getBoundingClientRect bounds, also CSS pixels.
 */
export function pickElement(elements: BrowserRefElement[], x: number, y: number): BrowserRefElement | null {
  let best: BrowserRefElement | null = null
  let bestArea = Number.POSITIVE_INFINITY
  for (const el of elements) {
    const b = el.bounds
    if (!el.visible || !b) continue
    if (x < b.x || y < b.y || x > b.x + b.width || y > b.y + b.height) continue
    const area = b.width * b.height
    if (area < bestArea && (el.interactive || !best)) {
      best = el
      bestArea = area
    }
  }
  return best
}

/** Ref of the currently focused element (after a snapshot tagged it), or null. */
export const ACTIVE_REF_SCRIPT = `(() => {
  const el = document.activeElement;
  const host = el && (el.getAttribute('data-moltis-ref') || el.closest?.('[data-moltis-ref]')?.getAttribute('data-moltis-ref'));
  return host ? Number(host) : null;
})()`

/**
 * Point click fallback when no snapshot element matches: a ref'd ancestor, else a
 * direct .click(). Logged as a shortcut in docs/BROWSER-UI.md: synthetic clicks
 * are untrusted, so they miss handlers that require trusted input.
 */
export function pointClickScript(x: number, y: number): string {
  const cx = Number(x.toFixed(2))
  const cy = Number(y.toFixed(2))
  return `(() => {
  const el = document.elementFromPoint(${cx}, ${cy});
  if (!el) return null;
  const host = el.closest?.('[data-moltis-ref]');
  if (host) return Number(host.getAttribute('data-moltis-ref'));
  el.click?.();
  return -1;
})()`
}

/**
 * Key presses have no `key` action in browser.request (only type/click/scroll/
 * evaluate), so this sends an evaluate script. Synthetic KeyboardEvents are
 * untrusted; the script therefore performs the default action itself.
 */
export function keyScript(key: BrowserKey): string {
  return `(() => {
  const el = document.activeElement || document.body;
  const codes = { Enter: ['Enter', 13], Tab: ['Tab', 9], Escape: ['Escape', 27], Backspace: ['Backspace', 8] };
  const info = codes['${key}'];
  const opts = { key: '${key}', code: info[0], keyCode: info[1], which: info[1], bubbles: true, cancelable: true, composed: true };
  el.dispatchEvent(new KeyboardEvent('keydown', opts));
  if ('${key}' === 'Enter') {
    if (el.tagName === 'TEXTAREA' || el.isContentEditable) document.execCommand('insertLineBreak');
    else { const form = el.form || el.closest?.('form'); if (form && form.requestSubmit) form.requestSubmit(); }
  } else if ('${key}' === 'Tab') {
    const items = Array.from(document.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter((n) => n.offsetParent !== null);
    const next = items[(items.indexOf(el) + 1) % items.length];
    if (next) next.focus();
  } else if ('${key}' === 'Backspace') {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      el.setRangeText('', Math.max(0, end === start ? start - 1 : start), end, 'end');
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward', data: null }));
    } else if (el.isContentEditable) document.execCommand('delete');
  } else {
    el.blur?.();
  }
  el.dispatchEvent(new KeyboardEvent('keyup', opts));
  return true;
})()`
}
