// Zero-dependency CDP bridge for the moltis UI's browser panel.
// Discovers a running Chromium via <BROWSER_PROFILE_DIR>/DevToolsActivePort (or BROWSER_DEBUG_PORTS),
// attaches over CDP WebSocket and exposes pages, frames and trusted input as JSON endpoints.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const DEFAULT_VIEWPORT = { width: 1280, height: 720 };
const LIST_CACHE_MS = 1500;
const FETCH_TIMEOUT_MS = 1500;
const CDP_TIMEOUT_MS = 10000;
const FRAME_TIMEOUT_MS = 10000;
const SESSION_IDLE_MS = 20000;
const SWEEP_INTERVAL_MS = 10000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = {
  port: () => Number.parseInt(process.env.PORT || '19290', 10) || 19290,
  bind: () => process.env.BIND || '0.0.0.0',
  profileDir: () => process.env.BROWSER_PROFILE_DIR || '/data/browser/profile',
  debugPorts: () => process.env.BROWSER_DEBUG_PORTS || '',
  devtoolsHost: () => process.env.BROWSER_DEVTOOLS_HOST || '127.0.0.1',
};

// ---------------------------------------------------------------------------
// Pure helpers (exported for unit tests)
// ---------------------------------------------------------------------------

const MOD_ALT = 1;
const MOD_CTRL = 2;
const MOD_META = 4;
const MOD_SHIFT = 8;

const NAMED_KEYS = {
  Enter: { key: 'Enter', code: 'Enter', vk: 13 },
  Tab: { key: 'Tab', code: 'Tab', vk: 9 },
  Escape: { key: 'Escape', code: 'Escape', vk: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
  Delete: { key: 'Delete', code: 'Delete', vk: 46 },
  Space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  Home: { key: 'Home', code: 'Home', vk: 36 },
  End: { key: 'End', code: 'End', vk: 35 },
};

/**
 * Parse a key chord ("Ctrl+Shift+A", "Enter", "ArrowDown", "Space") into CDP key event fields.
 * Returns { key, code, vk, modifiers, text? } or null when the key is unknown.
 */
export function keySpec(input) {
  if (typeof input !== 'string' || input.length === 0) return null;
  let rest = input;
  let modifiers = 0;
  for (;;) {
    const m = /^(Ctrl|Control|Shift|Alt|Meta)\+/i.exec(rest);
    if (!m) break;
    const name = m[1].toLowerCase();
    if (name === 'ctrl' || name === 'control') modifiers |= MOD_CTRL;
    else if (name === 'shift') modifiers |= MOD_SHIFT;
    else if (name === 'alt') modifiers |= MOD_ALT;
    else if (name === 'meta') modifiers |= MOD_META;
    rest = rest.slice(m[0].length);
  }
  if (!rest) return null;

  let spec;
  if (rest === ' ') {
    spec = { ...NAMED_KEYS.Space };
  } else if (NAMED_KEYS[rest]) {
    spec = { ...NAMED_KEYS[rest] };
  } else if (/^[A-Za-z]$/.test(rest)) {
    const up = rest.toUpperCase();
    spec = {
      key: modifiers & MOD_SHIFT ? up : up.toLowerCase(),
      code: `Key${up}`,
      vk: up.charCodeAt(0),
      printable: true,
    };
  } else if (/^[0-9]$/.test(rest)) {
    spec = { key: rest, code: `Digit${rest}`, vk: rest.charCodeAt(0), printable: true };
  } else {
    return null;
  }

  const out = { key: spec.key, code: spec.code, vk: spec.vk, modifiers };
  if (spec.printable && !(modifiers & (MOD_CTRL | MOD_META | MOD_ALT))) out.text = spec.key;
  else if (spec.text !== undefined) out.text = spec.text;
  return out;
}

/** Validate a navigation target: http:, https: or about: only. Returns normalized href or null. */
export function validateUrl(input) {
  if (typeof input !== 'string' || !input.trim()) return null;
  let u;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'about:') return null;
  return u.href;
}

