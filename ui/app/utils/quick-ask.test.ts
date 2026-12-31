import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildQuickAskPrompt, MAX_QUICK_CONTEXT_CHARS, QUICK_ASK_SESSION_KEY, QUICK_ASK_TOOL_DENY, QUICK_MODEL_STORAGE_KEY,
} from './quick-ask.ts'

test('context off returns the bare question', () => {
  const prompt = buildQuickAskPrompt({
    question: '  What is the capital of France?  ',
    pagePath: '/c/abc',
    chatTitle: 'Trip planning',
    recentMessages: [{ role: 'user', text: 'old message' }],
    selection: 'some selected text',
    includeContext: false,
  })
  assert.equal(prompt, 'What is the capital of France?')
})

test('context on includes screen, chat, recent turns and selection', () => {
  const prompt = buildQuickAskPrompt({
    question: 'Summarize this',
    pagePath: '/c/abc',
    chatTitle: 'Design review',
    recentMessages: [
      { role: 'user', text: 'first question' },
      { role: 'assistant', text: '**answer** with `code`' },
      { role: 'tool', text: 'should be ignored' },
    ],
    selection: 'The  selected\n passage',
    includeContext: true,
  })
  assert.match(prompt, /^Context:/)
  assert.match(prompt, /Screen: \/c\/abc/)
  assert.match(prompt, /Chat: Design review/)
  assert.match(prompt, /- user: first question/)
  assert.match(prompt, /- assistant: \*\*answer\*\* with `code`/)
  assert.equal(prompt.includes('should be ignored'), false)
  assert.match(prompt, /Selection:\nThe selected passage/)
  assert.match(prompt, /\n\nThe Summarize this$|Summarize this$/)
})

test('recent messages cap to four turns and 250 chars each', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `turn ${i} ` + 'x'.repeat(400) }))
  const prompt = buildQuickAskPrompt({ question: 'Q', recentMessages: many, includeContext: true })
  const lines = prompt.split('\n').filter((l) => l.startsWith('- '))
  assert.equal(lines.length, 4)
  assert.match(lines[0]!, /: turn 4 /)
  assert.match(lines[3]!, /: turn 7 /)
  for (const l of lines) assert.ok(l.length <= 14 + 250, `line too long: ${l.length}`)
})

test('selection is capped at 1200 chars and total context stays within 2500', () => {
  const prompt = buildQuickAskPrompt({
    question: 'Question?',
    pagePath: '/c/abc',
    chatTitle: 'Long chat',
    recentMessages: Array.from({ length: 4 }, (_, i) => ({ role: 'user', text: `msg ${i} ` + 'y'.repeat(400) })),
    selection: 'z'.repeat(5000),
    includeContext: true,
  })
  const [context, question] = prompt.split('\n\nQuestion?') as [string, string]
  assert.ok(context.length <= MAX_QUICK_CONTEXT_CHARS, `context too long: ${context.length}`)
  assert.equal(question, '')
  const sel = context.split('Selection:\n')[1] ?? ''
  assert.ok(sel.length <= 1200)
  assert.ok(sel.length > 100)
})

test('prior turns are compact and capped', () => {
  const prompt = buildQuickAskPrompt({
    question: 'Follow-up?',
    includeContext: true,
    priorTurns: [
      { q: 'old q', a: 'old a' },
      { q: 'q2', a: 'a2' },
      { q: 'q3', a: 'a3' },
      { q: 'q4', a: 'a4' },
    ],
  })
  assert.match(prompt, /Earlier in this quick ask:/)
  assert.equal(prompt.includes('old q'), false)
  assert.match(prompt, /Q: q2\nA: a2/)
  assert.match(prompt, /Q: q4\nA: a4/)
  assert.match(prompt, /Follow-up\?$/)
})

test('exports stable storage and policy constants', () => {
  assert.equal(QUICK_MODEL_STORAGE_KEY, 'moltis-quick-model')
  assert.equal(QUICK_ASK_SESSION_KEY, 'session:eph-quick-ask')
  assert.ok(QUICK_ASK_TOOL_DENY.includes('web_fetch*'))
  assert.ok(QUICK_ASK_TOOL_DENY.includes('exec'))
  assert.ok(QUICK_ASK_TOOL_DENY.includes('Write'))
})
