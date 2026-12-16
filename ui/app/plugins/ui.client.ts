import '@fontsource-variable/bricolage-grotesque/wght.css'
import '@fontsource-variable/geist-mono/wght.css'

const THEME_COLOR = { dark: '#1d1a17', light: '#f8f4ec' }

// Applies the theme to <html> (class + theme-color meta) and keeps it in sync.
export default defineNuxtPlugin(() => {
  const { resolved } = useTheme()
  const { mode: chatWidth } = useChatWidth()
  const root = document.documentElement
  watchEffect(() => {
    root.dataset.chatWidth = ['wide', 'full'].includes(chatWidth.value) ? chatWidth.value : 'comfortable'
  })
  watchEffect(() => {
    root.classList.toggle('light', resolved.value === 'light')
    root.classList.toggle('dark', resolved.value === 'dark')
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'theme-color'
      document.head.appendChild(meta)
    }
    meta.content = THEME_COLOR[resolved.value]
  })
})
