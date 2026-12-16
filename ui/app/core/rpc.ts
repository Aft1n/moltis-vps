// Moltis gateway client: JSON-RPC-ish protocol over WebSocket `/ws/chat`.
// Frames: {type:"req",id,method,params} -> {type:"res",id,ok,payload|error}; server pushes
// {type:"event",event,payload,stream?,done?}. Same protocol the native Moltis UI speaks.
import { reactive } from 'vue'

export type ConnStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'unauthorized'

export class RpcFailure extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.name = 'RpcFailure'
    this.code = code
  }
}

export interface EventMeta {
  stream?: unknown
  done?: unknown
  channel?: unknown
}
export type EventHandler<T = any> = (payload: T, meta: EventMeta) => void

// Everything the native UI subscribes to, plus the rest of the documented event names.
export const SUBSCRIBED_EVENTS = [
  'chat', 'error', 'tick', 'shutdown', 'session', 'projects.changed', 'channel', 'presence', 'cron',
  'auth.credentials_changed', 'exec.approval.requested', 'exec.approval.resolved',
  'device.pair.requested', 'device.pair.resolved', 'node.pair.requested', 'node.pair.resolved',
  'node.invoke.request', 'node.telemetry', 'update.available', 'hooks.status', 'push.subscriptions',
  'metrics.update', 'skills.install.progress', 'mcp.status', 'models.updated', 'logs.entry',
  'sandbox.prepare', 'sandbox.image.build', 'sandbox.image.provision', 'sandbox.host.provision',
  'browser.image.pull', 'local-llm.download', 'local-llm.lifecycle', 'location.request',
  'network.audit.entry',
]

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }

class MoltisClient {
  readonly state = reactive({
    status: 'idle' as ConnStatus,
    server: null as null | { version?: string; [k: string]: unknown },
    everConnected: false,
  })
  private ws: WebSocket | null = null
  private seq = 0
  private pending = new Map<string, Pending>()
  private handlers = new Map<string, Set<EventHandler>>()
  private readyHooks = new Set<() => void>()
  private delay = 1000
  private wantOpen = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null

  private nextId() {
    return `ui-${Date.now().toString(36)}-${++this.seq}`
  }

  connect() {
    if (this.wantOpen) return
    this.wantOpen = true
    this.open()
  }

  close() {
    this.wantOpen = false
    clearTimeout(this.reconnectTimer ?? undefined)
    this.ws?.close()
    this.ws = null
    this.state.status = 'idle'
  }

