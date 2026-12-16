// First app load on bare "/" lands on Launchpad; later client-side pushes to "/" (New chat, Cmd+N) stay on the composer.
import { launchpadRedirect } from '~/utils/launchpad'

let initialRoute = true

export default defineNuxtRouteMiddleware((to) => {
  const target = launchpadRedirect({ path: to.path, query: to.query, hash: to.hash }, initialRoute)
  initialRoute = false
  if (target) return navigateTo(target, { replace: true })
})
