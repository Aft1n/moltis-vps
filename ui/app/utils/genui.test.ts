import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseGenUi } from './genui.ts'

const blocks = (block: Record<string, unknown>) => parseGenUi(JSON.stringify({ blocks: [block] }))
const one = (block: Record<string, unknown>) => blocks(block)[0]

test('new rich blocks parse when their required data is present', () => {
  const code = one({ type: 'code', title: 'greet.ts', lang: 'ts', code: 'const x = 1' })
  assert.equal(code?.type, 'code')
  assert.equal(code?.code, 'const x = 1')
  assert.equal(code?.lang, 'ts')
  assert.equal(code?.title, 'greet.ts')

  const terminal = one({ type: 'terminal', cmd: 'npm test', stdout: 'ok', exitCode: 0 })
  assert.equal(terminal?.command, 'npm test')
  assert.equal(terminal?.output, 'ok')
  assert.equal(terminal?.exit, 0)

  const tests = one({
    type: 'test-results',
    title: 'Suite',
    cases: [
      { name: 'passes', status: 'ok', duration: 12 },
      { name: 'fails', status: 'failed', error: 'boom' },
      { name: 'skips', status: 'skipped' },
    ],
  })
  assert.equal(tests?.cases?.length, 3)
  assert.equal(tests?.cases?.[0]?.status, 'pass')
  assert.equal(tests?.cases?.[0]?.duration, '12ms')
  assert.equal(tests?.cases?.[1]?.status, 'fail')
  assert.equal(tests?.cases?.[2]?.status, 'skip')

  const sources = one({
    type: 'sources',
    sources: [
      { title: 'Docs', href: 'https://docs.example.com/a' },
      { title: 'No site', url: 'https://www.example.org/b', snippet: 'excerpt' },
    ],
  })
  assert.equal(sources?.sources?.length, 2)
  assert.equal(sources?.sources?.[0]?.url, 'https://docs.example.com/a')
  assert.equal(sources?.sources?.[0]?.site, 'docs.example.com')
  assert.equal(sources?.sources?.[1]?.site, 'example.org')

  const place = one({
    type: 'place',
    name: 'Coral Bay',
    image: 'https://example.com/coral.jpg',
    rating: 4.6,
    reviews: 12.7,
    lat: '34.85',
    longitude: '32.37',
    url: 'https://example.com/place',
    send: 'Show nearby food',
  })
  assert.equal(place?.title, 'Coral Bay')
  assert.equal(place?.image, 'https://example.com/coral.jpg')
  assert.equal(place?.reviews, 12)
  assert.equal(place?.lat, 34.85)
  assert.equal(place?.lon, 32.37)
  assert.equal(place?.send, 'Show nearby food')

  const offers = one({
    type: 'offers',
    items: [
      { seller: 'Alpha', amount: '€10', rating: 4.4, url: 'https://example.com/a' },
      { seller: 'Beta', amount: '€12', badge: 'Fastest' },
      { seller: 'No price' },
    ],
  })
  assert.equal(offers?.offers?.length, 2)
  assert.equal(offers?.offers?.[0]?.merchant, 'Alpha')
  assert.equal(offers?.offers?.[0]?.price, '€10')
  assert.equal(offers?.offers?.[1]?.price, '€12')

  const recipe = one({
    type: 'recipe',
    title: 'Salad',
    ingredients: ['Tomato', { label: 'Cucumber' }],
    steps: ['Chop', 'Toss'],
  })
  assert.deepEqual(recipe?.ingredients, ['Tomato', 'Cucumber'])
  assert.deepEqual(recipe?.instructions, ['Chop', 'Toss'])

  const itinerary = one({
    type: 'itinerary',
    days: [
      { items: [{ name: 'Beach', time: '10:00', place: 'Peyia', type: 'ignored' }] },
      { label: 'Empty day', items: [] },
    ],
  })
  assert.equal(itinerary?.days?.length, 1)
  assert.equal(itinerary?.days?.[0]?.label, 'Day 1')
  assert.equal(itinerary?.days?.[0]?.items?.[0]?.title, 'Beach')

  const receipt = one({
    type: 'receipt',
    title: 'Market',
    items: [{ label: 'Figs', quantity: 2, amount: '€4' }],
    total: '€4',
  })
  assert.equal(receipt?.lines?.[0]?.qty, '2')
  assert.equal(receipt?.total, '€4')

  const files = one({
    type: 'files',
    files: [{ name: 'report.pdf', url: '/api/sessions/main/media/report.pdf', size: '10 KB', mime: 'application/pdf' }],
  })
  assert.equal(files?.files?.[0]?.url, '/api/sessions/main/media/report.pdf')
  assert.equal(files?.files?.[0]?.kind, 'application/pdf')

  const singleFile = one({ type: 'files', name: 'note.md', url: 'https://example.com/note.md' })
  assert.equal(singleFile?.files?.[0]?.name, 'note.md')

  const beforeAfter = one({ type: 'before-after', before: 'https://example.com/a.jpg', after: { src: 'https://example.com/b.jpg', label: 'After edit' } })
  assert.equal(beforeAfter?.before?.url, 'https://example.com/a.jpg')
  assert.equal(beforeAfter?.after?.url, 'https://example.com/b.jpg')
  assert.equal(beforeAfter?.after?.label, 'After edit')

  const flashcards = one({
    type: 'flashcards',
    deck: [{ question: 'Q', answer: 'A', hint: 'H' }, { front: 'Q2', back: 'A2' }],
  })
  assert.equal(flashcards?.flashcards?.length, 2)
  assert.equal(flashcards?.flashcards?.[0]?.front, 'Q')
  assert.equal(flashcards?.flashcards?.[0]?.back, 'A')
  assert.equal(flashcards?.flashcards?.[0]?.hint, 'H')
})

