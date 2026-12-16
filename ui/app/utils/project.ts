// Null-safe project directory helpers: v2 allows name-only projects (directory: null).

export interface ProjectDirLike {
  directory?: string | null
}

export type ProjectWorkspace = 'scratch' | 'notes' | 'folder'

export function projectDir(project: ProjectDirLike | null | undefined): string {
  return (project?.directory ?? '').trim()
}

export function isChatsOnly(project: ProjectDirLike | null | undefined): boolean {
  return !projectDir(project)
}

export function projectWorkspace(project: ProjectDirLike | null | undefined): ProjectWorkspace {
  const dir = projectDir(project)
  if (!dir) return 'notes'
  return dir.startsWith('/data/projects/') ? 'scratch' : 'folder'
}

export function sameProjectFolder(project: ProjectDirLike | null | undefined, directory: string | null | undefined): boolean {
  const a = projectDir(project).replace(/\/+$/, '')
  const b = (directory ?? '').trim().replace(/\/+$/, '')
  return !!a && a === b
}
