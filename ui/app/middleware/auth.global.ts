// Gate every route behind auth. Login/setup/onboarding pages are owned by the shell agent.
export default defineNuxtRouteMiddleware(async (to) => {
  const conn = useConnection()
  await conn.init()
  const a = conn.auth
  const open = ['/login', '/setup']
  if (a?.setup_required && to.path !== '/setup') return navigateTo('/setup')
  if (a && !a.setup_required && !a.authenticated && !a.auth_disabled && !open.includes(to.path)) return navigateTo('/login')
  if (a && (a.authenticated || a.auth_disabled) && open.includes(to.path)) return navigateTo('/')
})
