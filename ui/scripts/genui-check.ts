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
console.log(`\n${cases.length - failed}/${cases.length} cases passed, ${repaired} repaired`)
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
