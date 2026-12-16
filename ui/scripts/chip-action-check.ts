// Headless Chromium check against a local mock gateway: action chips send to the same session,
// and a carried ?q= prompt survives the root/Launchpad redirect and is sent in a fresh session.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile, stat, mkdtemp, rm } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, extname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PORT = Number(process.env.CHIP_CHECK_PORT || 3223)
const CDP_PORT = Number(process.env.CHIP_CHECK_CDP_PORT || 9333)
const DIST = resolve(import.meta.dirname, '../.output/public')
const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const UI_TEXT = [
  'Here are some options.',
  '',
  '```ui',
  JSON.stringify({ blocks: [
    { type: 'actions', actions: [{ label: 'Go deeper', send: 'Go deeper on the topic' }] },
    { type: 'actions', actions: [{ label: 'Expand', send: 'Expand the explanation' }] },
    { type: 'choices', choices: [{ title: 'Fast', text: 'short answers', send: 'Use the fast approach' }] },
    { type: 'actions', actions: [{ label: 'Open a thread', send: '@new Fresh thread\nStart here' }] },
  ] }),
  '```',
  '',
].join('\n')

interface SessionEntry { key: string; label: string; preview: string; messageCount: number }
const sessions = new Map<string, SessionEntry>([
  ['main', { key: 'main', label: 'Launchpad', preview: '', messageCount: 1 }],
  ['session:test', { key: 'session:test', label: 'Test chat', preview: 'Here are some options.', messageCount: 2 }],
])
const history = new Map<string, unknown[]>([
  ['main', [{ role: 'user', content: 'Hello', historyIndex: 0, created_at: 1, seq: 1 }]],
  ['session:test', [
    { role: 'user', content: 'Show me options', historyIndex: 0, created_at: 1, seq: 1 },
    { role: 'assistant', content: UI_TEXT, historyIndex: 1, created_at: 2, seq: 1, run_id: 'seed-run' },
  ]],
])
interface LogEntry { method: string; params: Record<string, unknown> }
const log: LogEntry[] = []
let runSeq = 0

function sessionDto(e: SessionEntry) {
  return {
    ...e, id: e.key, model: null, lastSeenMessageCount: e.messageCount, createdAt: 1, updatedAt: 2, version: 1,
    archived: false, agentId: 'main', agent_id: 'main', projectId: null, modeId: null, mode_id: null, node_id: null,
    mcpDisabled: false, sandbox_enabled: null, sandbox_image: null, worktree_branch: null, parentSessionKey: null,
    forkPoint: null, channelBinding: null, activeChannel: false, externalAgentKind: null, replying: false,
  }
}

function sendJson(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL) {
  const p = url.pathname
  if (p === '/api/auth/status') return sendJson(res, { auth_disabled: true, authenticated: true, has_passkeys: false, has_password: false, setup_required: false, setup_complete: true, setup_code_required: false, webauthn_available: false })
  if (p === '/api/bootstrap') return sendJson(res, { identity: { name: 'Moltis', emoji: '🌸', user_name: 'Test' }, models: [], counts: {} })
  if (p === '/api/gon') return sendJson(res, { identity: { name: 'Moltis', emoji: '🌸', user_name: 'Test' }, voice_enabled: false, tts_enabled: false, stt_enabled: false })
  if (p === '/api/sessions') return sendJson(res, { sessions: [...sessions.values()].map(sessionDto), hasMore: false, nextCursor: null, total: sessions.size })
  const mHist = p.match(/^\/api\/sessions\/([^/]+)\/history$/)
  if (mHist) {
    const key = decodeURIComponent(mHist[1]!)
    const entries = history.get(key) ?? []
    return sendJson(res, { history: entries, hasMore: false, nextCursor: null, totalMessages: entries.length })
  }
  if (p.startsWith('/api/')) return sendJson(res, {}, 200)
  return false
}

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }
async function handleStatic(res: ServerResponse, url: URL) {
  const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '')
  let file = resolve(DIST, rel || 'index.html')
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html')
  } catch {
    file = join(DIST, 'index.html')
  }
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(body)
  } catch {
    res.writeHead(404); res.end('not found')
  }
}

