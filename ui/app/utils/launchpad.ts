// Initial app-load redirect: a bare root lands on Launchpad; client-side "New chat" and deep links keep their route.
export const LAUNCHPAD_PATH = '/c/main'

export interface LaunchpadRoute {
  path: string
  query?: Record<string, unknown>
  hash?: string
}

/** Only the first route of an app load, and only a bare `/` (no query/hash), redirects to Launchpad. */
export function launchpadRedirect(route: LaunchpadRoute, initial: boolean): string | null {
  if (!initial) return null
  if (route.path !== '/') return null
  if (route.query && Object.keys(route.query).length > 0) return null
  if (route.hash && route.hash !== '#') return null
  return LAUNCHPAD_PATH
}
