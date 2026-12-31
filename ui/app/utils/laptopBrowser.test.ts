import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  chromeDevtoolsMcpArgs, detectLaptopHost, laptopBrowserStatus, laptopChromeCommand, tailscaleExposeCommand,
  type LaptopServerLike,
} from './laptopBrowser.ts'

const laptopServer = (extra: Partial<LaptopServerLike> = {}): LaptopServerLike => ({
  name: 'laptop_chrome',
  state: 'running',
  enabled: true,
  command: 'npx',
  args: ['-y', 'chrome-devtools-mcp@latest', '--browser-url=http://100.64.1.2:9222'],
  tool_count: 7,
  ...extra,
})

test('detects laptop browser server by name, args, or port', () => {
  assert.equal(laptopBrowserStatus([]).label, 'Not set up')
  assert.equal(laptopBrowserStatus([{ name: 'filesystem', command: 'npx', args: ['fs'] }]).configured, false)

  const byArgs = laptopBrowserStatus([{ name: 'my_browser', state: 'running', command: 'npx', args: ['chrome-devtools-mcp@latest'] }])
  assert.equal(byArgs.configured, true)
  assert.equal(byArgs.label, 'Connected')

  const byPort = laptopBrowserStatus([{ name: 'custom', state: 'dead', args: ['--browser-url=http://100.100.1.1:9222'] }])
  assert.equal(byPort.configured, true)
  assert.equal(byPort.label, 'Configured (offline)')
  assert.equal(byPort.tone, 'warning')
  assert.equal(byPort.host, '100.100.1.1:9222')
})

test('status, host parsing, and copyable setup commands', () => {
  const status = laptopBrowserStatus([laptopServer()])
  assert.deepEqual(status, {
    configured: true, connected: true, serverName: 'laptop_chrome', toolCount: 7,
    host: '100.64.1.2:9222', label: 'Connected', tone: 'success',
  })
  assert.equal(laptopBrowserStatus([laptopServer({ enabled: false })]).label, 'Configured (offline)')
  assert.equal(laptopBrowserStatus([laptopServer({ display_name: 'Laptop Chrome' })]).serverName, 'Laptop Chrome')

  assert.equal(detectLaptopHost(laptopServer({ args: ['--browser-url=https://my-mac.tail1234.ts.net:9333'] })), 'my-mac.tail1234.ts.net:9333')
  assert.equal(detectLaptopHost(laptopServer({ args: ['--browser-url=http://my-mac.tail1234.ts.net'] })), 'my-mac.tail1234.ts.net:9222')
  assert.equal(detectLaptopHost(laptopServer({ args: ['--browser-url=http://localhost:9222'] })), null)
  assert.equal(detectLaptopHost(null), null)

  assert.match(laptopChromeCommand(), /--remote-debugging-port=9222 --user-data-dir=\/tmp\/moltis-cdp/)
  assert.equal(tailscaleExposeCommand(), 'tailscale serve --tcp=9222 tcp://127.0.0.1:9222')
  assert.deepEqual(chromeDevtoolsMcpArgs(), ['-y', 'chrome-devtools-mcp@latest', '--browser-url=http://<laptop-tailnet-ip>:9222'])
  assert.deepEqual(chromeDevtoolsMcpArgs('100.64.1.2:9222'), ['-y', 'chrome-devtools-mcp@latest', '--browser-url=http://100.64.1.2:9222'])
})