function sendWsFrame(socket: import('node:net').Socket, text: string) {
  const payload = Buffer.from(text)
  let header: Buffer
  if (payload.length < 126) header = Buffer.from([0x81, payload.length])
  else if (payload.length < 65536) {
    header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(payload.length, 2)
  } else {
    header = Buffer.alloc(10); header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(payload.length), 2)
  }
  socket.write(Buffer.concat([header, payload]))
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)
  if (url.pathname === '/__log') return sendJson(res, log)
  if (url.pathname.startsWith('/api/')) {
    const done = await handleApi(req, res, url)
    if (done === false) sendJson(res, {}, 200)
    return
  }
  await handleStatic(res, url)
})

server.on('upgrade', (req, socket) => {
  if (!req.url?.startsWith('/ws/chat')) { socket.destroy(); return }
  const key = req.headers['sec-websocket-key']
  if (!key) { socket.destroy(); return }
  const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  let buf = Buffer.alloc(0)
  const handleRpc = (method: string, params: Record<string, unknown>): unknown => {
    log.push({ method, params })
    if (method === 'connect') return { __hello: true }
    if (method === 'sessions.switch') {
      const key = String(params.key || 'main')
      if (!sessions.has(key)) sessions.set(key, { key, label: key, preview: '', messageCount: 0 })
      return { entry: { key, model: null, messageCount: sessions.get(key)!.messageCount } }
    }
    if (method === 'sessions.fork') {
      const key = `session:fork-${sessions.size}`
      sessions.set(key, { key, label: String(params.label || 'Fork'), preview: '', messageCount: 0 })
      return { sessionKey: key }
    }
    if (method === 'chat.send') {
      const key = String(params._session_key || 'main')
      const s = sessions.get(key)
      if (s) s.messageCount += 2
      return { ok: true, runId: `mock-run-${++runSeq}` }
    }
    if (method === 'chat.peek') return { active: false }
    if (method === 'cron.list') return { jobs: [] }
    if (method === 'cron.status') return {}
    if (method === 'heartbeat.status') return {}
    if (method === 'heartbeat.runs') return { runs: [] }
    if (method === 'channels.status') return { channels: [] }
    if (method === 'agents.list') return { agents: [{ id: 'main', name: 'Moltis', emoji: '🌸', is_default: true }], default_id: 'main' }
    if (method === 'agents.identity.get') return { soul: null }
    if (method === 'agents.preset.get') return { id: String(params.id || 'main'), toml: '', exists: false }
    if (method === 'agents.presets_list') return { presets: [] }
    if (method === 'modes.list') return { modes: [] }
    if (method === 'projects.list') return { projects: [] }
    if (method === 'feedback.status') return { enabled: false, instrumentation_active: false }
    return {}
  }
  socket.on('data', (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk])
    while (buf.length >= 2) {
      const opcode = buf[0]! & 0x0f
      const masked = (buf[1]! & 0x80) !== 0
      let len = buf[1]! & 0x7f
      let off = 2
      if (len === 126) { if (buf.length < off + 2) return; len = buf.readUInt16BE(off); off += 2 }
      else if (len === 127) { if (buf.length < off + 8) return; len = Number(buf.readBigUInt64BE(off)); off += 8 }
      const maskLen = masked ? 4 : 0
      if (buf.length < off + maskLen + len) return
      const mask = masked ? buf.subarray(off, off + 4) : null
      const data = Buffer.from(buf.subarray(off + maskLen, off + maskLen + len))
      buf = buf.subarray(off + maskLen + len)
      if (opcode === 8) { socket.end(); return }
      if (opcode === 9) { socket.write(Buffer.from([0x8a, 0])); continue }
      if (opcode !== 1) continue
      if (mask) for (let i = 0; i < data.length; i++) data[i] = data[i]! ^ mask[i % 4]!
      let frame: { type?: string; id?: string; method?: string; params?: Record<string, unknown> }
      try { frame = JSON.parse(data.toString()) } catch { continue }
      if (frame.type !== 'req' || !frame.id) continue
      const payload = handleRpc(frame.method || '', frame.params || {})
      if (payload && typeof payload === 'object' && '__hello' in payload) {
        sendWsFrame(socket, JSON.stringify({ type: 'res', id: frame.id, ok: true, payload: { type: 'hello-ok', server: { version: 'mock-1' } } }))
      } else {
        sendWsFrame(socket, JSON.stringify({ type: 'res', id: frame.id, ok: true, payload }))
      }
    }
  })
  socket.on('error', () => {})
})

