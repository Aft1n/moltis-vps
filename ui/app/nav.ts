// Navigation model. The sidebar dock is intentionally small (Grok/Dot style): Chat, Crew, Routines,
// Projects. Memory and Skills stay reachable through the palette, Settings and deep links; every
// operational page is also listed in `SETTINGS_HUB` for the mobile "More" sheet.
export interface NavItem {
  to: string
  label: string
  icon: string // lucide icon name, e.g. 'lucide:message-circle'
  hint: string // one-line friendly description (shown in menus/empty states)
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Chat', icon: 'lucide:message-circle', hint: 'Talk to your assistant' },
  { to: '/agents', label: 'Crew', icon: 'lucide:users-round', hint: 'Personas, tools and teams' },
  { to: '/routines', label: 'Routines', icon: 'lucide:alarm-clock', hint: 'Scheduled tasks and heartbeats' },
  { to: '/projects', label: 'Projects', icon: 'lucide:folder-kanban', hint: 'Group chats and files by project' },
  { to: '/memory', label: 'Memory', icon: 'lucide:brain', hint: 'What your assistant remembers' },
  { to: '/skills', label: 'Skills', icon: 'lucide:sparkles', hint: 'Things your assistant knows how to do' },
]

/** Top-level dock: desktop sidebar and mobile tab bar read the same four destinations. */
export const DOCK_PATHS = ['/', '/agents', '/routines', '/projects']
export const DOCK: NavItem[] = DOCK_PATHS.map((to) => NAV.find((n) => n.to === to)!).filter(Boolean)

export const SETTINGS_HUB: NavItem[] = [
  { to: '/routines', label: 'Routines', icon: 'lucide:alarm-clock', hint: 'Scheduled check-ins, briefings and reminders' },
  { to: '/skills', label: 'Skills', icon: 'lucide:sparkles', hint: 'Things your assistant knows how to do, install or remove' },
  { to: '/memory', label: 'Memory', icon: 'lucide:brain', hint: 'What your assistant remembers' },
  { to: '/channels', label: 'Channels', icon: 'lucide:messages-square', hint: 'Telegram, Discord, WhatsApp and more' },
  { to: '/tools', label: 'Tools', icon: 'lucide:plug-zap', hint: 'Connected apps and MCP servers' },
  { to: '/models', label: 'Models', icon: 'lucide:cpu', hint: 'AI providers and the models you can use' },
  { to: '/advanced', label: 'Advanced', icon: 'lucide:wrench', hint: 'Logs, usage, hooks, nodes, terminal' },
]
