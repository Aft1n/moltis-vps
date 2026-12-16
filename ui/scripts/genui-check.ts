// Parse-repair checks for assistant UI fences: run with `npm run test:genui`.
import { parseGenUi, splitGenUi } from '../app/utils/genui.ts'

const cases: { name: string; raw: string; min: number }[] = []
const add = (name: string, raw: string, min = 1) => cases.push({ name, raw, min })

add('valid {blocks}', JSON.stringify({ blocks: [{ type: 'stat', label: 'A', value: 1 }] }), 1)
add('valid bare array', JSON.stringify([{ type: 'callout', text: 'hi' }]), 1)
add('trailing comma', '{"blocks":[{"type":"stat","label":"A","value":1,},]}', 1)
add('unquoted keys', "{blocks:[{type:'stat',label:'A',value:1}]}", 1)
add('smart quotes', "{\u201cblocks\u201d:[{\u201ctype\u201d:\u201ccallout\u201d,\u201ctext\u201d:\u201chi\u201d}]}", 1)
// The live failure: a complete object followed by a stray `] }` (position ~1843 in the reply).
{
  const filler = 'x'.repeat(1500)
  const raw = `{"blocks":[{"type":"callout","text":"${filler}"}]} ] }`
  add('extra ] } after object', raw, 1)
}
add('truncated array', '{"blocks":[{"type":"stat","label":"A","value":1}', 1)
add('malicious html string stays text', JSON.stringify({ blocks: [{ type: 'callout', text: '<img src=x onerror=alert(1)>' }] }), 1)
add('unrepairable garbage', 'not json at all {{{', 0)
// New action / display cards: each parses when its required data is present.
add('confirm', JSON.stringify({ blocks: [{ type: 'confirm', title: 'Delete 3 chats', tone: 'danger', danger: true, pairs: [{ k: 'Chats', v: '3' }] }] }), 1)
add('draft', JSON.stringify({ blocks: [{ type: 'draft', title: 'Email Sam', draftKind: 'email', to: 'sam@example.com', subject: 'Launch', text: 'Hi Sam' }] }), 1)
add('form', JSON.stringify({ blocks: [{ type: 'form', title: 'Book', fields: [{ name: 'date', label: 'Date', type: 'date', options: [{ value: '1', label: 'One' }] }, { name: 'notes', label: 'Notes', type: 'colour-picker' }] }] }), 1)
add('poll', JSON.stringify({ blocks: [{ type: 'poll', title: 'Which day?', options: [{ label: 'Tue', hint: 'afternoon' }, { label: 'Wed' }] }] }), 1)
add('event', JSON.stringify({ blocks: [{ type: 'event', title: 'Review', at: '2026-10-15T15:00', attendees: ['Sam'], url: 'https://example.com/e' }] }), 1)
add('product', JSON.stringify({ blocks: [{ type: 'product', title: 'Bag', price: '€45', rating: 4.6, image: 'https://example.com/bag.jpg' }] }), 1)
add('weather', JSON.stringify({ blocks: [{ type: 'weather', title: 'Paphos', value: '27', unit: 'c', days: [{ label: 'Tue', hi: '26', lo: 18 }] }] }), 1)
add('contact', JSON.stringify({ blocks: [{ type: 'contact', title: 'Nadia', email: 'n@example.com', url: 'https://example.com/n' }] }), 1)
add('new card with trailing comma', '{"blocks":[{"type":"confirm","title":"Delete 3 chats",},]}', 1)
add('new card with unquoted keys', "{blocks:[{type:'poll',title:'Which day?',options:[{label:'Tue'},{label:'Wed'}]}]}", 1)