/** True for page targets that are not internal browser surfaces. */
export function isListablePage(t) {
  if (!t || t.type !== 'page') return false;
  const url = typeof t.url === 'string' ? t.url : '';
  if (url.startsWith('devtools://')) return false;
  if (url.startsWith('chrome-untrusted://')) return false;
  if (url.startsWith('chrome://omnibox-popup')) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Chromium discovery
// ---------------------------------------------------------------------------

const listCache = new Map(); // port -> { at, targets }

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readActivePort(dir) {
  try {
    const raw = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8');
    const first = raw.split(/\r?\n/)[0].trim();
    const n = Number.parseInt(first, 10);
    if (Number.isInteger(n) && n > 0 && n < 65536) return n;
  } catch {
    // no profile yet / unreadable
  }
  return null;
}

function candidatePorts() {
  const ports = [];
  const root = env.profileDir();
  const direct = readActivePort(root);
  if (direct) ports.push(direct);
  // Per-session subprofiles: <profileDir>/<name>/DevToolsActivePort (bounded scan).
  try {
    const subdirs = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .slice(0, 12);
    for (const d of subdirs) {
      const n = readActivePort(path.join(root, d.name));
      if (n) ports.push(n);
    }
  } catch {
    // profile dir missing / unreadable
  }
  for (const part of env.debugPorts().split(',')) {
    const n = Number.parseInt(part.trim(), 10);
    if (Number.isInteger(n) && n > 0 && n < 65536) ports.push(n);
  }
  return [...new Set(ports)];
}

async function fetchJson(url, { method = 'GET', timeout = FETCH_TIMEOUT_MS } = {}) {
  const res = await fetch(url, { method, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`http_${res.status}`);
  return await res.json();
}

function normalizeTarget(t) {
  return {
    id: String(t.id),
    type: t.type,
    url: String(t.url || ''),
    title: String(t.title || ''),
    wsUrl: typeof t.webSocketDebuggerUrl === 'string' ? t.webSocketDebuggerUrl : null,
  };
}

async function getPortTargets(port, { fresh = false, timeout = FETCH_TIMEOUT_MS } = {}) {
  const now = Date.now();
  const cached = listCache.get(port);
  if (!fresh && cached && now - cached.at < LIST_CACHE_MS) return cached.targets;
  try {
    const list = await fetchJson(`http://${env.devtoolsHost()}:${port}/json/list`, { timeout });
    if (!Array.isArray(list)) throw new Error('bad_target_list');
    const targets = list.filter((t) => t && t.type === 'page').map(normalizeTarget);
    listCache.set(port, { at: Date.now(), targets });
    return targets;
  } catch {
    listCache.delete(port);
    return null;
  }
}

async function listLiveTargets({ fresh = false } = {}) {
  const host = env.devtoolsHost();
  const out = [];
  for (const port of candidatePorts()) {
    try {
      await fetchJson(`http://${host}:${port}/json/version`, { timeout: FETCH_TIMEOUT_MS });
      const targets = await getPortTargets(port, { fresh, timeout: FETCH_TIMEOUT_MS });
      if (!targets) continue;
      for (const t of targets) {
        if (isListablePage(t)) out.push({ ...t, port });
      }
    } catch {
      // browser died or port is not Chromium; ignore
    }
  }
  const hasRealPage = out.some((t) => t.url !== 'about:blank' && !t.url.startsWith('chrome://newtab'));
  return hasRealPage ? out.filter((t) => !t.url.startsWith('chrome://newtab')) : out;
}

function normalizeWsUrl(wsUrl) {
  try {
    const u = new URL(wsUrl);
    if (u.hostname !== '127.0.0.1') u.hostname = '127.0.0.1';
    return u.href;
  } catch {
    return wsUrl;
  }
}

// ---------------------------------------------------------------------------
// CDP WebSocket client
// ---------------------------------------------------------------------------

class Cdp {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.pending = new Map();
    this.nextId = 1;
    this.connecting = null;
    this.closed = false;
  }

  connect() {
    if (this.closed) return Promise.reject(new Error('cdp_closed'));
    if (this.ws && this.ws.readyState === 1) return Promise.resolve();
    if (this.connecting) return this.connecting;
    this.connecting = new Promise((resolve, reject) => {
      let ws;
      try {
        ws = new WebSocket(this.url);
      } catch (e) {
        this.connecting = null;
        reject(e);
        return;
      }
      const timer = setTimeout(() => {
        this.connecting = null;
        try {
          ws.close();
        } catch {}
        reject(new Error('cdp_connect_timeout'));
      }, 5000);
      ws.onopen = () => {
        clearTimeout(timer);
        this.connecting = null;
        this.ws = ws;
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        this.connecting = null;
        reject(new Error('cdp_connect_failed'));
      };
      ws.onclose = () => this.handleClose(ws);
      ws.onmessage = (ev) => this.handleMessage(ev);
    });
    return this.connecting;
  }

  handleClose(ws) {
    if (this.ws === ws) this.ws = null;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('cdp_socket_closed'));
    }
    this.pending.clear();
  }

  handleMessage(ev) {
    let msg;
    try {
      const raw = typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8');
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.id && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    }
  }

  async send(method, params = {}, timeoutMs = CDP_TIMEOUT_MS) {
    if (this.closed) throw new Error('cdp_closed');
    await this.connect();
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) throw new Error('cdp_socket_closed');
    const id = this.nextId++;
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`cdp_timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ id, method, params }));
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e);
      }
    });
  }

  close() {
    this.closed = true;
    const ws = this.ws;
    this.ws = null;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('cdp_closed'));
    }
    this.pending.clear();
    try {
      ws?.close();
    } catch {}
  }
}

// ---------------------------------------------------------------------------
// Sessions and frame capture
// ---------------------------------------------------------------------------

const sessions = new Map(); // id -> session

async function createSession(target, ownedTab) {
  const cdp = new Cdp(normalizeWsUrl(target.wsUrl));
  await cdp.connect();
  try {
    await cdp.send('Page.enable', {}, 3000);
  } catch {
    // events are not required; commands still work
  }
  const session = {
    id: randomUUID(),
    targetId: target.id,
    port: target.port,
    ownedTab: !!ownedTab,
    cdp,
    lastSeen: Date.now(),
    lastFrame: null,
    frameInFlight: null,
    viewport: null,
    url: target.url,
    title: target.title,
  };
  sessions.set(session.id, session);
  return session;
}

async function readViewport(session, timeoutMs = 1500) {
  try {
    const r = await session.cdp.send(
      'Runtime.evaluate',
      {
        expression: '({ w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 })',
        returnByValue: true,
      },
      timeoutMs,
    );
    const v = r?.result?.value;
    if (!r?.exceptionDetails && v && Number(v.w) > 0 && Number(v.h) > 0) {
      return { width: Number(v.w), height: Number(v.h), scale: Number(v.dpr) || 1 };
    }
  } catch {}
  if (session.lastFrame) {
    return { width: session.lastFrame.width, height: session.lastFrame.height, scale: session.lastFrame.scale };
  }
  return { ...(session.viewport || DEFAULT_VIEWPORT), scale: 1 };
}

async function findTargetMeta(port, targetId) {
  try {
    const list = await getPortTargets(port, { fresh: true, timeout: FETCH_TIMEOUT_MS });
    const t = list?.find((x) => x.id === targetId);
    if (t) return { url: t.url, title: t.title };
  } catch {}
  return null;
}

async function captureFrame(session) {
  const cdp = session.cdp;
  const prev = session.lastFrame;
  let meta = null;
  let dims = null;
  let shot = null;
  let shotErr = null;

  try {
    const r = await cdp.send(
      'Runtime.evaluate',
      {
        expression:
          '({ w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1, url: location.href, title: document.title })',
        returnByValue: true,
      },
      5000,
    );
    const v = r?.result?.value;
    if (!r?.exceptionDetails && v && typeof v === 'object') {
      meta = { url: String(v.url ?? ''), title: String(v.title ?? '') };
      if (Number(v.w) > 0 && Number(v.h) > 0) {
        dims = { width: Number(v.w), height: Number(v.h), scale: Number(v.dpr) || 1 };
      }
    }
  } catch {
    // execution context invalidated mid-navigation; fall back to /json/list metadata
  }

  try {
    const r = await cdp.send(
      'Page.captureScreenshot',
      { format: 'jpeg', quality: 80, captureBeyondViewport: false },
      FRAME_TIMEOUT_MS,
    );
    if (r?.data) shot = r.data;
  } catch (e) {
    shotErr = e;
  }

  if (!meta) {
    const t = await findTargetMeta(session.port, session.targetId);
    meta = t || { url: prev?.url || session.url || '', title: prev?.title || session.title || '' };
  }
  if (!dims) {
    dims = prev
      ? { width: prev.width, height: prev.height, scale: prev.scale }
      : { ...(session.viewport || DEFAULT_VIEWPORT), scale: 1 };
  }

  if (shot) {
    const frame = {
      screenshot: `data:image/jpeg;base64,${shot}`,
      width: dims.width,
      height: dims.height,
      scale: dims.scale,
      url: meta.url,
      title: meta.title,
    };
    session.lastFrame = frame;
    session.url = frame.url;
    session.title = frame.title;
    return { ok: true, ...frame };
  }

  if (prev) {
    const frame = { ...prev, url: meta.url || prev.url, title: meta.title || prev.title };
    session.lastFrame = frame;
    return { ok: true, ...frame, stale: true };
  }

  throw new Error(shotErr?.message || 'screenshot_failed');
}

function frameForSession(session) {
  if (!session.frameInFlight) {
    session.frameInFlight = captureFrame(session).finally(() => {
      session.frameInFlight = null;
    });
  }
  return session.frameInFlight;
}

// ---------------------------------------------------------------------------
// Request handlers
// ---------------------------------------------------------------------------

async function handleOpen(body) {
  const targets = await listLiveTargets();
  if (targets.length === 0) {
    return { status: 503, body: { error: 'no_live_browser', message: 'No live Chromium browser is running' } };
  }

  let target;
  let ownedTab = false;

  if (typeof body.targetId === 'string' && body.targetId) {
    target = targets.find((t) => t.id === body.targetId);
    if (!target) {
      const fresh = await listLiveTargets({ fresh: true });
      target = fresh.find((t) => t.id === body.targetId);
    }
    if (!target) return { status: 404, body: { error: 'target_not_found' } };
  } else if (typeof body.url === 'string' && body.url && body.newTab !== false) {
    const port = (targets.find((t) => t.url !== 'about:blank') || targets[0]).port;
    const host = env.devtoolsHost();
    let created;
    try {
      created = await fetchJson(`http://${host}:${port}/json/new?${encodeURIComponent(body.url)}`, {
        method: 'PUT',
        timeout: 5000,
      });
    } catch (e) {
      return { status: 502, body: { error: `new_tab_failed: ${e.message}` } };
    }
    const id = created?.id;
    if (!id) return { status: 502, body: { error: 'new_tab_failed: missing target id' } };
    let wsUrl = typeof created.webSocketDebuggerUrl === 'string' ? created.webSocketDebuggerUrl : null;
    if (!wsUrl) {
      const deadline = Date.now() + 5000;
      while (!wsUrl && Date.now() < deadline) {
        const list = await getPortTargets(port, { fresh: true, timeout: FETCH_TIMEOUT_MS });
        const found = list?.find((t) => t.id === id);
        if (found?.wsUrl) wsUrl = found.wsUrl;
        else await sleep(100);
      }
    }
    if (!wsUrl) return { status: 502, body: { error: 'new_tab_failed: no websocket url' } };
    target = {
      id,
      port,
      url: String(created.url || body.url),
      title: String(created.title || ''),
      wsUrl,
    };
    ownedTab = true;
  } else {
    target = targets.find((t) => t.url !== 'about:blank') || targets[0];
  }

  if (!target.wsUrl) {
    const list = await getPortTargets(target.port, { fresh: true, timeout: FETCH_TIMEOUT_MS });
    const found = list?.find((t) => t.id === target.id);
    if (found?.wsUrl) target = { ...target, wsUrl: found.wsUrl };
  }
  if (!target.wsUrl) return { status: 502, body: { error: 'target_unreachable' } };

  let session;
  try {
    session = await createSession(target, ownedTab);
  } catch (e) {
    return { status: 502, body: { error: `cdp_attach_failed: ${e.message}` } };
  }
  const dims = await readViewport(session, 1500);
  return {
    status: 200,
    body: {
      session: session.id,
      targetId: target.id,
      url: target.url,
      title: target.title,
      width: dims.width,
      height: dims.height,
      scale: dims.scale,
      ownedTab,
    },
  };
}

