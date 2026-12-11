import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  agentAt,
  capabilitiesOf,
  composeSoul,
  crewHue,
  crewUsage,
  EMPTY_PRESET,
  parseSoul,
  stampTimeline,
  summarizePreset,
  teamCharter,
} from './crew.ts'

// ── soul round trip ──────────────────────────────────────────────────────────

test('soul round trip keeps prompt text and metadata', () => {
  const parsed = parseSoul(composeSoul('  You research things.\n', {
    role: 'Researcher · cites sources',
    starters: ['Find sources', 'Summarize'],
    team: { members: ['researcher', 'builder'], mode: 'relay', goal: 'research' },
  }))
  assert.equal(parsed.text, 'You research things.')
  assert.deepEqual(parsed.meta, {
    role: 'Researcher · cites sources',
    starters: ['Find sources', 'Summarize'],
    team: { members: ['researcher', 'builder'], mode: 'relay', goal: 'research' },
  })
})

test('composeSoul emits no comment when metadata is empty or unusable', () => {
  assert.equal(composeSoul('Hi', {}), 'Hi')
  assert.equal(composeSoul('  Hi  ', { starters: ['   '] }), 'Hi')
  assert.equal(composeSoul('Hi', { role: '  ' }), 'Hi')
  assert.equal(composeSoul('Hi', { team: { members: [], mode: 'delegate' } }), 'Hi')
})

test('composeSoul trims starters, drops blanks and keeps at most four', () => {
  const parsed = parseSoul(composeSoul('Hi', { starters: ['  one ', '', 'two', 'three', 'four', ' five '] }))
  assert.equal(parsed.text, 'Hi')
  assert.deepEqual(parsed.meta.starters, ['one', 'two', 'three', 'four'])
})

test('a --> sequence inside a starter cannot end the metadata comment early', () => {
  const starter = 'a}-->b'
  const parsed = parseSoul(composeSoul('Hi', { starters: [starter] }))
  assert.equal(parsed.text, 'Hi')
  assert.deepEqual(parsed.meta.starters, [starter])
})

test('malformed metadata is stripped and treated as an empty crew meta', () => {
  const parsed = parseSoul('Hello there\n\n<!--crew:{"role": }-->')
  assert.equal(parsed.text, 'Hello there')
  assert.deepEqual(parsed.meta, {})
})

// ── team charter ────────────────────────────────────────────────────────────

test('teamCharter names every member and states the mode\'s own steps', () => {
  const members = [
    { id: 'researcher', name: 'Rae', role: 'cites sources' },
    { id: 'builder', name: 'Bo', role: 'ships code' },
  ]
  const cases = [
    ['delegate', 'spawn_result'],
    ['roundtable', 'Round two'],
    ['relay', "the next member's task"],
  ] as const
  for (const [mode, step] of cases) {
    const charter = teamCharter({ name: 'Launch', spec: { members: ['researcher', 'builder'], mode }, members })
    assert.ok(charter.includes('preset "researcher"'), mode)
    assert.ok(charter.includes('preset "builder"'), mode)
    assert.ok(charter.includes(step), `${mode}: ${step}`)
  }
})

// ── identity ────────────────────────────────────────────────────────────────

test('crewHue is deterministic and stays inside 0-359', () => {
  for (const id of ['', 'lead', 'researcher', 'builder-2', 'üñî']) {
    const hue = crewHue(id)
    assert.equal(hue, crewHue(id), id)
    assert.ok(Number.isInteger(hue) && hue >= 0 && hue <= 359, `${id}: ${hue}`)
  }
})

// ── timeline ────────────────────────────────────────────────────────────────

test('agentAt picks the last switch at or before the timestamp', () => {
  const entries = [
    { at: 10, agentId: 'a' },
    { at: 20, agentId: 'b' },
    { at: 30, agentId: 'c' },
  ]
  const cases = [[25, 'b'], [30, 'c'], [100, 'c'], [5, 'a']] as const
  for (const [at, expected] of cases) assert.equal(agentAt(entries, at, 'fallback'), expected, `at ${at}`)
  assert.equal(agentAt(undefined, 5, 'fallback'), 'fallback')
  assert.equal(agentAt([], 5, 'fallback'), 'fallback')
})

