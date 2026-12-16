// Gate every route behind auth. Login/setup/onboarding pages are owned by the shell agent.
import { carryPromptQuery } from '~/utils/chatAction'

export default defineNuxtRouteMiddleware(async (to) => {
  const conn = useConnection()
  await conn.init()
  const a = conn.auth
  const open = ['/login', '/setup']
  const carry = carryPromptQuery(to.query)
  if (a?.setup_required && to.path !== '/setup') return navigateTo({ path: '/setup', query: carry })
  if (a && !a.setup_required && !a.authenticated && !a.auth_disabled && !open.includes(to.path)) return navigateTo({ path: '/login', query: carry })
  if (a && (a.authenticated || a.auth_disabled) && open.includes(to.path)) return navigateTo({ path: '/', query: carry })
})
