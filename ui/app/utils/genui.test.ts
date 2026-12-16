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
