// Rewind is a branch, not an in-place truncate: the gateway exposes no history-delete-to-index
// RPC, so `sessions.fork` at the retained boundary is the only honest primitive.
export interface RewindBoundary { role: string; historyIndex?: number; streaming?: boolean }

/** Fork index that keeps the selected message and drops everything after it; null when not a boundary. */
export function rewindPoint(m: RewindBoundary): number | null {
  return (m.role === 'user' || m.role === 'assistant') && !m.streaming && m.historyIndex !== undefined ? m.historyIndex + 1 : null
}

/** `dropped` counts raw history entries after the boundary; 0 when the session total is unknown. */
export function rewindPlan(m: RewindBoundary, total?: number | null): { forkPoint: number; dropped: number } | null {
  const forkPoint = rewindPoint(m)
  if (forkPoint === null) return null
  return { forkPoint, dropped: total != null && total > forkPoint ? total - forkPoint : 0 }
}
