// Markdown for chat bubbles: markdown-it (raw HTML escaped) + DOMPurify, safe links, GFM tables, lazy shiki highlighting.
import DOMPurify from 'dompurify'
import MarkdownIt from 'markdown-it'
import type * as ShikiModule from 'shiki'

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false })

// External links open in a new tab without leaking the opener; relative links stay in-app.
md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
  const href = String(tokens[idx]!.attrGet('href') ?? '')
  if (/^(https?:)?\/\//i.test(href)) {
    tokens[idx]!.attrSet('target', '_blank')
    tokens[idx]!.attrSet('rel', 'noopener noreferrer nofollow')
  }
  return self.renderToken(tokens, idx, options)
}

const defaultImage = md.renderer.rules.image!
md.renderer.rules.image = (tokens, idx, options, env, self) => {
  tokens[idx]!.attrSet('loading', 'lazy')
  tokens[idx]!.attrSet('decoding', 'async')
  return defaultImage(tokens, idx, options, env, self)
}

// Code blocks carry the language for `highlightIn()`; content stays escaped plain text until highlighted.
md.renderer.rules.fence = (tokens, idx) => {
  const token = tokens[idx]!
  const lang = (token.info || '').trim().split(/\s+/)[0] || ''
  const safeLang = lang.replace(/[^\w+#.-]/g, '')
  return `<pre class="md-code"><code data-lang="${safeLang}"${safeLang ? ` class="language-${safeLang}"` : ''}>${md.utils.escapeHtml(token.content)}</code></pre>\n`
}

// Tables scroll horizontally on phones instead of breaking the bubble.
md.renderer.rules.table_open = () => '<div class="md-table"><table>\n'
md.renderer.rules.table_close = () => '</table></div>\n'

const PURIFY = {
  ADD_ATTR: ['target', 'loading', 'decoding'],
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|\/|#|data:image\/(?:png|jpe?g|gif|webp);base64,)/i,
}

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.getAttribute('target') === '_blank') node.setAttribute('rel', 'noopener noreferrer nofollow')
})

/** Markdown → sanitized HTML string, safe for `v-html`. */
export function renderMarkdown(text: string): string {
  if (!text) return ''
  return DOMPurify.sanitize(md.render(text), PURIFY)
}

let shiki: Promise<typeof ShikiModule> | null = null

/**
 * Syntax-highlight code (shiki is loaded on first use). Returns sanitized HTML of a `<pre class="shiki">`.
 * Uses dual themes: colors come from CSS vars `--shiki-light` / `--shiki-dark` (pick one in CSS per theme).
 */
export async function highlight(code: string, lang = ''): Promise<string> {
  shiki ??= import('shiki')
  const { codeToHtml, bundledLanguages } = await shiki
  const language = lang && lang.toLowerCase() in bundledLanguages ? lang.toLowerCase() : 'text'
  const html = await codeToHtml(code, { lang: language, themes: { light: 'github-light', dark: 'github-dark' }, defaultColor: false })
  return DOMPurify.sanitize(html)
}

/** Highlight every `<pre><code data-lang>` produced by renderMarkdown inside `root` (idempotent, skips plain text). */
export async function highlightIn(root: HTMLElement): Promise<void> {
  const blocks = root.querySelectorAll<HTMLElement>('pre.md-code > code[data-lang]:not([data-hl])')
  await Promise.all([...blocks].map(async (code) => {
    code.setAttribute('data-hl', '1')
    const lang = code.dataset.lang || ''
    if (!lang) return
    const html = await highlight(code.textContent || '', lang)
    const pre = code.parentElement
    if (pre?.isConnected) pre.outerHTML = html
  }))
}
