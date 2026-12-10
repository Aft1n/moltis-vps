// Sample payloads used by the UI gallery (/ui-preview) so every widget can be seen without a model.
import type { GenBlock } from '~/utils/genui'

export const SAMPLES: GenBlock[] = [
  { type: 'stat', label: 'Monthly spend', value: '$1,284', hint: 'up from $1,120', trend: 14 },
  { type: 'chart', title: 'Weekly output', kind: 'line', unit: 'replies', labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    series: [{ label: 'This week', values: [3, 5, 2, 8, 6] }, { label: 'Last week', values: [2, 4, 3, 5, 4] }] },
  { type: 'chart', title: 'Where the time went', kind: 'bar', series: [{ label: 'Hours', values: [4, 2, 6, 1] }], labels: ['Build', 'Review', 'Meetings', 'Admin'] },
  { type: 'table', columns: ['Model', 'Context', 'Cost / 1M'], rows: [['deepseek-v4-pro', '128k', '$0.40'], ['gpt-6-luna', '200k', '$2.10'], ['claude-haiku-5.5', '200k', '$0.25']] },
  { type: 'checklist', title: 'Launch checklist', items: [{ text: 'Domain moved', done: true }, { text: 'Passkey registered', hint: 'one per device' }, { text: 'Announcement drafted' }] },
  { type: 'timeline', title: 'Deploy', events: [{ title: 'Build passed', at: '22:10', tone: 'success' }, { title: 'Rolling restart', at: '22:14' }, { title: 'Warm-up timeout', at: '22:16', text: 'retried once', tone: 'warning' }] },
  { type: 'cards', cards: [{ title: 'Weekly review', text: 'Fridays at 16:00', icon: 'lucide:calendar-check', to: '/routines' }, { title: 'Launch post', text: 'Draft in your voice', icon: 'lucide:megaphone' }] },
  { type: 'progress', title: 'Context used', percent: 38, hint: 'of what I can hold' },
  { type: 'kv', pairs: [{ k: 'Region', v: 'hel1' }, { k: 'Version', v: '20261023.01' }, { k: 'Models', v: '40' }, { k: 'Provider', v: 'custom-opendesign' }] },
  { type: 'callout', tone: 'warning', title: 'Heads up', text: 'The domain is public; a passkey is safer than a password.' },
  { type: 'gauge', title: 'Budget used', value: 62, max: 100 },
  { type: 'donut', title: 'Crew time', segments: [{ label: 'Muse', value: 12 }, { label: 'Scout', value: 7 }, { label: 'Forge', value: 9 }] },
  { type: 'heatmap', title: 'Activity', cells: Array.from({ length: 35 }, (_, i) => ({ day: String(i % 7), week: Math.floor(i / 7), value: (i * 13) % 9 })) },
  { type: 'kanban', columns: [{ title: 'Todo', items: ['Domain', 'Passkey'] }, { title: 'Doing', items: ['Deploy'] }, { title: 'Done', items: ['Build'] }] },
  { type: 'quote', text: 'Simplicity is the soul of efficiency.', by: 'Austin Freeman' },
  { type: 'diff', diff: '@@ -1 +1 @@\n-old title\n+new title\n+subtitle' },
  { type: 'links', links: [{ label: 'Tailscale docs', href: 'https://tailscale.com/kb/1151/', hint: 'HTTPS' }, { label: 'Moltis docs', href: 'https://docs.moltis.org', hint: 'reference' }] },
  { type: 'actions', actions: [{ label: 'Do it', send: 'Yes, go ahead', icon: 'lucide:check' }, { label: 'Show options', send: 'Show me the options' }] },
  { type: 'choices', choices: [{ title: 'Fast', text: 'cheap, short answers', send: 'Use the fast model' }, { title: 'Deep', text: 'slower, more reasoning', send: 'Use the deep model' }] },
]

export const SAMPLE_HTML = `<body style="font-family:ui-sans-serif;background:#0f0e0d;color:#f6efe7;display:grid;place-items:center;height:100%;margin:0"><div style="text-align:center"><div style="font-size:44px">🛰️</div><h2 style="margin:8px 0">Sandboxed artifact</h2><p style="opacity:.7">Rendered in an isolated iframe. Opt-in only.</p></div></body>`
