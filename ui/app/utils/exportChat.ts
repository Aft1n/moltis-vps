// Readable export formatting: turn assistant GenUI blocks into plain Markdown tables/lists so
// Markdown/HTML/PDF exports carry the data instead of dropping it or showing raw JSON.
import { parseGenUi, splitGenUi, type GenBlock } from './genui.ts'

function cell(value: unknown): string {
  return String(value ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim()
}

export function markdownTable(header: string[], rows: (string | number | null)[][]): string {
  if (!header.length) return ''
  const head = `| ${header.map(cell).join(' | ')} |`
  const sep = `| ${header.map(() => '---').join(' | ')} |`
  const body = rows.map((r) => `| ${header.map((_, i) => cell(r[i])).join(' | ')} |`)
  return [head, sep, ...body].join('\n')
}

export function blockToMarkdown(b: GenBlock): string {
  const heading = b.title ? `**${b.title.trim()}**` : ''
  const withHeading = (body: string) => [heading, body].filter(Boolean).join('\n\n')
  switch (b.type) {
    case 'table': {
      const cols = (b.columns ?? []).map((c) => (typeof c === 'string' ? c : c.title || ''))
      const rows = (b.rows ?? []).map((r) => r.map((c) => (c == null ? '' : c)))
      if (!cols.length && !rows.length) return heading
      const header = cols.length ? cols : (rows[0] ?? []).map((_, i) => `Column ${i + 1}`)
      const body = cols.length ? rows : rows.slice(1)
      return withHeading(markdownTable(header, body))
    }
    case 'kv': {
      const pairs = (b.pairs ?? []).filter((p) => p?.k)
      return pairs.length ? withHeading(markdownTable(['Field', 'Value'], pairs.map((p) => [p.k, p.v ?? '']))) : heading
    }
    case 'checklist': {
      const items = (b.items ?? []).map((i) => {
        const o = typeof i === 'string' ? { text: i } : i
        return `- [${o.done ? 'x' : ' '}] ${o.text || o.label || ''}`.trimEnd()
      })
      return withHeading(items.join('\n'))
    }
    case 'offers': {
      const offers = b.offers ?? []
      if (!offers.length) return withHeading(b.text || '')
      return withHeading(markdownTable(['Merchant', 'Price', 'Total', 'Note'], offers.map((o) => [o.merchant, o.price, o.total ?? '', o.note ?? o.badge ?? ''])))
    }
    case 'receipt': {
      const lines = b.lines ?? []
      const table = lines.length ? markdownTable(['Item', 'Qty', 'Amount'], lines.map((l) => [l.label, l.qty ?? '', l.amount])) : ''
      return withHeading([b.text, table].filter(Boolean).join('\n\n'))
    }
    case 'sources': {
      const list = (b.sources ?? []).map((s, i) => `${i + 1}. [${s.title || s.url}](${s.url})${s.snippet ? ` — ${s.snippet}` : ''}`)
      return withHeading(list.join('\n'))
    }
    case 'links': {
      const list = (b.links ?? []).map((l) => `- [${l.label}](${l.href})${l.hint ? ` — ${l.hint}` : ''}`)
      return withHeading(list.join('\n'))
    }
    case 'cards': {
      const list = (b.cards ?? []).map((c) => `- **${c.title || ''}**${c.text ? ` — ${c.text}` : ''}`)
      return withHeading(list.join('\n'))
    }
    case 'timeline': {
      const list = (b.events ?? []).map((e) => `- ${e.at ? `${e.at} — ` : ''}**${e.title || ''}**${e.text ? `: ${e.text}` : ''}`)
      return withHeading(list.join('\n'))
    }
    case 'actions': {
      const list = (b.actions ?? []).map((a) => `- ${a.label}${a.send ? ` (\`${a.send}\`)` : ''}`)
      return withHeading(list.join('\n'))
    }
    case 'choices': {
      const list = (b.choices ?? []).map((c) => `- **${c.title || ''}**${c.text ? ` — ${c.text}` : ''}`)
      return withHeading(list.join('\n'))
    }
    case 'confirm': {
      const parts = [b.text || b.description || '', b.confirmLabel ? `- Confirm: ${b.confirmLabel}` : '', b.cancelLabel ? `- Cancel: ${b.cancelLabel}` : '']
      return withHeading(parts.filter(Boolean).join('\n'))
    }
    case 'draft': {
      const parts = [
        b.to ? `- To: ${b.to}` : '',
        b.subject ? `- Subject: ${b.subject}` : '',
        b.text ? `\n${b.text}` : '',
      ]
      return withHeading(parts.filter(Boolean).join('\n'))
    }
    case 'browser':
    case 'handoff':
      return withHeading([b.title || b.site || b.url || '', b.reason || ''].filter(Boolean).join('\n\n'))
    case 'callout':
    case 'quote':
      return withHeading(b.text || b.title || '')
    default: {
      if (b.text) return withHeading(b.text)
      if (b.label || b.value !== undefined) return withHeading(String(b.value ?? b.label ?? ''))
      if (b.points?.length) return withHeading(b.points.map((p) => `- ${p}`).join('\n'))
      if (b.items?.length) return withHeading(b.items.map((i) => {
        const o = typeof i === 'string' ? { text: i } : i
        return `- ${o.text || o.label || ''}`
      }).filter(Boolean).join('\n'))
      return heading
    }
  }
}

/** Assistant reply as human-readable Markdown: prose kept, UI blocks converted to tables/lists. */
export function readableAssistantMarkdown(text: string): string {
  if (!text) return ''
  const out: string[] = []
  for (const seg of splitGenUi(text)) {
    if (seg.kind === 'md') {
      if (seg.text.trim()) out.push(seg.text.trim())
    } else if (seg.kind === 'ui') {
      const converted = parseGenUi(seg.text).map(blockToMarkdown).filter(Boolean).join('\n\n')
      if (converted) out.push(converted)
    }
  }
  return out.join('\n\n').trim()
}

/** Standalone printable/downloadable HTML wrapper around rendered message HTML. */
export function exportHtmlDocument(title: string, bodyHtml: string): string {
  const safe = title.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] ?? c))
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safe}</title>
<style>
  body { margin: 0 auto; max-width: 760px; padding: 40px 24px; font: 16px/1.65 ui-sans-serif, system-ui, -apple-system, sans-serif; color: #1f1b17; background: #fff; }
  h1 { font-size: 26px; margin: 0 0 28px; }
  .msg { margin: 0 0 24px; padding: 0 0 20px; border-bottom: 1px solid #e5e0d8; }
  .role { font-size: 12px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #8a7d6e; margin-bottom: 6px; }
  .user p { white-space: pre-wrap; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; }
  th, td { border: 1px solid #d9d2c7; padding: 7px 10px; text-align: left; vertical-align: top; }
  pre { background: #f7f4ef; padding: 12px; overflow-x: auto; border-radius: 8px; }
  code { font-family: ui-monospace, Menlo, monospace; font-size: .92em; }
  blockquote { margin: 10px 0; padding-left: 14px; border-left: 3px solid #d9d2c7; color: #574d42; }
  @media print { body { padding: 0; } .msg { break-inside: avoid; } }
</style>
</head>
<body>
<h1>${safe}</h1>
${bodyHtml}
</body>
</html>`
}