async function handleAction(body) {
  const session = sessions.get(body.session);
  if (!session) return { status: 404, body: { error: 'unknown_session' } };
  session.lastSeen = Date.now();
  const cdp = session.cdp;

  try {
    switch (body.type) {
      case 'click': {
        const x = Math.max(0, Number(body.x) || 0);
        const y = Math.max(0, Number(body.y) || 0);
        const button = ['left', 'middle', 'right'].includes(body.button) ? body.button : 'left';
        const buttons = button === 'left' ? 1 : button === 'right' ? 2 : 4;
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mousePressed',
          x,
          y,
          button,
          buttons,
          clickCount: 1,
        });
        await sleep(35);
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          x,
          y,
          button,
          buttons: 0,
          clickCount: 1,
        });
        return { status: 200, body: { ok: true } };
      }
      case 'type': {
        if (typeof body.text !== 'string' || body.text.length === 0) {
          return { status: 400, body: { error: 'text_required' } };
        }
        await cdp.send('Input.insertText', { text: body.text });
        return { status: 200, body: { ok: true } };
      }
      case 'key': {
        const spec = keySpec(body.key);
        if (!spec) return { status: 400, body: { error: 'unknown_key' } };
        const base = {
          key: spec.key,
          code: spec.code,
          windowsVirtualKeyCode: spec.vk,
          nativeVirtualKeyCode: spec.vk,
          modifiers: spec.modifiers,
        };
        const down = { type: 'keyDown', ...base };
        if (spec.text !== undefined) {
          down.text = spec.text;
          down.unmodifiedText = spec.text;
        }
        await cdp.send('Input.dispatchKeyEvent', down);
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
        return { status: 200, body: { ok: true } };
      }
      case 'scroll': {
        const vp =
          session.viewport ||
          (session.lastFrame ? { width: session.lastFrame.width, height: session.lastFrame.height } : DEFAULT_VIEWPORT);
        const x = Number.isFinite(Number(body.x)) && body.x !== undefined && body.x !== null ? Number(body.x) : vp.width / 2;
        const y = Number.isFinite(Number(body.y)) && body.y !== undefined && body.y !== null ? Number(body.y) : vp.height / 2;
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseWheel',
          x,
          y,
          deltaX: Number(body.deltaX) || 0,
          deltaY: Number(body.deltaY) || 0,
        });
        return { status: 200, body: { ok: true } };
      }
      case 'navigate': {
        const target = validateUrl(body.url);
        if (!target) return { status: 400, body: { error: 'invalid_url' } };
        await cdp.send('Page.navigate', { url: target });
        return { status: 200, body: { ok: true, url: target } };
      }
      case 'back':
      case 'forward': {
        const hist = await cdp.send('Page.getNavigationHistory');
        const entries = hist?.entries || [];
        const idx = Number(hist?.currentIndex);
        const next = body.type === 'back' ? idx - 1 : idx + 1;
        if (!Number.isInteger(idx) || next < 0 || next >= entries.length) {
          return { status: 200, body: { ok: true, noop: true } };
        }
        await cdp.send('Page.navigateToHistoryEntry', { entryId: entries[next].id });
        return { status: 200, body: { ok: true } };
      }
      case 'reload': {
        await cdp.send('Page.reload');
        return { status: 200, body: { ok: true } };
      }
      case 'viewport': {
        const width = Math.round(Number(body.width));
        const height = Math.round(Number(body.height));
        if (!Number.isFinite(width) || !Number.isFinite(height)) {
          return { status: 400, body: { error: 'invalid_viewport' } };
        }
        const w = Math.min(3840, Math.max(320, width));
        const h = Math.min(2160, Math.max(320, height));
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: w,
          height: h,
          deviceScaleFactor: 1,
          mobile: !!body.mobile,
        });
        session.viewport = { width: w, height: h };
        return { status: 200, body: { ok: true, width: w, height: h } };
      }
      default:
        return { status: 400, body: { error: 'unknown_action' } };
    }
  } catch (e) {
    return { status: 502, body: { error: e?.message || 'cdp_error' } };
  }
}

