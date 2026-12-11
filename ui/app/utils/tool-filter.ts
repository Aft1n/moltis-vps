// Which tool steps stay out of the chat transcript: browser automation is noise there (the
// screenshots and results live in Canvas / GenUI), while exec, search and read stay visible.
const BROWSER_VERBS = /(evaluate|navigate|click|type|scroll|wait|screenshot|snapshot|open|press|act|find|back|forward|reload|hover|drag|fetch|goto)/

export function isHiddenTool(name?: string | null): boolean {
  if (typeof name !== 'string' || !name.trim()) return false
  const n = name.trim().toLowerCase()
  if (n === 'browser' || n === 'browser tool') return true
  if (/^(web[-_]?browser)/.test(n)) return true
  if (/^browser[-_:]/.test(n)) return true
  return n.includes('browser') && BROWSER_VERBS.test(n)
}