await new Promise<void>((resolveListen) => server.listen(PORT, '127.0.0.1', resolveListen))

const userDir = await mkdtemp(join(tmpdir(), 'moltis-chip-check-'))
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1280,900', 'about:blank',
], { stdio: 'ignore' })
const cleanup = async () => {
  chrome.kill('SIGTERM')
  await new Promise((r) => setTimeout(r, 200))
  server.close()
  await rm(userDir, { recursive: true, force: true }).catch(() => {})
}

async function waitFor<T>(fn: () => Promise<T | null | undefined>, label: string, timeout = 15000): Promise<T> {
  const end = Date.now() + timeout
  let last: unknown
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v } catch (e) { last = e }
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`timeout waiting for ${label}${last ? `: ${last}` : ''}`)
}

class Cdp {
  private id = 0
  private pending = new Map<number, (v: any) => void>()
  ws: WebSocket
  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.onmessage = (ev) => {
      const f = JSON.parse(String(ev.data))
      if (f.id && this.pending.has(f.id)) { this.pending.get(f.id)!(f); this.pending.delete(f.id) }
    }
  }
  async open() { await new Promise<void>((r, j) => { this.ws.onopen = () => r(); this.ws.onerror = () => j(new Error('cdp connect failed')) }) }
  call(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = ++this.id
    return new Promise((resolveCall, reject) => {
      this.pending.set(id, (f) => f.error ? reject(new Error(`${method}: ${f.error.message}`)) : resolveCall(f.result))
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async eval<T>(expression: string): Promise<T> {
    const res = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || 'eval failed')
    return res.result?.value as T
  }
  close() { try { this.ws.close() } catch { /* closed */ } }
}

try {
  await waitFor(async () => {
    const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`).catch(() => null)
    return r?.ok ? true : null
  }, 'Chrome DevTools')

  const newTarget = async (url: string) => {
    const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
    const t = await r.json() as { webSocketDebuggerUrl: string }
    const cdp = new Cdp(t.webSocketDebuggerUrl)
    await cdp.open()
    await cdp.call('Runtime.enable')
    await cdp.call('Page.enable')
    return cdp
  }

  // 1) Chips in an existing chat send to that same session — no new session is created.
  const page = await newTarget('about:blank')
  await page.call('Page.navigate', { url: `http://127.0.0.1:${PORT}/c/session:test` })
  await waitFor(async () => await page.eval<boolean>(`!!document.querySelector('[aria-label="Send: Go deeper"]')`), 'actions chip')
  await waitFor(async () => log.some((e) => e.method === 'sessions.switch' && e.params.key === 'session:test'), 'session connected', 10000)
  await page.eval(`new Promise((r) => setTimeout(r, 300))`)
  const beforeSwitchKeys = log.filter((e) => e.method === 'sessions.switch').map((e) => e.params.key)
  const beforeSendCount = log.filter((e) => e.method === 'chat.send').length
  await page.eval(`document.querySelector('[aria-label="Send: Go deeper"]').click()`)
  await page.eval(`document.querySelector('[aria-label="Send: Expand"]').click()`)
  await page.eval(`[...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '').startsWith('Fast')).click()`)
  await waitFor(async () => {
    const sends = log.filter((e) => e.method === 'chat.send').slice(beforeSendCount)
    return sends.length >= 3 ? sends : null
  }, 'three chip sends')
  const sends = log.filter((e) => e.method === 'chat.send').slice(beforeSendCount)
  assert.deepEqual(sends.map((s) => s.params._session_key), ['session:test', 'session:test', 'session:test'])
  assert.deepEqual(sends.map((s) => s.params.text), ['Go deeper on the topic', 'Expand the explanation', 'Use the fast approach'])
  const afterSwitchKeys = log.filter((e) => e.method === 'sessions.switch').map((e) => e.params.key)
  assert.deepEqual(afterSwitchKeys, beforeSwitchKeys, 'chip click must not switch/create a session')
  assert.equal(await page.eval<string>('location.pathname'), '/c/session:test')
  const userBubbles = await page.eval<string>(`[...document.querySelectorAll('.whitespace-pre-wrap')].map((n) => n.textContent).join('|')`)
  assert.match(userBubbles, /Go deeper on the topic/, 'optimistic user bubble should render')

  // 1b) An explicitly flagged @new chip forks a fresh chat and sends its prompt there (never empty).
  const newThreadChip = await page.eval<boolean>(`!!document.querySelector('[aria-label="Send: Open a thread"]')`)
  assert.ok(newThreadChip, 'reusable @new chip should stay enabled')
  await page.eval(`document.querySelector('[aria-label="Send: Open a thread"]').click()`)
  await waitFor(async () => await page.eval<boolean>(`decodeURIComponent(location.pathname).startsWith('/c/session:fork-') && !location.search.includes('q=')`), 'new-chat chip navigation')
  const forkKey = await page.eval<string>('decodeURIComponent(location.pathname.slice(3))')
  await waitFor(async () => log.some((e) => e.method === 'chat.send' && e.params._session_key === forkKey && e.params.text === 'Start here'), 'new-chat prompt send')
  assert.ok(log.some((e) => e.method === 'sessions.fork'), 'fork should be requested for @new chip')

  // 2) `/?q=` is carried through the root route instead of landing on Launchpad, creates a chat and sends once.
  const page2 = await newTarget('about:blank')
  await page2.call('Page.navigate', { url: `http://127.0.0.1:${PORT}/?q=Expand%20on%20the%20topic` })
  await waitFor(async () => await page2.eval<boolean>(`location.pathname.startsWith('/c/') && !location.search.includes('q=')`), 'carried prompt consumed')
  const newKey = await page2.eval<string>('decodeURIComponent(location.pathname.slice(3))')
  assert.notEqual(newKey, 'main')
  const qSend = await waitFor(async () => {
    const hit = log.filter((e) => e.method === 'chat.send' && e.params._session_key === newKey && e.params.text === 'Expand on the topic')
    return hit.length ? hit : null
  }, 'carried prompt send')
  assert.equal(qSend.length, 1)
  const qSwitch = log.filter((e) => e.method === 'sessions.switch' && e.params.key === newKey)
  assert.ok(qSwitch.length >= 1, 'new session should be switched/created')
  const qHistory = await (await fetch(`http://127.0.0.1:${PORT}/api/sessions/${encodeURIComponent(newKey)}/history`)).json() as { history: unknown[] }
  assert.equal(qHistory.history.length, 0, 'prompt should not be sent twice')

  // 3) Bare initial `/` still lands on Launchpad.
  const page3 = await newTarget('about:blank')
  await page3.call('Page.navigate', { url: `http://127.0.0.1:${PORT}/` })
  await waitFor(async () => (await page3.eval<string>('location.pathname')) === '/c/main', 'launchpad redirect')

  page.close(); page2.close(); page3.close()
  console.log('chip-action-check passed: 3 same-session sends, @new fork + prompt sent, ?q= carried and consumed, Launchpad redirect intact')
} catch (e) {
  console.error('RPC LOG:', JSON.stringify(log.slice(-30), null, 2))
  throw e
} finally {
  await cleanup()
}
