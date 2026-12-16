// On-device voice fallbacks (Web Speech API). Used when the server has no TTS/STT provider
// configured, so voice in and out still work on phones and desktops without any API key.
import { messageProse, parseGenUi, splitGenUi, type GenBlock, type GenTreeNode } from '~/utils/genui'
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
  return messageProse(markdown)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const SPEECH_LIMIT = 1200
const isJsonish = (s: string) => /^\s*[{[][\s\S]*[}\]]\s*$/.test(s)

/** Speakable strings for one GenUI block; visual-only and browser/code blocks stay silent. */
function blockSpeech(b: GenBlock): string[] {
  const out: string[] = []
  const add = (v: unknown) => {
    const text = typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : ''
    if (text && !isJsonish(text) && !out.includes(text)) out.push(text)
  }
  const points = (list?: string[]) => { for (const p of list ?? []) add(p) }
  switch (b.type) {
    case 'stat': add(b.value); add(b.label); add(b.title); add(b.hint); break
    case 'cards': add(b.title); for (const c of b.cards ?? []) { add(c.title); add(c.text) } break
    case 'callout': add(b.title); add(b.text); add(b.headline); break
    case 'summary': add(b.headline); add(b.title); add(b.text); points(b.points); break
    case 'table': {
      add(b.title)
      for (const c of b.columns ?? []) add(typeof c === 'string' ? c : c?.title)
      for (const row of (b.rows ?? []).slice(0, 12)) for (const cell of row.slice(0, 6)) add(cell)
      break
    }
    case 'checklist': add(b.title); for (const i of b.items ?? []) { if (typeof i === 'string') add(i); else { add(i.text); add(i.hint) } } break
    case 'links': add(b.title); for (const l of b.links ?? []) { add(l.label); add(l.hint) } break
    case 'quote': add(b.text); add(b.by); add(b.title); break
    case 'kv': add(b.title); for (const p of b.pairs ?? []) { add(p.k); add(p.v) } break
    case 'timeline': add(b.title); for (const e of b.events ?? []) { add(e.title); add(e.text); add(e.at) } break
    case 'comparison': add(b.title); add(b.left?.title); points(b.left?.points); add(b.right?.title); points(b.right?.points); add(b.verdict); break
    case 'progress': add(b.title); if (b.percent !== undefined) add(`${b.percent} percent`); break
    case 'gauge': add(b.title); add(b.value); add(b.label); break
    case 'donut': add(b.title); for (const sgm of b.segments ?? []) add(sgm.label); break
    case 'chart': add(b.title); for (const s of b.series ?? []) add(s.label); break
    case 'flow': add(b.title); for (const n of b.nodes ?? []) add(n.label); break
    case 'funnel': add(b.title); for (const s of b.stages ?? []) add(s.label); break
    case 'waterfall': add(b.title); for (const s of b.steps ?? []) { add(s.label); add(s.hint) } break
    case 'stepper': add(b.title); for (const s of b.steps ?? []) { add(s.label); add(s.hint) } break
    case 'radar': add(b.title); for (const a of b.axes ?? []) add(a.label); break
    case 'bullet': add(b.title); break
    case 'matrix': add(b.title); add(b.xAxis); add(b.yAxis); break
    case 'gantt': add(b.title); for (const t of b.tasks ?? []) add(t.label); break
    case 'tree': {
      add(b.title)
      const walk = (n: GenTreeNode | undefined, depth: number) => {
        if (!n || depth > 4) return
        add(n.label)
        for (const child of n.children ?? []) walk(child, depth + 1)
      }
      walk(b.root, 0)
      break
    }
    case 'choices': add(b.title); add(b.text); break
    case 'actions': for (const a of b.actions ?? []) add(a.label); break
    case 'gallery': add(b.title); for (const img of b.images ?? []) add(img.name); break
    default: break
  }
  return out
}

/**
 * Speakable text for one assistant message: prose in order, plus the words in GenUI cards/blocks.
 * `selection` (from the message Read action) wins outright and appends nothing.
 */
export function speechTextFromMessage(markdown: string, selection?: string): string {
  const selected = (selection ?? '').replace(/\s+/g, ' ').trim()
  if (selected) return selected.slice(0, SPEECH_LIMIT)
  const parts: string[] = []
  for (const segment of splitGenUi(markdown)) {
    if (segment.kind === 'md') {
      const text = plainSpeech(segment.text)
      if (text) parts.push(text)
      continue
    }
    for (const block of parseGenUi(segment.text)) parts.push(...blockSpeech(block))
  }
  const seen = new Set<string>()
  const merged = parts
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => {
      if (!p) return false
      const key = p.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .join(' ')
  return merged.slice(0, SPEECH_LIMIT).trim()
}

/**
 * Speak text on the device itself. Resolves when speech finishes; rejects when the engine
 * never starts (Safari can drop an utterance silently) so callers can surface an error.
 */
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
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(startTimer)
      if (error) reject(error)
      else resolve()
    }
    // No onstart within 2s means the browser accepted the call but never spoke (mobile Safari, no voices).
    const startTimer = setTimeout(() => finish(new Error('The device voice did not start')), 2000)
    utter.onstart = () => clearTimeout(startTimer)
    utter.onend = () => finish()
    utter.onerror = () => finish()
    try {
      synth.resume?.()
      synth.speak(utter)
    } catch (e) {
      finish(e instanceof Error ? e : new Error('The device voice failed to start'))
    }
  })
}
