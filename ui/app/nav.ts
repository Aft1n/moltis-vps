// Single source of truth for navigation. Owned by the orchestrator; shell renders it, pages must exist for every `to`.
export interface NavItem {
  to: string
  label: string
  icon: string // lucide icon name, e.g. 'lucide:message-circle'
  hint: string // one-line friendly description (shown in menus/empty states)
  group: 'main' | 'manage' | 'advanced'
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Chat', icon: 'lucide:message-circle', hint: 'Talk to your assistant', group: 'main' },
  { to: '/agents', label: 'Crew', icon: 'lucide:users-round', hint: 'Personas and specialised agents', group: 'main' },
  { to: '/skills', label: 'Skills', icon: 'lucide:sparkles', hint: 'Things your assistant knows how to do', group: 'main' },
  { to: '/memory', label: 'Memory', icon: 'lucide:brain', hint: 'What your assistant remembers', group: 'main' },
  { to: '/routines', label: 'Routines', icon: 'lucide:alarm-clock', hint: 'Scheduled tasks and heartbeats', group: 'main' },
  { to: '/projects', label: 'Projects', icon: 'lucide:folder-kanban', hint: 'Group chats and files by project', group: 'main' },
  { to: '/channels', label: 'Channels', icon: 'lucide:messages-square', hint: 'Telegram, Discord, WhatsApp and more', group: 'manage' },
  { to: '/tools', label: 'Tools', icon: 'lucide:plug-zap', hint: 'Connected apps and MCP servers', group: 'manage' },
  { to: '/models', label: 'Models', icon: 'lucide:cpu', hint: 'AI providers and the models you can use', group: 'manage' },
  { to: '/settings', label: 'Settings', icon: 'lucide:settings-2', hint: 'Profile, voice, security, notifications', group: 'manage' },
  { to: '/advanced', label: 'Advanced', icon: 'lucide:wrench', hint: 'Logs, usage, hooks, nodes, terminal', group: 'advanced' },
]