test('stampTimeline appends only real switches and keeps the last 40', () => {
  assert.deepEqual(stampTimeline(undefined, 'a0', 0), [{ at: 0, agentId: 'a0' }])
  const entries = [{ at: 1, agentId: 'a0' }]
  assert.deepEqual(stampTimeline(entries, 'a0', 99), entries)
  let timeline = stampTimeline(undefined, 'a0', 0)
  for (let i = 1; i < 45; i++) timeline = stampTimeline(timeline, `a${i}`, i)
  assert.equal(timeline.length, 40)
  assert.equal(timeline[0]!.agentId, 'a5')
  assert.equal(timeline.at(-1)?.agentId, 'a44')
})

// ── usage ───────────────────────────────────────────────────────────────────

test('crewUsage attributes replies and tool calls along the timeline and counts delegations', () => {
  const timeline = [
    { at: 0, agentId: 'lead' },
    { at: 100, agentId: 'research' },
    { at: 190, agentId: 'writer' },
  ]
  const messages = [
    { role: 'user', createdAt: 10, text: 'hi' },
    { role: 'system', createdAt: 20, text: 'briefing' },
    { role: 'assistant', createdAt: 50, text: 'lead reply' },
    { role: 'assistant', createdAt: 150, text: 'research reply' },
    { role: 'assistant', createdAt: 160, tool: { name: 'exec' } },
    { role: 'assistant', createdAt: 170, tool: { name: 'spawn_agent', args: { preset: 'writer' } } },
    { role: 'assistant', createdAt: 200, text: 'writer reply' },
  ]
  assert.deepEqual(crewUsage(messages, timeline, 'fallback'), [
    { agentId: 'writer', replies: 1, tools: 0, lastAt: 200, delegated: 1 },
    { agentId: 'research', replies: 1, tools: 2, lastAt: 170, delegated: 0 },
    { agentId: 'lead', replies: 1, tools: 0, lastAt: 50, delegated: 0 },
  ])
})

// ── preset summary and chips ────────────────────────────────────────────────

test('summarizePreset reads tools and delegate_only from TOML', () => {
  const summary = summarizePreset({
    toml: 'model = "anthropic/claude"\ndelegate_only = true\n\n[tools]\nallow = ["exec", "read"]\ndeny = ["browser"]',
  })
  assert.deepEqual(summary.toolsAllow, ['exec', 'read'])
  assert.deepEqual(summary.toolsDeny, ['browser'])
  assert.equal(summary.delegateOnly, true)
  assert.equal(summary.model, 'anthropic/claude')
})

test('summarizePreset reads dotted tools.allow', () => {
  const summary = summarizePreset({ toml: 'tools.allow = ["web_search", "grep"]' })
  assert.deepEqual(summary.toolsAllow, ['web_search', 'grep'])
})

test('a preset that allows MCP servers gets one chip listing the first two', () => {
  const summary = summarizePreset({ fields: { mcp: { mode: 'allow', servers: ['calendar', 'mail', 'maps'] } } })
  assert.equal(summary.mcpMode, 'allow')
  assert.deepEqual(capabilitiesOf(summary), [{ key: 'mcp', label: 'calendar · mail', icon: 'lucide:plug-zap' }])
})

test('capabilitiesOf shows nothing for a preset that inherits everything', () => {
  assert.deepEqual(capabilitiesOf(EMPTY_PRESET), [])
})

test('capabilitiesOf caps chips at the limit and keeps the most important first', () => {
  const keys = capabilitiesOf(
    { ...EMPTY_PRESET, delegateOnly: true, toolsAllow: ['exec', 'read_file'], mcpMode: 'allow', mcpServers: ['calendar'], sandbox: 'docker', model: 'openai/gpt-5' },
    { members: ['researcher', 'builder'], mode: 'delegate' },
    2,
  ).map((c) => c.key)
  assert.deepEqual(keys, ['team', 'delegate'])
})
