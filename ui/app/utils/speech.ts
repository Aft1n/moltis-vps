// On-device text-to-speech fallback (Web Speech API). Used when the server has no TTS provider
// configured, so "read aloud" still works on phones and desktops without any API key.
export function deviceSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

function plain(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Speak text on the device itself. Resolves when speech finishes (or immediately if muted). */
export function speakOnDevice(markdown: string, opts: { rate?: number } = {}): Promise<void> {
  if (!deviceSpeechSupported()) return Promise.reject(new Error('This device has no built-in speech'))
  const text = plain(markdown).slice(0, 8000)
  if (!text) return Promise.resolve()
  const synth = window.speechSynthesis
  synth.cancel()
  const voices = synth.getVoices()
  const preferred = voices.find((v) => /en[-_]/i.test(v.lang) && /samantha|google|natural/i.test(v.name)) ?? voices.find((v) => /en[-_]/i.test(v.lang)) ?? voices[0]
  const utter = new SpeechSynthesisUtterance(text)
  if (preferred) utter.voice = preferred
  utter.rate = opts.rate ?? 1.02
  return new Promise((resolve) => {
    utter.onend = () => resolve()
    utter.onerror = () => resolve()
    synth.speak(utter)
  })
}
