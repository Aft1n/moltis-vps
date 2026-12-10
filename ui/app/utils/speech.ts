// On-device voice fallbacks (Web Speech API). Used when the server has no TTS/STT provider
// configured, so voice in and out still work on phones and desktops without any API key.
export function deviceSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

/** Browser dictation (SpeechRecognition) exists and the page is a secure context. */
export function dictationSupported(): boolean {
  if (typeof window === 'undefined' || !window.isSecureContext) return false
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition)
}

/** Microphone permission without prompting; 'unknown' when the browser cannot report it. */
export async function microphonePermission(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  try {
    const status = await navigator.permissions?.query({ name: 'microphone' as PermissionName })
    return status?.state as 'granted' | 'denied' | 'prompt'
  } catch {
    return 'unknown'
  }
}

export interface DictationHandlers {
  /** Cumulative transcript so far, interim text included. */
  onText: (text: string) => void
  /** Called once with the final transcript (or a browser error name). */
  onEnd: (text: string, error?: string) => void
}

/** Start browser dictation. Returns a handle to stop it (keeps the text so far). */
export function startDictation(handlers: DictationHandlers): { stop: () => void } {
  const w = window as unknown as {
    SpeechRecognition?: new () => any
    webkitSpeechRecognition?: new () => any
  }
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
  if (!Ctor) throw new Error('Voice typing is not available on this browser')
  const recognition = new Ctor()
  recognition.lang = navigator.language || 'en-US'
  recognition.continuous = true
  recognition.interimResults = true
  let final = ''
  let error: string | undefined
  let ended = false
  const end = () => {
    if (ended) return
    ended = true
    handlers.onEnd(final.trim(), error)
  }
  recognition.onresult = (event: any) => {
    let interim = ''
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i]
      if (result.isFinal) final += result[0]?.transcript ?? ''
      else interim += result[0]?.transcript ?? ''
    }
    handlers.onText((final + interim).replace(/\s+/g, ' ').trimStart())
  }
  recognition.onerror = (event: any) => { error = event?.error }
  recognition.onend = end
  recognition.start()
  return { stop: () => { try { recognition.stop() } catch { /* already stopped */ } } }
}

/** Markdown → speakable plain text (both engines read this). */
export function plainSpeech(markdown: string): string {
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
  const text = plainSpeech(markdown).slice(0, 8000)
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
