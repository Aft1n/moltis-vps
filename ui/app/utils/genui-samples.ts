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
  { type: 'sessions', title: 'Which chat should this go in?', description: 'I found a few conversations about renting a car in Cyprus.', query: 'cyprus', limit: 3 },
  { type: 'gauge', title: 'Budget used', value: 62, max: 100 },
  { type: 'donut', title: 'Crew time', segments: [{ label: 'Muse', value: 12 }, { label: 'Scout', value: 7 }, { label: 'Forge', value: 9 }] },
  { type: 'heatmap', title: 'Activity', cells: Array.from({ length: 35 }, (_, i) => ({ day: String(i % 7), week: Math.floor(i / 7), value: (i * 13) % 9 })) },
  { type: 'kanban', columns: [{ title: 'Todo', items: ['Domain', 'Passkey'] }, { title: 'Doing', items: ['Deploy'] }, { title: 'Done', items: ['Build'] }] },
  { type: 'quote', text: 'Simplicity is the soul of efficiency.', by: 'Austin Freeman' },
  { type: 'diff', diff: '@@ -1 +1 @@\n-old title\n+new title\n+subtitle' },
  { type: 'links', links: [{ label: 'Tailscale docs', href: 'https://tailscale.com/kb/1151/', hint: 'HTTPS' }, { label: 'Moltis docs', href: 'https://docs.moltis.org', hint: 'reference' }] },
  { type: 'actions', actions: [{ label: 'Do it', send: 'Yes, go ahead', icon: 'lucide:check' }, { label: 'Show options', send: 'Show me the options' }] },
  { type: 'choices', choices: [{ title: 'Fast', text: 'cheap, short answers', send: 'Use the fast model' }, { title: 'Deep', text: 'slower, more reasoning', send: 'Use the deep model' }] },
  { type: 'chart', title: 'Requests by tier', kind: 'area', unit: 'req/s', labels: ['09:00', '12:00', '15:00', '18:00', '21:00'],
    series: [{ label: 'Free', values: [120, 180, 240, 210, 150] }, { label: 'Pro', values: [40, 70, 90, 85, 60] }, { label: 'Team', values: [10, 25, 35, 40, 30] }] },
  { type: 'flow', title: 'Checkout', nodes: [{ id: 'cart', label: 'Cart', kind: 'entry' }, { id: 'auth', label: 'Sign in' }, { id: 'pay', label: 'Payment' }, { id: 'ok', label: 'Receipt', kind: 'exit' }, { id: 'fail', label: 'Retry', kind: 'error' }],
    edges: [{ from: 'cart', to: 'auth' }, { from: 'auth', to: 'pay' }, { from: 'pay', to: 'ok', label: 'approved' }, { from: 'pay', to: 'fail', label: 'declined' }, { from: 'fail', to: 'pay', label: 'retry' }] },
  { type: 'funnel', title: 'Signup funnel', stages: [{ label: 'Visited', value: 12400 }, { label: 'Signed up', value: 3100 }, { label: 'Activated', value: 1420 }, { label: 'Paid', value: 380 }] },
  { type: 'treemap', title: 'Spend by area', items: [{ label: 'Infra', value: 42 }, { label: 'Models', value: 28 }, { label: 'Design', value: 12 }, { label: 'Support', value: 9 }, { label: 'Other', value: 5 }] },
  { type: 'radar', title: 'Candidate fit', axes: [{ label: 'Backend', value: 85 }, { label: 'Frontend', value: 60 }, { label: 'Ops', value: 72 }, { label: 'Comms', value: 90 }, { label: 'Design', value: 45 }] },
  { type: 'scatter', title: 'Latency vs load', series: [
    { label: 'Edge', points: [{ x: 10, y: 42 }, { x: 25, y: 51 }, { x: 40, y: 63 }, { x: 60, y: 88 }] },
    { label: 'Origin', points: [{ x: 10, y: 68 }, { x: 25, y: 92 }, { x: 40, y: 118 }, { x: 60, y: 173 }] }] },
  { type: 'waterfall', title: 'MRR movement', steps: [{ label: 'Start', value: 8200, kind: 'start' }, { label: 'New', value: 1400, kind: 'delta' }, { label: 'Churn', value: -620, kind: 'delta' }, { label: 'Expansion', value: 480, kind: 'delta' }, { label: 'End', value: 9460, kind: 'total' }] },
  { type: 'bullet', title: 'Uptime', value: 99.82, target: 99.9, max: 100, hint: 'rolling 30 days' },
  { type: 'tree', title: 'Workspace', root: { label: 'moltis-vps', children: [
    { label: 'ui', children: [{ label: 'app' }, { label: 'skills' }] },
    { label: 'docs', children: [{ label: 'CONTRACT.md' }, { label: 'API-MAP.md' }] },
    { label: 'docker-compose.yml' }] } },
  { type: 'stepper', title: 'Release', steps: [{ label: 'Build', status: 'done' }, { label: 'Verify', status: 'done', hint: 'typecheck + generate' }, { label: 'Publish', status: 'current' }, { label: 'Deploy', status: 'todo' }] },
  { type: 'comparison', title: 'Renderer choice', left: { title: 'Native', points: ['Full token set', 'All block types', 'Slightly larger payload'] }, right: { title: 'A2UI', points: ['Portable protocol', 'Flat, no nested visuals', 'Only core widgets'] }, verdict: 'Native for chat; A2UI when another agent must read the surface.' },
  { type: 'summary', headline: 'Ship it: typecheck and generate passed', points: ['All 14 block types render on mobile', 'Charts stay SVG-only, no chart lib', 'Release asset updated after CI'], tone: 'success' },
  { type: 'gantt', title: 'Migration', tasks: [{ label: 'Schema', start: '2026-10-05', end: '2026-10-09' }, { label: 'Backfill', start: '2026-10-08', end: '2026-10-16' }, { label: 'Cutover', start: '2026-10-17', end: '2026-10-20' }] },
  { type: 'matrix', title: 'Risk vs impact', xAxis: 'impact →', yAxis: 'risk →', items: [{ label: 'Auth rewrite', x: 0.9, y: 0.8 }, { label: 'Copy pass', x: 0.3, y: 0.2 }, { label: 'Cache', x: 0.7, y: 0.45 }, { label: 'Docs', x: 0.35, y: 0.6 }] },
  // Map + embeds: the gallery proves frames under CSP frame-src (OSM loads, unknown hosts fall back).
  { type: 'map', title: 'Paphos', lat: 34.775, lon: 32.424, zoom: 12 },
  { type: 'embed', title: 'OpenStreetMap embed', embed: 'https://www.openstreetmap.org/export/embed.html?bbox=32.30,34.70,32.55,34.85&marker=34.775,32.424&zoom=12' },
  { type: 'embed', title: 'Example article (not embeddable)', embed: 'https://www.example.com/articles/embed' },
  { type: 'table', title: 'Wide model table', columns: ['Model', 'Context', 'Input $/1M', 'Output $/1M', 'Tools', 'Speed', 'Notes'], rows: Array.from({ length: 12 }, (_, i) => [
    `model-${i + 1}`, `${64 * (i + 1)}k`, `$${((i + 1) / 10).toFixed(2)}`, `$${((i + 1) / 5).toFixed(2)}`,
    i % 2 ? 'yes' : 'no', `${(i + 1) * 3} tok/s`,
    `A deliberately long note for row ${i + 1} that must wrap inside its cell instead of widening the page`,
  ]) },
  // Five photos with different shapes (panorama, 4:3, 3:4) prove the viewer contains any image;
  // the last URL exercises the broken-image fallback and stays out of the swipe list.
  { type: 'gallery', images: [
    { url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/72/Paphos_panorama_-_Cyprus_-_3_May_2015.jpg/960px-Paphos_panorama_-_Cyprus_-_3_May_2015.jpg', name: 'Paphos panorama' },
    { url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/fb/Tombs_of_the_Kings_%28Paphos%29.jpg/960px-Tombs_of_the_Kings_%28Paphos%29.jpg', name: 'Tombs of the Kings' },
    { url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/32/Chypre_Agios_Neofytos_Monastere_Troglodyte_-_panoramio.jpg/960px-Chypre_Agios_Neofytos_Monastere_Troglodyte_-_panoramio.jpg', name: 'Agios Neofytos (portrait)' },
    { url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d8/Coral_Bay%2C_Cyprus.jpg/960px-Coral_Bay%2C_Cyprus.jpg', name: 'Coral Bay' },
    { url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/f5/Avakas_Gorge_kz11.jpg/960px-Avakas_Gorge_kz11.jpg', name: 'Avakas Gorge (portrait)' },
    { url: 'https://images.example.invalid/missing.jpg', name: 'Missing image (fallback)' },
  ] },
  { type: 'browser', url: 'https://example.com/checkout', title: 'Example checkout', reason: 'Cloudflare asks for a human check', site: 'example.com' },
]

export const SAMPLE_HTML = `<body style="font-family:ui-sans-serif;background:#0f0e0d;color:#f6efe7;display:grid;place-items:center;height:100%;margin:0"><div style="text-align:center"><div style="font-size:44px">🛰️</div><h2 style="margin:8px 0">Sandboxed artifact</h2><p style="opacity:.7">Rendered in an isolated iframe. Opt-in only.</p></div></body>`
