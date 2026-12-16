// Shared between nuxt.config.ts (build-time manifest) and pwaManifest.test.ts.
type DisplayOverride = 'window-controls-overlay' | 'standalone' | 'fullscreen' | 'minimal-ui' | 'browser'
const displayOverride: DisplayOverride[] = ['window-controls-overlay', 'standalone']

export const PWA_MANIFEST = {
  name: 'Moltis',
  short_name: 'Moltis',
  description: 'Your personal AI assistant.',
  lang: 'en',
  start_url: '/c/main',
  scope: '/',
  display: 'standalone' as const,
  display_override: displayOverride,
  orientation: 'any' as const,
  background_color: '#1d1a17',
  theme_color: '#1d1a17',
  categories: ['productivity', 'utilities'],
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
  ],
  shortcuts: [
    { name: 'New chat', url: '/?new=1', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    { name: 'Routines', url: '/routines', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
  ],
  // OS share sheet → `/?title=…&text=…&url=…`; the app prefills the composer (auto-send is opt-in).
  share_target: {
    action: '/',
    method: 'GET' as const,
    params: { title: 'title', text: 'text', url: 'url' },
  },
}
