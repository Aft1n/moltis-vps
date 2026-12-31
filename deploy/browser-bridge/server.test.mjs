import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { keySpec, validateUrl } from './server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(__dirname, 'server.mjs');

const CHROME_CANDIDATES = [
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].filter(Boolean);

const chromeBin = CHROME_CANDIDATES.find((p) => {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      lastErr = e;
    }
    await sleep(50);
  }
  throw new Error(`timeout waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

async function api(base, method, pathname, body) {
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, body: json };
}

// Direct CDP evaluation against a page target (independent of the bridge) to inspect page state.
async function cdpEval(cdpPort, matchUrlPrefix, expression) {
  const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
  const target = list.find((t) => t.type === 'page' && String(t.url).startsWith(matchUrlPrefix));
  if (!target) throw new Error(`no target for ${matchUrlPrefix}`);
  return await new Promise((resolve, reject) => {
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {}
      reject(new Error('cdp eval timeout'));
    }, 5000);
    ws.onopen = () =>
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    ws.onmessage = (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
      if (msg.id === 1) {
        clearTimeout(timer);
        try {
          ws.close();
        } catch {}
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result?.result?.value);
      }
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('cdp ws error'));
    };
  });
}

// ---------------------------------------------------------------------------
// Pure unit tests
// ---------------------------------------------------------------------------

test('keySpec parses modifiers and named keys', () => {
  assert.deepEqual(keySpec('Ctrl+A'), { key: 'a', code: 'KeyA', vk: 65, modifiers: 2 });
  assert.deepEqual(keySpec('Enter'), { key: 'Enter', code: 'Enter', vk: 13, modifiers: 0 });
  assert.deepEqual(keySpec('Shift+Tab'), { key: 'Tab', code: 'Tab', vk: 9, modifiers: 8 });
  assert.deepEqual(keySpec('Ctrl+Shift+A'), { key: 'A', code: 'KeyA', vk: 65, modifiers: 10 });
  assert.deepEqual(keySpec('Ctrl+C'), { key: 'c', code: 'KeyC', vk: 67, modifiers: 2 });
  assert.deepEqual(keySpec('Ctrl+V'), { key: 'v', code: 'KeyV', vk: 86, modifiers: 2 });
  assert.deepEqual(keySpec('Alt+ArrowLeft'), { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37, modifiers: 1 });
  assert.equal(keySpec('Escape').vk, 27);
  assert.equal(keySpec('Backspace').vk, 8);
  assert.equal(keySpec('Delete').vk, 46);
  assert.equal(keySpec('Space').key, ' ');
  assert.equal(keySpec('Space').vk, 32);
  assert.equal(keySpec('Space').text, ' ');
  assert.equal(keySpec(' ').vk, 32);
  assert.equal(keySpec('ArrowUp').vk, 38);
  assert.equal(keySpec('ArrowDown').vk, 40);
  assert.equal(keySpec('ArrowRight').vk, 39);
  assert.equal(keySpec('Home').vk, 36);
  assert.equal(keySpec('End').vk, 35);
  assert.equal(keySpec('A').key, 'a');
  assert.equal(keySpec('A').text, 'a');
  assert.equal(keySpec('Shift+A').key, 'A');
  assert.equal(keySpec('Shift+A').text, 'A');
  assert.equal(keySpec('Ctrl+A').text, undefined);
  assert.equal(keySpec('Meta+C').modifiers, 4);
  assert.equal(keySpec('NotAKey'), null);
  assert.equal(keySpec(''), null);
  assert.equal(keySpec(null), null);
});

test('validateUrl allows only http/https/about', () => {
  assert.equal(validateUrl('http://127.0.0.1:8080/page1'), 'http://127.0.0.1:8080/page1');
  assert.equal(validateUrl('https://example.com'), 'https://example.com/');
  assert.equal(validateUrl('about:blank'), 'about:blank');
  assert.equal(validateUrl('javascript:alert(1)'), null);
  assert.equal(validateUrl('file:///etc/passwd'), null);
  assert.equal(validateUrl('data:text/html,hi'), null);
  assert.equal(validateUrl('not a url'), null);
  assert.equal(validateUrl(''), null);
  assert.equal(validateUrl(42), null);
});

// ---------------------------------------------------------------------------
// Real-Chrome integration tests
// ---------------------------------------------------------------------------

test('bridge integration with real Chrome', { skip: chromeBin ? false : 'Chrome binary not found' }, async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-bridge-test-'));
  const profileDir = path.join(tmpRoot, 'profile');
  fs.mkdirSync(profileDir);
  const userDataDir = path.join(tmpRoot, 'chrome');
  const cdpPort = await freePort();
  const bridgePort = await freePort();

  const pages = {
    '/page1': '<!doctype html><title>Page One</title><h1>Hello</h1>',
    '/page2': '<!doctype html><title>Page Two</title><h1>Two</h1>',
    '/input':
      '<!doctype html><title>Input Test</title><style>body{margin:0}</style>' +
      '<input id="i" style="position:absolute;left:0;top:0;width:300px;height:40px">' +
      '<button id="b" style="position:absolute;left:0;top:80px;width:120px;height:40px">Click</button>' +
      '<script>' +
      'window.clicks=0;window.enters=0;' +
      "document.getElementById('b').addEventListener('click',()=>{window.clicks++;});" +
      "document.getElementById('i').addEventListener('keydown',(e)=>{if(e.key==='Enter')window.enters++;});" +
      '</script>',
    '/tall':
      '<!doctype html><title>Tall Page</title><style>body{margin:0}</style>' +
      '<div style="height:3000px;background:#eee">tall</div>',
  };
  const pageServer = http.createServer((req, res) => {
    const body = pages[new URL(req.url, 'http://x').pathname];
    if (!body) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(body);
  });
  await new Promise((resolve) => pageServer.listen(0, '127.0.0.1', resolve));
  const httpBase = `http://127.0.0.1:${pageServer.address().port}`;

  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--disable-gpu',
      '--enable-automation',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let chromeExited = false;
  chrome.once('exit', () => {
    chromeExited = true;
  });

  let bridge;
  let bridgeLog = '';
  try {
    await waitFor(async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${cdpPort}/json/version`, { signal: AbortSignal.timeout(1000) });
        return r.ok;
      } catch {
        return false;
      }
    }, 15000, 'Chrome DevTools endpoint');

    bridge = spawn(process.execPath, [SERVER], {
      env: {
        ...process.env,
        PORT: String(bridgePort),
        BIND: '127.0.0.1',
        BROWSER_PROFILE_DIR: profileDir,
        BROWSER_DEBUG_PORTS: String(cdpPort),
        BROWSER_DEVTOOLS_HOST: '127.0.0.1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    bridge.stdout.on('data', (d) => (bridgeLog += d));
    bridge.stderr.on('data', (d) => (bridgeLog += d));

    const base = `http://127.0.0.1:${bridgePort}`;
    await waitFor(async () => {
      try {
        const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1000) });
        return r.ok;
      } catch {
        return false;
      }
    }, 10000, 'bridge /health');

    let owned;
    let nonOwned;

    await t.test('GET /health and /pages list the live page target', async () => {
      const h = await api(base, 'GET', '/health');
      assert.equal(h.status, 200);
      assert.deepEqual(h.body, { ok: true });
      const r = await api(base, 'GET', '/pages');
      assert.equal(r.status, 200);
      assert.ok(Array.isArray(r.body.pages));
      assert.ok(r.body.pages.length >= 1, JSON.stringify(r.body));
      for (const p of r.body.pages) {
        assert.equal(typeof p.id, 'string');
        assert.equal(typeof p.port, 'number');
        assert.equal(typeof p.url, 'string');
        assert.equal(typeof p.title, 'string');
      }
    });

    await t.test('POST /open opens a new owned tab; /open without url attaches to it', async () => {
      const page1 = `${httpBase}/page1`;
      const r = await api(base, 'POST', '/open', { url: page1, newTab: true });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      owned = r.body;
      assert.equal(owned.ownedTab, true);
      assert.equal(typeof owned.session, 'string');
      assert.ok(owned.targetId.length > 0);
      assert.ok(owned.width > 0 && owned.height > 0);
      assert.ok(owned.scale >= 1);
      await waitFor(
        async () => (await api(base, 'GET', '/pages')).body.pages.some((p) => p.id === owned.targetId && p.url === page1),
        5000,
        'new tab in /pages',
      );

      const attach = await api(base, 'POST', '/open', {});
      assert.equal(attach.status, 200, JSON.stringify(attach.body));
      nonOwned = attach.body;
      assert.equal(nonOwned.ownedTab, false);
      assert.equal(nonOwned.targetId, owned.targetId);
      assert.notEqual(nonOwned.session, owned.session);
    });

    await t.test('GET /frame returns a JPEG; viewport action changes reported size', async () => {
      let frame;
      await waitFor(async () => {
        const r = await api(base, 'GET', `/frame?session=${owned.session}`);
        if (r.status !== 200) return false;
        if (!String(r.body.screenshot || '').startsWith('data:image/jpeg;base64,')) return false;
        if (!String(r.body.url || '').startsWith(`${httpBase}/page1`)) return false;
        frame = r.body;
        return true;
      }, 8000, 'first frame of page1');
      const buf = Buffer.from(frame.screenshot.split(',')[1], 'base64');
      assert.equal(buf[0], 0xff);
      assert.equal(buf[1], 0xd8);
      assert.ok(frame.width > 0 && frame.height > 0);
      assert.ok(frame.scale >= 1);
      assert.equal(frame.title, 'Page One');

      const vp = await api(base, 'POST', '/action', { session: owned.session, type: 'viewport', width: 900, height: 600 });
      assert.equal(vp.status, 200, JSON.stringify(vp.body));
      assert.equal(vp.body.width, 900);
      assert.equal(vp.body.height, 600);

      await waitFor(async () => {
        const r = await api(base, 'GET', `/frame?session=${owned.session}`);
        return r.status === 200 && r.body.width === 900 && r.body.height === 600;
      }, 5000, 'frame at 900x600');

      // Coalesced concurrent polls still succeed.
      const [f1, f2] = await Promise.all([
        api(base, 'GET', `/frame?session=${owned.session}`),
        api(base, 'GET', `/frame?session=${owned.session}`),
      ]);
      assert.equal(f1.status, 200);
      assert.equal(f2.status, 200);
      assert.equal(f1.body.width, 900);
    });

    await t.test('trusted input: click, type, key, scroll; navigate rejects javascript:', async () => {
      const inputPage = `${httpBase}/input`;
      const open = await api(base, 'POST', '/open', { url: inputPage, newTab: true });
      assert.equal(open.status, 200, JSON.stringify(open.body));
      const s = open.body.session;
      try {
        await waitFor(async () => {
          const r = await api(base, 'GET', `/frame?session=${s}`);
          return r.status === 200 && r.body.title === 'Input Test' && String(r.body.url).startsWith(inputPage);
        }, 8000, 'input page loaded');

        const click = await api(base, 'POST', '/action', { session: s, type: 'click', x: 30, y: 90 });
        assert.equal(click.status, 200, JSON.stringify(click.body));
        assert.equal(click.body.ok, true);
        await waitFor(async () => (await cdpEval(cdpPort, inputPage, 'window.clicks')) === 1, 3000, 'click handler');

        const clickInput = await api(base, 'POST', '/action', { session: s, type: 'click', x: 50, y: 20 });
        assert.equal(clickInput.status, 200);

        const typed = await api(base, 'POST', '/action', { session: s, type: 'type', text: 'hello world' });
        assert.equal(typed.status, 200);

        const enter = await api(base, 'POST', '/action', { session: s, type: 'key', key: 'Enter' });
        assert.equal(enter.status, 200);

        await waitFor(
          async () => (await cdpEval(cdpPort, inputPage, '({v: document.getElementById("i").value, e: window.enters})')).v === 'hello world',
          3000,
          'typed text in input',
        );
        const state = await cdpEval(cdpPort, inputPage, '({v: document.getElementById("i").value, e: window.enters})');
        assert.equal(state.v, 'hello world');
        assert.equal(state.e, 1);

        const bad = await api(base, 'POST', '/action', { session: s, type: 'navigate', url: 'javascript:alert(1)' });
        assert.equal(bad.status, 400);
        assert.equal(typeof bad.body.error, 'string');

        const unknown = await api(base, 'POST', '/action', { session: 'nope', type: 'reload' });
        assert.equal(unknown.status, 404);
        assert.equal(unknown.body.error, 'unknown_session');
      } finally {
        await api(base, 'POST', '/detach', { session: s, closeTab: true });
      }

      const tallPage = `${httpBase}/tall`;
      const tallOpen = await api(base, 'POST', '/open', { url: tallPage, newTab: true });
      assert.equal(tallOpen.status, 200, JSON.stringify(tallOpen.body));
      const ts = tallOpen.body.session;
      try {
        await waitFor(async () => {
          const r = await api(base, 'GET', `/frame?session=${ts}`);
          return r.status === 200 && r.body.title === 'Tall Page';
        }, 8000, 'tall page loaded');
        const sc = await api(base, 'POST', '/action', { session: ts, type: 'scroll', deltaY: 500 });
        assert.equal(sc.status, 200, JSON.stringify(sc.body));
        await waitFor(async () => (await cdpEval(cdpPort, tallPage, 'window.scrollY')) > 0, 3000, 'scrollY > 0');
      } finally {
        await api(base, 'POST', '/detach', { session: ts, closeTab: true });
      }
    });

    await t.test('POST /detach closes only owned tabs; browser and original page survive', async () => {
      // Detach without closeTab leaves the target open.
      const page2 = `${httpBase}/page2`;
      const open2 = await api(base, 'POST', '/open', { url: page2, newTab: true });
      assert.equal(open2.status, 200, JSON.stringify(open2.body));
      const attach2 = await api(base, 'POST', '/open', { targetId: open2.body.targetId });
      assert.equal(attach2.status, 200);
      assert.equal(attach2.body.ownedTab, false);
      await api(base, 'POST', '/detach', { session: attach2.body.session });
      let list = (await api(base, 'GET', '/pages')).body.pages;
      assert.ok(list.some((p) => p.id === open2.body.targetId), 'detach without closeTab must leave tab open');
      await api(base, 'POST', '/detach', { session: open2.body.session, closeTab: true });
      await waitFor(
        async () => !(await api(base, 'GET', '/pages')).body.pages.some((p) => p.id === open2.body.targetId),
        5000,
        'owned page2 closed',
      );

      // closeTab:true on a non-owned session must not close the tab.
      const r1 = await api(base, 'POST', '/detach', { session: nonOwned.session, closeTab: true });
      assert.equal(r1.status, 200);
      list = (await api(base, 'GET', '/pages')).body.pages;
      assert.ok(list.some((p) => p.id === owned.targetId), 'non-owned tab must stay open');

      // closeTab:true on the owned session closes the tab.
      const r2 = await api(base, 'POST', '/detach', { session: owned.session, closeTab: true });
      assert.equal(r2.status, 200);
      await waitFor(
        async () => !(await api(base, 'GET', '/pages')).body.pages.some((p) => p.id === owned.targetId),
        5000,
        'owned page1 closed',
      );

      // Browser and original about:blank page remain alive.
      list = (await api(base, 'GET', '/pages')).body.pages;
      assert.ok(list.some((p) => p.url === 'about:blank'), JSON.stringify(list));
      assert.equal(chromeExited, false);
      const ver = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
      assert.equal(ver.ok, true);

      const unknownFrame = await api(base, 'GET', '/frame?session=missing');
      assert.equal(unknownFrame.status, 404);
      assert.equal(unknownFrame.body.error, 'unknown_session');
      const missingTarget = await api(base, 'POST', '/open', { targetId: 'does-not-exist' });
      assert.equal(missingTarget.status, 404);
      assert.equal(missingTarget.body.error, 'target_not_found');
    });
  } catch (e) {
    if (bridgeLog) e.message += `\n--- bridge log ---\n${bridgeLog}`;
    throw e;
  } finally {
    try {
      bridge?.kill('SIGTERM');
    } catch {}
    try {
      chrome.kill('SIGTERM');
    } catch {}
    const deadline = Date.now() + 5000;
    while (!chromeExited && Date.now() < deadline) await sleep(50);
    if (!chromeExited) {
      try {
        chrome.kill('SIGKILL');
      } catch {}
      await sleep(300);
    }
    await new Promise((resolve) => pageServer.close(resolve));
    await sleep(300);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
