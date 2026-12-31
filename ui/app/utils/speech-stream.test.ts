import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextCompleteSpeechChunk, splitSpeechChunks } from './speech-stream.ts'

test('splits clean prose into ordered sentences', () => {
  const chunks = splitSpeechChunks('First sentence here is long enough to stand alone. Second sentence follows and is also quite long! Is this the third question that we ask? Yes it is; and a clause: done.')
  assert.ok(chunks.length >= 4)
  assert.equal(chunks[0], 'First sentence here is long enough to stand alone.')
  assert.equal(chunks[1], 'Second sentence follows and is also quite long!')
  assert.equal(chunks[2], 'Is this the third question that we ask?')
  assert.equal(chunks.at(-1)!.endsWith('done.'), true)
})

test('keeps abbreviations and decimals intact', () => {
  const chunks = splitSpeechChunks('Dr. Smith met Mr. Jones at 3.14 p.m. today. They discussed e.g. the plan. It worked well.')
  assert.equal(chunks.length, 3)
  assert.match(chunks[0]!, /Dr\. Smith met Mr\. Jones at 3\.14 p\.m\. today\./)
  assert.match(chunks[1]!, /e\.g\. the plan/)
  assert.equal(chunks[2], 'It worked well.')
})

test('merges tiny fragments with the next sentence when they fit', () => {
  const chunks = splitSpeechChunks('Hi. This is a much longer sentence that should carry the tiny opener with it.')
  assert.equal(chunks.length, 1)
  assert.match(chunks[0]!, /^Hi\. This is a much longer sentence/)
})

test('splits non-Latin scripts without dropping text', () => {
  const ru = splitSpeechChunks('Привет, как у тебя сегодня дела? Всё хорошо, спасибо, а у тебя? Отлично, рад это слышать.')
  assert.deepEqual(ru, ['Привет, как у тебя сегодня дела?', 'Всё хорошо, спасибо, а у тебя?', 'Отлично, рад это слышать.'])
  const ja = splitSpeechChunks('こんにちは、今日はとても良い天気ですね、本当に気持ちがいいです。元気ですか、最近はどうしていますか、何か変わったことはありますか？はい、私は元気にしています。')
  assert.deepEqual(ja, ['こんにちは、今日はとても良い天気ですね、本当に気持ちがいいです。', '元気ですか、最近はどうしていますか、何か変わったことはありますか？', 'はい、私は元気にしています。'])
  // Very short CJK greetings merge rather than being spoken alone, and nothing is lost.
  const short = splitSpeechChunks('こんにちは。元気ですか？')
  assert.equal(short.join(' ').includes('こんにちは。'), true)
  assert.equal(short.join(' ').includes('元気ですか？'), true)
})

test('hard-splits a run-on paragraph longer than maxChars', () => {
  const text = 'word '.repeat(120).trim() // 599 chars, no sentence end
  const chunks = splitSpeechChunks(text, 120)
  assert.ok(chunks.length >= 5)
  for (const c of chunks) assert.ok(c.length <= 120, `chunk too long: ${c.length}`)
  assert.equal(chunks.join(' '), text)
})

test('streaming: emits only complete sentences and never duplicates text', () => {
  const full = 'One complete sentence is here. Another one follows after it! And the tail is last.'
  const spoken: string[] = []
  let consumed = 0
  for (let n = 1; n <= full.length; n++) {
    const buffer = full.slice(0, n)
    while (true) {
      const { chunk, nextOffset } = nextCompleteSpeechChunk(buffer, consumed)
      if (!chunk) break
      spoken.push(chunk)
      consumed = nextOffset
    }
  }
  while (true) {
    const { chunk, nextOffset } = nextCompleteSpeechChunk(full, consumed, 200, true)
    if (!chunk) break
    spoken.push(chunk)
    consumed = nextOffset
  }
  assert.deepEqual(spoken, ['One complete sentence is here.', 'Another one follows after it!', 'And the tail is last.'])
  assert.equal(spoken.join(' ').includes('One complete sentence is here. One'), false)
})

test('streaming: waits for sentence evidence before cutting on a period', () => {
  let r = nextCompleteSpeechChunk('Dr. Smith', 0)
  assert.equal(r.chunk, null)
  r = nextCompleteSpeechChunk('Dr. Smith arrived. He', 0)
  assert.equal(r.chunk, 'Dr. Smith arrived.')
  assert.equal(r.nextOffset, 'Dr. Smith arrived.'.length)
  // Decimal never splits; lowercase continuation never splits.
  r = nextCompleteSpeechChunk('The value is 3.14 today', 0)
  assert.equal(r.chunk, null)
  r = nextCompleteSpeechChunk('Hello. world', 0)
  assert.equal(r.chunk, null)
})

test('streaming: final flushes the remaining tail even without punctuation', () => {
  const full = 'First sentence is complete. And then a tail without a period'
  let consumed = 0
  const first = nextCompleteSpeechChunk(full, consumed)
  assert.equal(first.chunk, 'First sentence is complete.')
  consumed = first.nextOffset
  const mid = nextCompleteSpeechChunk(full, consumed)
  assert.equal(mid.chunk, null)
  const tail = nextCompleteSpeechChunk(full, consumed, 200, true)
  assert.equal(tail.chunk, 'And then a tail without a period')
  assert.equal(tail.nextOffset, full.length)
  const done = nextCompleteSpeechChunk(full, tail.nextOffset, 200, true)
  assert.equal(done.chunk, null)
})

test('streaming: long run-on starts speaking before the sentence ends', () => {
  const text = Array.from({ length: 60 }, (_, i) => `token${i}`).join(', ')
  const { chunk, nextOffset } = nextCompleteSpeechChunk(text, 0, 100)
  assert.ok(chunk)
  assert.ok(chunk!.length <= 100)
  assert.ok(nextOffset > 0)
  assert.equal(chunk!.endsWith(','), true)
})

test('streaming: CJK sentences complete without a following space', () => {
  const r = nextCompleteSpeechChunk('こんにちは。元気ですか', 0)
  assert.equal(r.chunk, 'こんにちは。')
  assert.equal(r.nextOffset, 6)
})

test('streaming: empty or whitespace input yields nothing', () => {
  assert.deepEqual(nextCompleteSpeechChunk('   ', 0), { chunk: null, nextOffset: 0 })
  assert.deepEqual(nextCompleteSpeechChunk('   ', 0, 200, true), { chunk: null, nextOffset: 3 })
  assert.deepEqual(splitSpeechChunks('  \n\n '), [])
})
