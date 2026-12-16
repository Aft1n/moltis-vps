// Rewind uses the gateway's session-fork primitive internally (it has no in-place truncate RPC),
// then replaces the original session so the user keeps one chat with the later messages gone.
export interface RewindBoundary { role: string; historyIndex?: number; streaming?: boolean }

/** Fork index that keeps the selected message and drops everything after it; null when not a boundary. */
export function rewindPoint(m: RewindBoundary): number | null {
  return (m.role === 'user' || m.role === 'assistant') && !m.streaming && m.historyIndex !== undefined ? m.historyIndex + 1 : null
}

/** Fork index that drops the selected user message and everything after it (undo send). */
export function undoForkPoint(m: RewindBoundary): number | null {
  return m.role === 'user' && !m.streaming && m.historyIndex !== undefined ? m.historyIndex : null
}

/** `dropped` counts raw history entries after the boundary; 0 when the session total is unknown. */
export function rewindPlan(m: RewindBoundary, total?: number | null): { forkPoint: number; dropped: number } | null {
  const forkPoint = rewindPoint(m)
  if (forkPoint === null) return null
  return { forkPoint, dropped: total != null && total > forkPoint ? total - forkPoint : 0 }
}

/** Session fields `sessions.patch` can carry to the replacement chat; agent/node/model/project are inherited by fork. */
export interface RewindIdentity {
  label?: string | null
  model?: string | null
  projectId?: string | null
  modeId?: string | null
  mode_id?: string | null
  mcpDisabled?: boolean
  sandbox_enabled?: boolean | null
  sandbox_image?: string | null
}

export function rewindPatch(entry: RewindIdentity | null | undefined, label?: string | null): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const title = label?.trim() || entry?.label?.trim()
  if (title) out.label = title
  if (entry?.model) out.model = entry.model
  if (entry?.projectId) out.projectId = entry.projectId
  const mode = entry?.modeId || entry?.mode_id
  if (mode) out.modeId = mode
  if (entry?.mcpDisabled) out.mcpDisabled = true
  if (entry?.sandbox_enabled) out.sandboxEnabled = true
  if (entry?.sandbox_image) out.sandboxImage = entry.sandbox_image
  return out
}

export interface MediaMessage {
  historyIndex?: number
  images?: unknown[]
  documents?: unknown[]
  tool?: { result?: { screenshot?: unknown } | null }
}

/** True when a message kept by the rewind carries media the fork will not copy. */
export function retainedHasMedia(messages: MediaMessage[], maxIndex: number): boolean {
  return messages.some((m) =>
    m.historyIndex !== undefined && m.historyIndex <= maxIndex &&
    (!!m.images?.length || !!m.documents?.length || !!m.tool?.result?.screenshot))
}

/** Destructive confirmation; the media caveat shows only when a retained message has media. */
export function rewindConfirmText(dropped: number, opts: { busy?: boolean; media?: boolean } = {}): string {
  return `Delete the ${dropped} message${dropped === 1 ? '' : 's'} after this point? This cannot be undone.`
    + (opts.busy ? ' The running reply will stop first.' : '')
    + (opts.media ? ' Images or files in the kept messages may stop loading: the server does not copy media files when a chat is rewound.' : '')
}
