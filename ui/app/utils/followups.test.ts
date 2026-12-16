import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  followupsFromReply, heuristicFollowups, isSubstantiveReply, normalizeFollowupItems,
  replyHasInteractiveBlocks, suggestFollowups,
} from './followups.ts'
import { parseGenUi, splitGenUi, messageProse } from './genui.ts'

const fence = (lang: string, body: string) => `Intro line.\n\n\`\`\`${lang}\n${body}\n\`\`\`\n`

test('followups block parses, caps at 3 and 60 chars, and stays out of prose', () => {
  const long = 'x'.repeat(100)
  const raw = 'Answer\n\n```ui\n' + JSON.stringify({ blocks: [{ type: 'followups', items: ['Go deeper', 'Go deeper', long, 'Third', 'Fourth'] }] }) + '\n```'
  const blocks = parseGenUi(JSON.stringify({ blocks: [{ type: 'followups', items: ['One', 'Two', 'Three', 'Four'] }] }))
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0]!.type, 'followups')
  assert.deepEqual(blocks[0]!.items, ['One', 'Two', 'Three'])
  assert.deepEqual(followupsFromReply(raw), ['Go deeper', 'x'.repeat(60), 'Third'])
  assert.ok(!messageProse(raw).includes('followups'))
  assert.ok(!messageProse(raw).includes('Go deeper'))
})

test('a bare followups fence accepts JSON, string arrays and plain lines', () => {
  assert.deepEqual(followupsFromReply(fence('followups', '{"items":["A","B"]}')), ['A', 'B'])
  assert.deepEqual(followupsFromReply(fence('suggestions', '["C","D"]')), ['C', 'D'])
  assert.deepEqual(followupsFromReply(fence('followups', '- First step\n- Second step\n3. Third step')), ['First step', 'Second step', 'Third step'])
  const segs = splitGenUi(fence('followups', '{"items":["A"]}'))
  assert.ok(!segs.some((s) => s.kind === 'md' && /followups|"items"/.test(s.text)))
})

test('suggestions block alias and bare {items} parse as followups', () => {
  const alias = parseGenUi(JSON.stringify({ blocks: [{ type: 'suggestions', items: ['A', 'B'] }] }))
  assert.equal(alias[0]?.type, 'followups')
  const bare = parseGenUi(JSON.stringify({ items: ['A', 'B'] }))
  assert.equal(bare[0]?.type, 'followups')
  assert.deepEqual(parseGenUi('not json')[0], undefined)
})

test('actions or choices in the reply hide generic follow-up chips', () => {
  const withActions = fence('ui', JSON.stringify({ blocks: [{ type: 'actions', actions: [{ label: 'Do it' }] }] }))
  assert.equal(replyHasInteractiveBlocks(withActions), true)
  assert.deepEqual(suggestFollowups(withActions + 'x'.repeat(300)), [])
  const withChoices = fence('ui', JSON.stringify({ blocks: [{ type: 'choices', choices: [{ title: 'Fast' }, { title: 'Deep' }] }] }))
  assert.deepEqual(suggestFollowups(withChoices + 'x'.repeat(300)), [])
})

test('explicit followups beat heuristics; disabled hides everything', () => {
  const raw = 'A long enough reply. '.repeat(20) + fence('followups', '{"items":["Next A","Next B"]}')
  assert.deepEqual(suggestFollowups(raw), ['Next A', 'Next B'])
  assert.deepEqual(suggestFollowups(raw, { enabled: false }), [])
})

test('short replies get no fallback chips; substantive prose gets deterministic ones', () => {
  assert.equal(isSubstantiveReply('Hi!'), false)
  assert.deepEqual(suggestFollowups('Hi!'), [])
  const prose = 'This is a substantive answer with enough detail to warrant a next step. '.repeat(4)
  assert.deepEqual(suggestFollowups(prose), ['Go deeper', 'Summarize in 3 bullets', 'Turn into a checklist'])
})

test('heuristics are content-aware: table, code, place/map', () => {
  const prose = 'Here is a detailed comparison with enough substance to count as a real answer. '.repeat(3)
  const table = prose + fence('ui', JSON.stringify({ blocks: [{ type: 'table', columns: ['A', 'B'], rows: [['1', '2']] }] }))
  assert.deepEqual(heuristicFollowups(table).slice(0, 1), ['Chart this'])
  assert.deepEqual(suggestFollowups(table)[0], 'Chart this')
  const code = prose + '\n```ts\nconst x = 1\n```\n'
  assert.equal(heuristicFollowups(code)[0], 'Explain')
  const place = prose + fence('ui', JSON.stringify({ blocks: [{ type: 'place', title: 'Coral Bay' }] }))
  assert.equal(heuristicFollowups(place)[0], 'Plan a route')
  const many = heuristicFollowups(table + '\n```ts\nconst x = 1\n```\n' + place)
  assert.deepEqual(many, ['Chart this', 'Explain', 'Plan a route'])
})

test('normalizeFollowupItems trims bullets, dedupes and caps', () => {
  assert.deepEqual(normalizeFollowupItems([' - A ', 'A', '', 'B', 'C', 'D']), ['A', 'B', 'C'])
  assert.deepEqual(normalizeFollowupItems('1) One\n2) Two'), ['One', 'Two'])
})