async function handleDetach(body) {
  const session = sessions.get(body.session);
  if (!session) return { status: 404, body: { error: 'unknown_session' } };
  sessions.delete(session.id);
  try {
    session.cdp.close();
  } catch {}
  if (body.closeTab === true && session.ownedTab) {
    try {
      await fetch(`http://${env.devtoolsHost()}:${session.port}/json/close/${encodeURIComponent(session.targetId)}`, {
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      // tab may already be gone
    }
  }
  return { status: 200, body: { ok: true } };
}

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

function json(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readJson(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'payload_too_large'));
        req.destroy();
      } else {
        chunks.push(c);
      }
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      let v;
      try {
        v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(new HttpError(400, 'invalid_json'));
      }
      if (!v || typeof v !== 'object' || Array.isArray(v)) return reject(new HttpError(400, 'invalid_body'));
      resolve(v);
    });
    req.on('error', reject);
  });
}

export function createBridgeServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      if (req.method === 'GET' && pathname === '/health') {
        return json(res, 200, { ok: true });
      }
      const token = process.env.BRIDGE_TOKEN || '';
      if (token && req.headers['x-bridge-token'] !== token) {
        return json(res, 401, { error: 'unauthorized' });
      }

      if (req.method === 'GET' && pathname === '/pages') {
        const targets = await listLiveTargets();
        targets.sort((a, b) => {
          const ab = a.url === 'about:blank' ? 1 : 0;
          const bb = b.url === 'about:blank' ? 1 : 0;
          return ab - bb || a.url.localeCompare(b.url);
        });
        const pages = targets.map((t) => ({ id: t.id, port: t.port, url: t.url, title: t.title }));
        return json(res, 200, { pages });
      }

      if (req.method === 'POST' && pathname === '/open') {
        const out = await handleOpen(await readJson(req));
        return json(res, out.status, out.body);
      }

      if (req.method === 'GET' && pathname === '/frame') {
        const session = sessions.get(url.searchParams.get('session') || '');
        if (!session) return json(res, 404, { error: 'unknown_session' });
        session.lastSeen = Date.now();
        try {
          const frame = await frameForSession(session);
          return json(res, 200, frame);
        } catch (e) {
          return json(res, 502, { error: e?.message || 'frame_failed' });
        }
      }

      if (req.method === 'POST' && pathname === '/action') {
        const out = await handleAction(await readJson(req));
        return json(res, out.status, out.body);
      }

      if (req.method === 'POST' && pathname === '/detach') {
        const out = await handleDetach(await readJson(req));
        return json(res, out.status, out.body);
      }

      return json(res, 404, { error: 'not_found' });
    } catch (e) {
      if (e instanceof HttpError) return json(res, e.status, { error: e.message });
      return json(res, 500, { error: e?.message || 'internal_error' });
    }
  });
}

function sweepSessions() {
  const cutoff = Date.now() - SESSION_IDLE_MS;
  for (const [id, s] of sessions) {
    if (s.lastSeen < cutoff) {
      sessions.delete(id);
      try {
        s.cdp.close();
      } catch {}
    }
  }
}

function start() {
  const server = createBridgeServer();
  const port = env.port();
  const bind = env.bind();
  const sweeper = setInterval(sweepSessions, SWEEP_INTERVAL_MS);
  sweeper.unref?.();
  server.listen(port, bind, () => {
    console.log(`browser-bridge listening on http://${bind}:${port}`);
  });
  const shutdown = () => {
    clearInterval(sweeper);
    for (const [, s] of sessions) {
      try {
        s.cdp.close();
      } catch {}
    }
    sessions.clear();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref?.();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return server;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) start();
