// Laptop browser card helpers: detect a chrome-devtools-mcp MCP server that points at a
// Chrome DevTools port exposed from the user's laptop over Tailscale.

export interface LaptopServerLike {
  name?: string
  display_name?: string
  state?: string
  enabled?: boolean
  command?: string
  args?: string[]
  url?: string
  tool_count?: number
}

export interface LaptopBrowserStatus {
  configured: boolean
  connected: boolean
  serverName: string | null
  toolCount: number
  host: string | null
  label: 'Connected' | 'Configured (offline)' | 'Not set up'
  tone: 'success' | 'warning' | 'neutral'
}

export const LAPTOP_BROWSER_PLACEHOLDER = '<laptop-tailnet-ip>'

function serverText(server: LaptopServerLike): string {
  return [server.name, server.command, ...(server.args || []), server.url].filter(Boolean).join(' ')
}

export function findLaptopBrowserServer(servers: LaptopServerLike[]): LaptopServerLike | null {
  for (const s of servers) {
    if (/laptop[_-]?chrome/i.test(s.name || '')) return s
    const text = serverText(s)
    if (/chrome-devtools-mcp/i.test(text) || /\b9222\b/.test(text)) return s
  }
  return null
}

/** First `host:port` from a Tailscale IP or `*.ts.net` URL in the server command/args. */
export function detectLaptopHost(server: LaptopServerLike | null): string | null {
  if (!server) return null
  const match = serverText(server).match(/https?:\/\/((?:100\.\d{1,3}\.\d{1,3}\.\d{1,3}|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net))(?::(\d+))?/i)
  if (!match) return null
  return `${match[1]}:${match[2] || '9222'}`
}

export function laptopBrowserStatus(servers: LaptopServerLike[]): LaptopBrowserStatus {
  const server = findLaptopBrowserServer(servers)
  if (!server) {
    return { configured: false, connected: false, serverName: null, toolCount: 0, host: null, label: 'Not set up', tone: 'neutral' }
  }
  const connected = server.state === 'running' && server.enabled !== false
  return {
    configured: true,
    connected,
    serverName: server.display_name || server.name || 'laptop_chrome',
    toolCount: server.tool_count ?? 0,
    host: detectLaptopHost(server),
    label: connected ? 'Connected' : 'Configured (offline)',
    tone: connected ? 'success' : 'warning',
  }
}

export function laptopChromeCommand(): string {
  return '"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --remote-debugging-port=9222 --user-data-dir=/tmp/moltis-cdp --no-first-run'
}

export function tailscaleExposeCommand(port = 9222): string {
  return `tailscale serve --tcp=${port} tcp://127.0.0.1:${port}`
}

export function chromeDevtoolsMcpArgs(host: string = `${LAPTOP_BROWSER_PLACEHOLDER}:9222`): string[] {
  return ['-y', 'chrome-devtools-mcp@latest', `--browser-url=http://${host}`]
}
