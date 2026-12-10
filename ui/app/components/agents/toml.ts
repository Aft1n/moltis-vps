// Cheap structural TOML check for the agent preset editor. The server parses the real thing on
// save, so this only catches the mistakes a person makes by hand (before a round trip).
// shortcut: no multi-line strings or exotic numbers, server stays the authority, upgrade if the
// editor ever has to accept arbitrary moltis.toml documents.

/** First structural problem, with its line number, or null when the text looks parseable. */
export function tomlErrorIn(toml: string): string | null {
  const seen = new Map<string, Set<string>>()
  let section = ''
  let depth = 0
  const lines = toml.split('\n')
  for (let n = 0; n < lines.length; n++) {
    let quote = ''
    let text = ''
    const raw = lines[n]!
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i]!
      if (quote) {
        text += c
        if (quote === '"' && c === '\\') text += raw[++i] ?? ''
        else if (c === quote) quote = ''
      } else if (c === '"' || c === "'") { quote = c; text += c }
      else if (c === '#') break
      else text += c
    }
    if (quote) return `Line ${n + 1}: unterminated string.`
    const line = text.trim()
    if (!line) continue

    if (depth === 0) {
      const header = line.match(/^\[\[?([^\]\s]+)\]\]?$/)
      if (header) { section = header[1]!; continue }
      if (line.startsWith('[')) return `Line ${n + 1}: malformed table header.`
      const pair = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/)
      if (!pair) return `Line ${n + 1}: expected key = value.`
      const key = pair[1]!
      const value = pair[2]!.trim()
      if (!/^["'\d+\-tf[{]/.test(value)) return `Line ${n + 1}: ${key} has an unsupported value.`
      const bucket = seen.get(section) ?? new Set<string>()
      if (bucket.has(key)) return `Line ${n + 1}: duplicate key "${key}".`
      bucket.add(key)
      seen.set(section, bucket)
    }

    const bare = line.replace(/"([^"\\]|\\.)*"|'[^']*'/g, '')
    for (const c of bare) {
      if (c === '[' || c === '{') depth++
      else if (c === ']' || c === '}') depth--
    }
    if (depth < 0) return `Line ${n + 1}: unmatched closing bracket.`
  }
  return depth ? 'Unclosed array or inline table.' : null
}