test('new rich blocks without required data are dropped', () => {
  const invalid = [
    { type: 'code', code: '   ' },
    { type: 'terminal' },
    { type: 'test-results', cases: [{ status: 'pass' }] },
    { type: 'sources', sources: [{ title: 'bad', url: 'javascript:alert(1)' }] },
    { type: 'place', text: 'No name' },
    { type: 'offers', offers: [{ merchant: 'No price' }] },
    { type: 'recipe', title: 'Empty recipe' },
    { type: 'itinerary', days: [{ label: 'No stops', items: [{ time: '10:00' }] }] },
    { type: 'receipt', title: 'No total', lines: [{ label: 'Item', amount: '€1' }] },
    { type: 'files', files: [{ name: 'bad', url: 'javascript:alert(1)' }] },
    { type: 'before-after', before: { url: 'data:image/png;base64,xx' }, after: { url: 'https://example.com/a.jpg' } },
    { type: 'flashcards', cards: [{ front: 'No answer' }] },
  ]
  for (const block of invalid) assert.equal(blocks(block).length, 0, JSON.stringify(block))
})

test('new rich blocks sanitize URLs and drop unsafe image/link schemes', () => {
  const place = one({ type: 'place', title: 'X', image: 'http://example.com/a.jpg', url: 'javascript:alert(1)' })
  assert.equal(place?.image, undefined)
  assert.equal(place?.url, undefined)
  assert.equal(one({ type: 'place', title: 'X', image: '/api/sessions/main/media/a.jpg' })?.image, '/api/sessions/main/media/a.jpg')

  const offers = one({ type: 'offers', offers: [{ merchant: 'A', price: '€1', url: 'data:text/html,hi' }] })
  assert.equal(offers?.offers?.[0]?.url, undefined)

  const files = one({
    type: 'files',
    files: [
      { name: 'a', url: '//evil.example/a' },
      { name: 'b', url: 'http://example.com/b' },
      { name: 'c', url: '/api/sessions/main/media/c.txt' },
    ],
  })
  assert.deepEqual(files?.files?.map((f) => f.name), ['c'])

  const beforeAfter = one({
    type: 'before-after',
    before: { url: 'javascript:alert(1)' },
    after: { url: 'https://example.com/b.jpg' },
  })
  assert.equal(beforeAfter, undefined)

  const sources = one({
    type: 'sources',
    sources: [
      { title: 'ok', url: 'https://example.com/a', snippet: 'x'.repeat(500) },
      { title: 'bad', url: 'javascript:alert(1)' },
    ],
  })
  assert.equal(sources?.sources?.length, 1)
  assert.equal(sources?.sources?.[0]?.snippet?.length, 300)
})

