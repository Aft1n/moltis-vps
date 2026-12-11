// Speakable input checks: GenUI blocks are read, hidden browser/code blocks are not.
import assert from 'node:assert/strict'
import { speechTextFromMessage } from '../app/utils/speech.ts'

const ui = (json: object) => '```ui\n' + JSON.stringify(json) + '\n```'
const message = [
  'Here is the plan before the card.',
  ui({ blocks: [
    { type: 'cards', cards: [{ title: 'Launch plan', text: 'Ship the beta on Friday.' }] },
    { type: 'stat', value: '42', label: 'open tasks' },
  ] }),
  'And the prose after the card.',
  ui({ blocks: [
    { type: 'browser', url: 'https://hidden.example', reason: 'hidden browser step' },
    { type: 'handoff', url: 'https://hidden.example' },
  ] }),
  '```js\nconst secret = 1\n```',
  'Final sentence.',
].join('\n')

const speech = speechTextFromMessage(message)
assert.match(speech, /Here is the plan before the card/)
assert.match(speech, /Launch plan/)
assert.match(speech, /Ship the beta on Friday/)
assert.match(speech, /42 open tasks|42\. open tasks|42/)
assert.match(speech, /And the prose after the card/)
assert.match(speech, /Final sentence/)
assert.equal(speech.includes('hidden browser step'), false)
assert.equal(speech.includes('hidden.example'), false)
assert.equal(speech.includes('secret'), false)
assert.equal(speech.includes('"type"'), false)
assert.ok(speech.length <= 1200)

// Exact selection wins; no prose, no card text beyond the selection.
assert.equal(speechTextFromMessage(message, 'Ship the beta on Friday.'), 'Ship the beta on Friday.')

// Tables, checklists, links, quotes are all speakable; URLs are not read.
const rich = speechTextFromMessage(ui({ blocks: [
  { type: 'table', title: 'Roadmap', columns: ['Phase', 'Owner'], rows: [['Beta', 'Ada'], ['GA', 'Grace']] },
  { type: 'checklist', title: 'Checks', items: [{ text: 'Run tests', done: true }, { text: 'Ship build' }] },
  { type: 'links', title: 'Docs', links: [{ label: 'Release guide', href: 'https://example.com/secret' }] },
  { type: 'quote', text: 'Ship small.', by: 'Ada' },
] }))
for (const expected of ['Roadmap', 'Phase', 'Owner', 'Beta', 'Ada', 'GA', 'Grace', 'Checks', 'Run tests', 'Ship build', 'Docs', 'Release guide', 'Ship small.']) {
  assert.ok(rich.includes(expected), 'missing ' + expected)
}
assert.equal(rich.includes('https://example.com/secret'), false)

// Duplicate prose/card text is spoken once.
const dup = speechTextFromMessage('The same line.\n\n' + ui({ blocks: [{ type: 'callout', title: 'The same line.', text: 'Fresh detail.' }] }))
assert.equal(dup.match(/The same line\./g)?.length, 1)

// Long content is capped.
const long = speechTextFromMessage('word '.repeat(400))
assert.equal(long.length <= 1200, true)

console.log('\nmessage speech:')
console.log(speech)
console.log('\nselection:', speechTextFromMessage(message, 'Ship the beta on Friday.'))
console.log('hidden blocks: excluded; JSON/code: excluded; cap: ≤1200')
console.log('\n✓ speech-text self-check passed')