let failed = 0
let repaired = 0
for (const c of cases) {
  const fast = (() => { try { JSON.parse(c.raw); return true } catch { return false } })()
  const blocks = parseGenUi(c.raw)
  const ok = blocks.length >= c.min
  if (!fast && ok) repaired += 1
  if (!ok) failed += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${c.name}: ${blocks.length} block(s), raw ${fast ? 'valid' : 'needed repair'}`)
}
// Allowlist: an unknown type must never become a rendered block.
const unknown = parseGenUi(JSON.stringify({ blocks: [{ type: 'evil-widget', text: '<script>alert(1)</script>' }] }))
console.log(`${unknown.length === 0 ? 'ok  ' : 'FAIL'} unknown widget dropped: ${unknown.length} block(s)`)
const malicious = parseGenUi(JSON.stringify({ blocks: [{ type: 'callout', text: '<img src=x onerror=alert(1)>' }] }))
const literal = malicious[0]?.text === '<img src=x onerror=alert(1)>'
console.log(`${literal ? 'ok  ' : 'FAIL'} malicious string kept as literal text`)
if (unknown.length !== 0 || !literal) failed += 1

// New cards: required data, caps and URL sanitising. A card with no required data must vanish.
let checks = 0
const check = (ok: boolean, label: string) => {
  checks += 1
  if (!ok) failed += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
}
const one = (block: Record<string, unknown>) => parseGenUi(JSON.stringify({ blocks: [block] }))[0]
check([
  { type: 'confirm', text: 'no title' },
  { type: 'draft', title: 'No body' },
  { type: 'form', title: 'No fields', fields: [{ label: 'Date' }] },
  { type: 'poll', title: 'One option', options: [{ label: 'Only' }] },
  { type: 'event', title: 'No time' },
  { type: 'product', price: '€1' },
  { type: 'weather', title: 'Paphos' },
  { type: 'contact', email: 'n@example.com' },
].every((b) => parseGenUi(JSON.stringify({ blocks: [b] })).length === 0), 'new cards without required data are dropped')
const jsUrl = one({ type: 'product', title: 'Bag', url: 'javascript:alert(1)', image: 'http://example.com/a.png' })
check(one({ type: 'cards', cards: [{ title: 'Coral Bay', description: 'Half-day boat trip' }] })?.cards?.[0]?.text === 'Half-day boat trip', 'card description maps to text')
check(jsUrl?.url === undefined, 'javascript: URL dropped')
check(jsUrl?.image === undefined, 'non-https image dropped')
check(one({ type: 'contact', title: 'Nadia', url: 'https://example.com/n' })?.url === 'https://example.com/n', 'https link kept')
check(one({ type: 'event', title: 'Review', at: '15:00', url: 'data:text/html,<script>' })?.url === undefined, 'data: URL dropped')
const capped = one({ type: 'draft', title: 'T'.repeat(300), text: 'x'.repeat(5000) })
check(capped?.title?.length === 120, 'title capped at 120')
check(capped?.text?.length === 4000, 'draft body capped at 4000')
const cappedForm = one({ type: 'form', title: 'F', fields: Array.from({ length: 20 }, (_, i) => ({ name: `f${i}`, label: `Field ${i}`, type: i === 0 ? 'colour-picker' : 'text' })) })
check(cappedForm?.fields?.length === 12, 'form fields capped at 12')
check(!!cappedForm?.fields?.every((f) => f.type === 'text'), 'unknown field type falls back to text')
const cappedPoll = one({ type: 'poll', title: 'P', options: Array.from({ length: 12 }, (_, i) => ({ label: `Option ${i}` })) })
check(cappedPoll?.options?.length === 8, 'poll options capped at 8')

console.log(`\n${cases.length + checks - failed}/${cases.length + checks} cases passed, ${repaired} repaired`)
if (failed) process.exit(1)

// Streaming: no prefix of a UI fence may ever reach markdown.
{
  const full = 'Lead line\n\n```ui\n{"blocks":[{"type":"stat","label":"A","value":1}]}\n```\n\nAfter text'
  let leaks = 0
  let placeholder = 0
  for (let i = 1; i <= full.length; i++) {
    const segs = splitGenUi(full.slice(0, i), { streaming: true })
    for (const seg of segs) {
      if (seg.kind !== 'md') continue
      if (/```|"blocks"|"type"|[{[]/.test(seg.text)) {
        leaks += 1
        console.log('LEAK at', i, JSON.stringify(seg.text.slice(-40)))
      }
    }
    if (segs.some((s) => s.kind === 'ui-loading')) placeholder += 1
  }
  console.log(`${leaks === 0 ? 'ok  ' : 'FAIL'} streaming prefixes leak nothing (${leaks} leaks)`)
  console.log(`${placeholder > 0 ? 'ok  ' : 'FAIL'} placeholder appears while the fence is open (${placeholder} prefixes)`)
  if (leaks) process.exit(1)
}
for (const probe of ['```', '```u', '```ui', '```moltis-', '```genu']) {
  const segs = splitGenUi(probe, { streaming: true })
  const leaked = segs.some((s) => s.kind === 'md' && s.text.includes('`'))
  console.log(`${!leaked ? 'ok  ' : 'FAIL'} partial fence ${JSON.stringify(probe)} is hidden (${segs.map((s) => s.kind).join(',')})`)
  if (leaked) process.exit(1)
}
{
  const unclosed = 'Intro\n\n```ui\n{"blocks":[{"type":"table","columns":["A"]}]}'
  const segs = splitGenUi(unclosed, { streaming: false })
  const leaked = segs.some((s) => s.kind === 'md' && /```|"blocks"/.test(s.text))
  console.log(`${!leaked ? 'ok  ' : 'FAIL'} finished unclosed fence never becomes prose`)
  if (leaked) process.exit(1)
}