  private open() {
    this.state.status = this.state.everConnected ? 'reconnecting' : 'connecting'
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(`${proto}//${location.host}/ws/chat`)
    this.ws = ws
    let opened = false
    ws.onopen = () => {
      opened = true
      const id = this.nextId()
      this.register(id, 15000).then(
        async (hello: any) => {
          if (hello?.type !== 'hello-ok') return ws.close()
          this.state.server = hello.server ?? null
          this.state.status = 'connected'
          this.state.everConnected = true
          this.delay = 1000
          try {
            await this.rpc('subscribe', { events: SUBSCRIBED_EVENTS })
          } catch { /* events are best-effort */ }
          this.readyHooks.forEach((h) => h())
        },
        () => ws.close(),
      )
      ws.send(JSON.stringify({
        type: 'req', id, method: 'connect',
        params: {
          protocol: { min: 3, max: 4 },
          client: { id: 'web-chat-ui', version: '0.1.0', platform: 'browser', mode: 'operator' },
          locale: navigator.language,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      }))
    }
    ws.onmessage = (evt) => {
      let f: any
      try { f = JSON.parse(evt.data as string) } catch { return }
      if (f.type === 'res' && f.id && this.pending.has(f.id)) {
        const p = this.pending.get(f.id)!
        this.pending.delete(f.id)
        clearTimeout(p.timer)
        if (f.ok) p.resolve(f.payload)
        else {
          if (f.error?.code === 'UNAUTHORIZED') this.state.status = 'unauthorized'
          p.reject(new RpcFailure(f.error?.message || 'request failed', f.error?.code))
        }
        return
      }
      if (f.type === 'req' && f.id) {
        // We do not implement node/device methods; answer so the server does not wait.
        ws.send(JSON.stringify({ type: 'res', id: f.id, ok: false, error: { code: 'UNKNOWN_METHOD', message: `no handler for ${f.method}` } }))
        return
      }
      if (f.type === 'event' && f.event) {
        const meta: EventMeta = { stream: f.stream, done: f.done, channel: f.channel }
        this.handlers.get(f.event)?.forEach((h) => h(f.payload ?? {}, meta))
        this.handlers.get('*')?.forEach((h) => h({ event: f.event, payload: f.payload ?? {} }, meta))
      }
    }
    ws.onclose = () => {
      this.ws = null
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer)
        p.reject(new RpcFailure('disconnected', 'DISCONNECTED'))
        this.pending.delete(id)
      }
      if (!this.wantOpen) return
      // A 401 upgrade closes the socket before any frame, so an expired cookie looks like a
      // flaky network and the client would retry it forever with no events ever arriving.
      // Ask the HTTP side once: if the cookie is gone, stop and let the login gate come back.
      if (!opened) { void this.probeAuth(); return }
      this.state.status = this.state.everConnected ? 'reconnecting' : 'connecting'
      this.scheduleReconnect()
    }
    ws.onerror = () => { /* handled by onclose */ }
  }

  private scheduleReconnect() {
    this.reconnectTimer = setTimeout(() => this.open(), this.delay)
    this.delay = Math.min(this.delay * 1.5, 5000)
  }

  /** A refused upgrade means the session cookie is unusable: tell the app instead of spinning. */
  private async probeAuth() {
    try {
      const res = await fetch('/api/auth/status', { credentials: 'same-origin', headers: { accept: 'application/json' } })
      if (!res.ok) return this.scheduleReconnect()
      const status = await res.json().catch(() => null) as { authenticated?: boolean; auth_disabled?: boolean } | null
      if (!status || status.authenticated || status.auth_disabled) return this.scheduleReconnect()
      this.state.status = 'unauthorized'
      this.wantOpen = false
    } catch {
      // Server unreachable: keep retrying, that is a network problem, not a session one.
      this.scheduleReconnect()
    }
  }

  private register(id: string, timeoutMs: number) {
    const { promise, resolve, reject } = Promise.withResolvers<any>()
    const timer = setTimeout(() => {
      this.pending.delete(id)
      reject(new RpcFailure('timeout', 'TIMEOUT'))
    }, timeoutMs)
    this.pending.set(id, { resolve, reject, timer })
    return promise
  }

  /** Call any gateway RPC method (see docs/moltis-ref/rpc-methods.ts for the list). */
  rpc<T = any>(method: string, params: Record<string, unknown> = {}, timeoutMs = 60000): Promise<T> {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new RpcFailure('not connected', 'DISCONNECTED'))
    const id = this.nextId()
    const p = this.register(id, timeoutMs)
    ws.send(JSON.stringify({ type: 'req', id, method, params }))
    return p
  }

  /** Subscribe to a server event name (e.g. 'chat'); '*' receives {event,payload} for all. Returns unsubscribe. */
  on<T = any>(event: string, handler: EventHandler<T>): () => void {
    let set = this.handlers.get(event)
    if (!set) this.handlers.set(event, (set = new Set()))
    set.add(handler as EventHandler)
    return () => set!.delete(handler as EventHandler)
  }

  /** Runs every time the socket (re)connects and is subscribed. Fires immediately if already connected. */
  onReady(hook: () => void): () => void {
    this.readyHooks.add(hook)
    if (this.state.status === 'connected') hook()
    return () => this.readyHooks.delete(hook)
  }
}

export const moltis = new MoltisClient()
