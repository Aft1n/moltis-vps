// Navigation model. The sidebar is intentionally small (Grok/Dot style): a few places, then chats.
// Everything operational lives in Settings; `SETTINGS_HUB` feeds the Manage cards there and the
// mobile "More" sheet, so nothing becomes unreachable.
export interface NavItem {
  to: string
  label: string
  icon: string // lucide icon name, e.g. 'lucide:message-circle'
  hint: string // one-line friendly description (shown in menus/empty states)
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Chat', icon: 'lucide:message-circle', hint: 'Talk to your assistant' },
  { to: '/agents', label: 'Crew', icon: 'lucide:users-round', hint: 'Personas and specialised agents' },
  { to: '/skills', label: 'Skills', icon: 'lucide:sparkles', hint: 'Things your assistant knows how to do' },
  { to: '/memory', label: 'Memory', icon: 'lucide:brain', hint: 'What your assistant remembers' },
  { to: '/routines', label: 'Routines', icon: 'lucide:alarm-clock', hint: 'Scheduled tasks and heartbeats' },
  { to: '/projects', label: 'Projects', icon: 'lucide:folder-kanban', hint: 'Group chats and files by project' },
]

export const SETTINGS_HUB: NavItem[] = [
  { to: '/routines', label: 'Routines', icon: 'lucide:alarm-clock', hint: 'Scheduled check-ins, briefings and reminders' },
  { to: '/skills', label: 'Skills', icon: 'lucide:sparkles', hint: 'Things your assistant knows how to do, install or remove' },
  { to: '/channels', label: 'Channels', icon: 'lucide:messages-square', hint: 'Telegram, Discord, WhatsApp and more' },
  { to: '/tools', label: 'Tools', icon: 'lucide:plug-zap', hint: 'Connected apps and MCP servers' },
  { to: '/models', label: 'Models', icon: 'lucide:cpu', hint: 'AI providers and the models you can use' },
  { to: '/advanced', label: 'Advanced', icon: 'lucide:wrench', hint: 'Logs, usage, hooks, nodes, terminal' },
]
