// Command palette core: a tiny registry + fuzzy ranking, kept free of Vue/Nuxt so it can be unit-tested in node.

export type CommandRun = () => void | Promise<void>

export interface PaletteCommand {
  id: string
  title: string
  subtitle?: string
  group: string
  icon?: string
  keywords?: string[]
  shortcut?: string
  run: CommandRun
}

export interface CommandSource {
  id: string
  /** Commands for the current query (may hit the network, e.g. session search). */
  get: (query: string) => PaletteCommand[] | Promise<PaletteCommand[]>
}

export interface CommandGroupResult {
  group: string
  items: PaletteCommand[]
}

export const RECENT_GROUP = 'Recent'
export const MAX_RECENTS = 8
const RECENT_SHOWN = 6

function matchToken(token: string, target: string): number | null {
  let pos = 0
  let prev = -2
  let score = 0
  for (let i = 0; i < token.length; i++) {
    const ch = token[i]!
    const found = target.indexOf(ch, pos)
    if (found === -1) return null
    if (found === 0) score += 10
    else if (found === prev + 1) score += 8
    else if (/[\s\-_/:.,]/.test(target[found - 1]!)) score += 6
    score += 1
    if (prev >= 0 && found > prev + 1) score -= Math.min(found - prev - 1, 4)
    prev = found
    pos = found + 1
  }
  if (target.includes(token)) score += 12
  return score
}

/** Fuzzy subsequence score: every whitespace-separated query token must match; higher is better, null = no match. */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase()
  if (!q) return 0
  const target = text.toLowerCase()
  if (!target) return null
  let total = 0
  for (const token of q.split(/\s+/)) {
    const s = matchToken(token, target)
    if (s === null) return null
    total += s
  }
  return total
}

/** Best weighted score across a command's title, subtitle, keywords and id. */
export function scoreCommand(query: string, cmd: PaletteCommand): number | null {
  const q = query.trim()
  if (!q) return 0
  let best: number | null = null
  const consider = (score: number | null, weight: number) => {
    if (score === null) return
    const value = score * weight
    if (best === null || value > best) best = value
  }
  consider(fuzzyScore(q, cmd.title), 4)
  if (cmd.subtitle) consider(fuzzyScore(q, cmd.subtitle), 1.5)
  for (const keyword of cmd.keywords ?? []) consider(fuzzyScore(q, keyword), 2)
  consider(fuzzyScore(q, cmd.id.replace(/[-_:]/g, ' ')), 1)
  return best
}

function groupInOrder(items: PaletteCommand[]): CommandGroupResult[] {
  const map = new Map<string, PaletteCommand[]>()
  for (const item of items) {
    const list = map.get(item.group)
    if (list) list.push(item)
    else map.set(item.group, [item])
  }
  return [...map.entries()].map(([group, list]) => ({ group, items: list }))
}

export function pushRecent(ids: string[], id: string, max = MAX_RECENTS): string[] {
  return [id, ...ids.filter((existing) => existing !== id)].slice(0, max)
}

/**
 * Grouped palette rows. Empty query: Recent (by recency, excluded from their own groups) then
 * registry order. With a query: only matches, groups ordered by best match, items by score.
 */
export function rankCommands(commands: PaletteCommand[], query: string, recentIds: string[] = []): CommandGroupResult[] {
  const q = query.trim()
  if (!q) {
    const byId = new Map(commands.map((cmd) => [cmd.id, cmd]))
    const recent: PaletteCommand[] = []
    const seen = new Set<string>()
    for (const id of recentIds) {
      const cmd = byId.get(id)
      if (!cmd || seen.has(id)) continue
      seen.add(id)
      recent.push(cmd)
      if (recent.length >= RECENT_SHOWN) break
    }
    const rest = groupInOrder(commands.filter((cmd) => !seen.has(cmd.id)))
    return recent.length ? [{ group: RECENT_GROUP, items: recent }, ...rest] : rest
  }

  const scored: { cmd: PaletteCommand; score: number; order: number }[] = []
  commands.forEach((cmd, order) => {
    const score = scoreCommand(q, cmd)
    if (score !== null) scored.push({ cmd, score, order })
  })
  const groups = new Map<string, { items: typeof scored; best: number; order: number }>()
  for (const entry of scored) {
    const group = groups.get(entry.cmd.group)
    if (group) {
      group.items.push(entry)
      if (entry.score > group.best) group.best = entry.score
    } else {
      groups.set(entry.cmd.group, { items: [entry], best: entry.score, order: entry.order })
    }
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].best - a[1].best || a[1].order - b[1].order)
    .map(([group, value]) => ({
      group,
      items: value.items.sort((a, b) => b.score - a.score || a.order - b.order).map((entry) => entry.cmd),
    }))
}

/** Flatten grouped rows for arrow-key navigation. */
export function flatCommands(groups: CommandGroupResult[]): PaletteCommand[] {
  return groups.flatMap((group) => group.items)
}

/** Registry other features can add commands/sources to. Duplicate ids overwrite; sources never shadow static ids. */
export class CommandRegistry {
  private commands = new Map<string, PaletteCommand>()
  private sources = new Map<string, CommandSource>()

  register(input: PaletteCommand | PaletteCommand[]): () => void {
    const list = Array.isArray(input) ? input : [input]
    for (const cmd of list) this.commands.set(cmd.id, cmd)
    return () => {
      for (const cmd of list) if (this.commands.get(cmd.id) === cmd) this.commands.delete(cmd.id)
    }
  }

  registerSource(source: CommandSource): () => void {
    this.sources.set(source.id, source)
    return () => {
      if (this.sources.get(source.id) === source) this.sources.delete(source.id)
    }
  }

  list(): PaletteCommand[] {
    return [...this.commands.values()]
  }

  async collect(query: string): Promise<PaletteCommand[]> {
    const out = this.list()
    const seen = new Set(out.map((cmd) => cmd.id))
    const results = await Promise.all([...this.sources.values()].map(async (source) => {
      try { return await source.get(query) } catch { return [] }
    }))
    for (const list of results) {
      for (const cmd of list) {
        if (seen.has(cmd.id)) continue
        seen.add(cmd.id)
        out.push(cmd)
      }
    }
    return out
  }

  clear() {
    this.commands.clear()
    this.sources.clear()
  }
}

export const commandRegistry = new CommandRegistry()