test('new rich blocks cap lengths and collection sizes', () => {
  assert.equal(one({ type: 'code', code: 'x'.repeat(20_000) })?.code?.length, 12_000)
  assert.equal(one({ type: 'terminal', output: 'y'.repeat(20_000) })?.output?.length, 12_000)
  assert.equal(one({ type: 'sources', sources: Array.from({ length: 20 }, (_, i) => ({ title: `S${i}`, url: `https://example.com/${i}` })) })?.sources?.length, 12)
  assert.equal(one({ type: 'offers', offers: Array.from({ length: 20 }, (_, i) => ({ merchant: `M${i}`, price: '€1' })) })?.offers?.length, 12)
  assert.equal(one({ type: 'test-results', cases: Array.from({ length: 50 }, (_, i) => ({ name: `T${i}`, status: 'pass' })) })?.cases?.length, 40)
  assert.equal(one({ type: 'files', files: Array.from({ length: 20 }, (_, i) => ({ name: `f${i}`, url: `https://example.com/${i}` })) })?.files?.length, 12)
  assert.equal(one({ type: 'flashcards', cards: Array.from({ length: 40 }, (_, i) => ({ front: `Q${i}`, back: 'A' })) })?.flashcards?.length, 30)
  assert.equal(one({ type: 'receipt', title: 'R', lines: Array.from({ length: 40 }, (_, i) => ({ label: `L${i}`, amount: '€1' })), total: '€40' })?.lines?.length, 30)
  const recipe = one({
    type: 'recipe',
    title: 'R',
    ingredients: Array.from({ length: 30 }, (_, i) => `I${i}`),
    instructions: Array.from({ length: 25 }, (_, i) => `S${i}`),
  })
  assert.equal(recipe?.ingredients?.length, 24)
  assert.equal(recipe?.instructions?.length, 20)
  const place = one({ type: 'place', title: 'P', rating: 9, reviews: -3 })
  assert.equal(place?.rating, 5)
  assert.equal(place?.reviews, 0)
})

test('new rich blocks keep markup-looking text literal and output numbers finite', () => {
  const recipe = one({ type: 'recipe', title: '<b>Bold</b>', ingredients: ['<script>alert(1)</script>'] })
  assert.equal(recipe?.title, '<b>Bold</b>')
  assert.deepEqual(recipe?.ingredients, ['<script>alert(1)</script>'])
  const terminal = one({ type: 'terminal', command: 'echo hi', exit: 'nope' })
  assert.equal(terminal?.exit, undefined)
  assert.equal(one({ type: 'place', title: 'P', rating: 'NaN' })?.rating, undefined)
})

import { messageProse, repairGenUiJson, splitGenUi } from './genui.ts'

// The live failure: the model used typographic quotes as JSON delimiters and the fence/tail broke.
const CURLY_TABLE = `{“blocks”:[{“type”:“table”,“columns”:[“Item”,“Cost”,“Notes”],“rows”:[
[“Dinner”,“€60”,“it's at “Jerónimos””],
[“Transport”, “€60”, “24h metro passes €6.80 + Rossio–Sintra train + tram 15/28”],
[“Entries & fado”, “€180”, “…”],
[“Total on the ground”, “~€940”, “with flights ≈ €1,190–1,340 — under budget”],]}]}`

test('curly-quoted table with € and inner curly quotes repairs and keeps values intact', () => {
  const table = parseGenUi(CURLY_TABLE)[0]
  assert.equal(table?.type, 'table')
  assert.equal(table?.columns?.length, 3)
  assert.equal(table?.rows?.length, 4)
  assert.equal(table?.rows?.[0]?.[2], "it's at “Jerónimos”")
  assert.equal(table?.rows?.[1]?.[1], '€60')
  assert.match(String(table?.rows?.[1]?.[2]), /€6\.80 \+ Rossio–Sintra/)
  assert.equal(table?.rows?.[3]?.[0], 'Total on the ground')
  assert.equal(table?.rows?.[3]?.[2], 'with flights ≈ €1,190–1,340 — under budget')
})

