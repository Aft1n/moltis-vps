// REST helper for the few non-RPC endpoints (auth, uploads, media, bootstrap, push, share).
// Same-origin: the production Caddy proxy and the Nuxt dev proxy both forward /api to Moltis.
export class ApiError extends Error {
  status: number
  data: any
  constructor(status: number, data: any) {
    super(data?.error || data?.message || `HTTP ${status}`)
    this.status = status
    this.data = data
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; headers?: Record<string, string> } = {}): Promise<T> {
  const isRaw = opts.body instanceof Blob || opts.body instanceof ArrayBuffer || opts.body instanceof FormData
  const res = await fetch(path, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    credentials: 'same-origin',
    headers: {
      ...(opts.body !== undefined && !isRaw ? { 'Content-Type': 'application/json' } : {}),
      ...opts.headers,
    },
    body: opts.body === undefined ? undefined : isRaw ? (opts.body as BodyInit) : JSON.stringify(opts.body),
  })
  const text = await res.text()
  let data: any = text
  try { data = text ? JSON.parse(text) : null } catch { /* plain text */ }
  if (!res.ok) throw new ApiError(res.status, data)
  return data as T
}

/** Media files the agent produced live at /api/sessions/{key}/media/{file}. */
export const mediaUrl = (sessionKey: string, file: string) =>
  `/api/sessions/${encodeURIComponent(sessionKey)}/media/${encodeURIComponent(file)}`
