import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

// Dev: proxy Moltis through Nuxt so cookies and WebSockets are same-origin.
const target = process.env.MOLTIS_URL || 'http://localhost:13131'
// Moltis verifies the WebSocket Origin against its Host, so a proxied browser Origin is rejected:
// rewrite it to the upstream origin (only needed when MOLTIS_URL is a remote origin).
const upstreamOrigin = new URL(target).origin

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  ssr: false,
  // Stamped once per build; the pwa plugin registers /service-worker.js?v=<this> so a deploy is a new URL
  // and the Cloudflare edge (which caches .js for hours) cannot serve a phone a stale worker.
  runtimeConfig: {
    public: { serviceWorkerVersion: process.env.GITHUB_SHA || process.env.NUXT_BUILD_ID || String(Date.now()) },
  },
  devtools: { enabled: false },
  modules: ['@pinia/nuxt', '@vueuse/nuxt', '@vite-pwa/nuxt', '@nuxt/icon', 'motion-v/nuxt'],
  css: ['~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  icon: { serverBundle: 'local', clientBundle: { scan: true } },
  nitro: {
    devProxy: {
      '/api': { target: `${target}/api`, changeOrigin: true },
      '/graphql': { target: `${target}/graphql`, changeOrigin: true },
      '/ws': { target: `${target}/ws`, changeOrigin: true, ws: true, headers: { Origin: upstreamOrigin } },
    },
    // app/sw/push.js is served at /sw/push.js and imported by the generated service worker.
    publicAssets: [{ dir: fileURLToPath(new URL('./app/sw', import.meta.url)), baseURL: '/sw', maxAge: 0 }],
  },
  app: {
    head: {
      title: 'Moltis',
      htmlAttrs: { lang: 'en', class: 'dark' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content' },
        { name: 'theme-color', content: '#1d1a17' },
        { name: 'description', content: 'Your personal AI assistant.' },
        { name: 'color-scheme', content: 'dark light' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'Moltis' },
      ],
      link: [
        // Explicit: with ssr:false the PWA module's runtime head injection is unreliable, and browsers
        // need this at parse time for installability.
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/icons/favicon-32.png' },
        { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png' },
      ],
      // apply the saved theme before first paint (no dark→light flash)
      script: [{
        innerHTML: "try{var m=localStorage.getItem('moltis-theme')||'system';var l=m==='light'||(m==='system'&&matchMedia('(prefers-color-scheme: light)').matches);document.documentElement.className=l?'light':'dark'}catch(e){}",
      }],
    },
  },
  // PWA: installable app shell, offline fallback, media caching, web push (app/sw/push.js).
  pwa: {
    registerType: 'autoUpdate',
    injectRegister: false,
    manifest: {
      name: 'Moltis',
      short_name: 'Moltis',
      description: 'Your personal AI assistant.',
      lang: 'en',
      start_url: '/c/main',
      scope: '/',
      display: 'standalone',
      display_override: ['window-controls-overlay', 'standalone'],
      orientation: 'any',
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
    },
    strategies: 'buildSW',
    buildSW: {
      swSrc: 'app/sw/service-worker.ts',
      globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,webmanifest}'],
    },
    client: { registerPlugin: false, installPrompt: true, periodicSyncForUpdates: 3600 },
    devOptions: { enabled: false, type: 'module' },
  },
})
