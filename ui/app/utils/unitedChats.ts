// Unite chats is a client-side transcript file, not a new chat: Moltis has no server merge API.
export function unitedChatsFileName(date = new Date()): string {
  return `united-chats-${date.toISOString().slice(0, 10)}.md`
}

export function unitedChatsMarkdown(parts: string[], date = new Date()): string {
  const stamp = date.toISOString().slice(0, 16).replace('T', ' ')
  const header = `# United chats\n\n${parts.length} chats · ${stamp}\n\n> One combined transcript file. Moltis has no server chat-merge API, so this is not a new chat.\n`
  return `${header}\n${parts.map((p) => p.trim()).join('\n\n---\n\n')}\n`
}