test('repair handles trailing commas, Python literals, unquoted keys, BOM and zero-width chars', () => {
  const raw = '\uFEFF\u200B{blocks:[{type:\'stat\',label:\'A\',value:True,},],}'
  const stat = parseGenUi(raw)[0]
  assert.equal(stat?.type, 'stat')
  assert.equal(stat?.label, 'A')
  assert.match(repairGenUiJson(raw), /"value":true/)
  assert.equal(parseGenUi('{"blocks":[{"type":"stat","label":"A","value":None}]}')[0]?.value, null)
  assert.match(repairGenUiJson(raw), /^\{/)
})

test('truncated tail is balanced when possible and otherwise dropped', () => {
  const truncated = `{“blocks”:[{“type”:“table”,“columns”:[“Item”,“Cost”],“rows”:[[“Transport”,“€60”],
[“Total”,“~€940”`
  const table = parseGenUi(truncated)[0]
  assert.equal(table?.type, 'table')
  assert.equal(table?.rows?.[0]?.[0], 'Transport')
  assert.deepEqual(parseGenUi('not json at all {{{'), [])
})

test('json, UI and tilde fences with extra info line text are recognised when genui-shaped', () => {
  const body = JSON.stringify({ blocks: [{ type: 'callout', text: 'hi' }] })
  for (const text of [
    '```json title="x"\n' + body + '\n```',
    '```UI extra words\n' + body + '\n```',
    '~~~ui\n' + body + '\n~~~',
    '~~~ a2ui something\n' + body + '\n~~~',
  ]) {
    const segs = splitGenUi(`Intro\n${text}\nAfter`)
    assert.equal(segs.filter((s) => s.kind === 'ui').length, 1, text)
    assert.equal(parseGenUi(segs.find((s) => s.kind === 'ui')!.text)[0]?.type, 'callout')
    assert.ok(!segs.some((s) => s.kind === 'md' && /"blocks"|“blocks”/.test(s.text)))
  }
})

test('leaked tail fragments after a closed ui fence never reach displayed prose', () => {
  const msg = `Here is the Lisbon plan.

\`\`\`ui
{"blocks":[{"type":"table","columns":["Item","Cost","Notes"],"rows":[["Dinner","€60","Fado night"]]}]}
\`\`\`
dinner"],
[“Transport”, “€60”, “24h metro passes €6.80 + Rossio–Sintra train + tram 15/28”],
[“Entries & fado”, “€180”, “…”],
[“Total on the ground”, “~€940”, “with flights ≈ €1,190–1,340 — under budget”]
] } ] }

Total on the ground: ~€940.`
  const segs = splitGenUi(msg)
  const md = segs.filter((s) => s.kind === 'md').map((s) => s.text).join('')
  assert.match(md, /Here is the Lisbon plan\./)
  assert.match(md, /Total on the ground: ~€940\./)
  for (const bad of ['“Transport”', '] } ] }', 'dinner"]', '“Entries & fado”', '"blocks"']) {
    assert.ok(!md.includes(bad), `leaked ${bad}`)
  }
  assert.equal(segs.filter((s) => s.kind === 'ui').length, 1)
  assert.equal(messageProse(msg), md)
  // Unfenced raw genui JSON in prose is removed too.
  const raw = `Before ${JSON.stringify({ blocks: [{ type: 'stat', label: 'A', value: 1 }] })} After`
  assert.equal(messageProse(raw).trim(), 'Before  After')
})

test('unclosed ui fence in a finished message never becomes prose and can still repair', () => {
  const body = '{"blocks":[{"type":"stat","label":"A","value":1}]'
  const msg = `Intro\n\n\`\`\`ui\n${body}`
  const segs = splitGenUi(msg)
  assert.equal(segs.filter((s) => s.kind === 'md').map((s) => s.text).join('').trim(), 'Intro')
  assert.equal(parseGenUi(segs.find((s) => s.kind === 'ui-loading')!.text)[0]?.type, 'stat')
  const rawFence = splitGenUi('Intro\n\n```ui\n{"blocks":[{"type":"stat","label":"A","value":1}]}')
  assert.ok(!rawFence.some((s) => s.kind === 'md' && /"blocks"/.test(s.text)))
})

test('legitimate python and json code blocks are left untouched', () => {
  const python = 'Before\n\n```python\nprint({"blocks": [1], "x": "it\'s"})\n```\n\nAfter'
  const py = splitGenUi(python)
  assert.ok(py.some((s) => s.kind === 'md' && s.text.includes('print({"blocks": [1], "x": "it\'s"})')))
  assert.ok(!py.some((s) => s.kind === 'ui'))
  assert.equal(messageProse(python), python)
  const json = 'Config:\n\n```json\n{"name":"moltis","type":"user","items":[1,2]}\n```\n\nDone.'
  const js = splitGenUi(json)
  assert.ok(js.some((s) => s.kind === 'md' && s.text.includes('"name":"moltis"')))
  assert.ok(!js.some((s) => s.kind === 'ui'))
})

test('token-by-token streaming hides partial fences/JSON and renders blocks monotonically after close', () => {
  const fenceBody = `{“blocks”:[{“type”:“table”,“columns”:[“Item”,“Cost”,“Notes”],“rows”:[
[“Dinner”,“€60”,“it's at “Jerónimos””],
[“Transport”, “€60”, “24h metro passes €6.80 + Rossio–Sintra train + tram 15/28”],
[“Entries & fado”, “€180”, “…”],
[“Total on the ground”, “~€940”, “with flights ≈ €1,190–1,340 — under budget”]
] } ] }`
  const msg = `Here is the plan.\n\n\`\`\`ui\n${fenceBody}\n\`\`\`\n\nTakeaway line.`
  const closeAt = msg.lastIndexOf('```')
  let prev = 0
  for (let i = 1; i <= msg.length; i++) {
    const prefix = msg.slice(0, i)
    const segs = splitGenUi(prefix, { streaming: true })
    const md = segs.filter((s) => s.kind === 'md').map((s) => s.text).join('')
    for (const bad of ['```', '``u', '{"blocks"', '“blocks”', '"type":', '“type”', '] }', '] } ] }', '“Transport”', '"blocks":']) {
      assert.ok(!md.includes(bad), `prefix ${i} leaked ${JSON.stringify(bad)} in ${JSON.stringify(md.slice(-60))}`)
    }
    let blocks = 0
    for (const s of segs) {
      if (s.kind === 'ui') {
        const parsed = parseGenUi(s.text)
        assert.ok(parsed.length > 0, `closed fence at prefix ${i} parsed to nothing`)
        blocks += parsed.length
      }
    }
    assert.ok(blocks >= prev, `block count dropped at prefix ${i}`)
    if (i < closeAt + 3) assert.equal(blocks, 0, `block visible before fence closed at prefix ${i}`)
    if (i >= closeAt + 3) assert.equal(blocks, 1, `block missing after fence closed at prefix ${i}`)
    prev = blocks
  }
  // A cached mid-stream message (non-streaming) must not restore raw partial JSON either.
  for (const i of [40, 120, 240, 360, closeAt - 10, closeAt + 3]) {
    const segs = splitGenUi(msg.slice(0, i))
    const md = segs.filter((s) => s.kind === 'md').map((s) => s.text).join('')
    assert.ok(!/```|"blocks"|“blocks”|"type":|“type”|\] \}/.test(md), `cached prefix ${i} leaked: ${JSON.stringify(md.slice(-60))}`)
  }
})

test('partial backtick fence openers are held back while streaming', () => {
  for (const probe of ['`', '``', '```', '```u', '```ui', '```UI', '~~~u', '~~~ui']) {
    const segs = splitGenUi(`Hi ${probe}`, { streaming: true })
    const md = segs.filter((s) => s.kind === 'md').map((s) => s.text).join('')
    assert.ok(!/[`~]/.test(md), `probe ${JSON.stringify(probe)} leaked ${JSON.stringify(md)}`)
  }
})
