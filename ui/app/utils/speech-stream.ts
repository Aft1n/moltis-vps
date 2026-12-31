// Pure sentence chunking for pipelined TTS: split prose into speakable chunks and pull complete
// sentences out of a streaming reply without ever re-speaking earlier text.

export const SPEECH_MAX_CHARS = 200
const MIN_CHUNK = 25

const ABBREVIATIONS: Record<string, true> = {
  mr: true, mrs: true, ms: true, dr: true, prof: true, sr: true, jr: true, st: true, vs: true,
  etc: true, fig: true, no: true, approx: true, inc: true, ltd: true, co: true, dept: true,
  est: true, 'e.g': true, 'i.e': true, 'a.m': true, 'p.m': true, 'u.s': true, 'u.k': true, 'ph.d': true,
}
const CLOSERS: Record<string, true> = { '"': true, "'": true, '”': true, '’': true, '»': true, ')': true, ']': true, '」': true, '』': true }
const CJK_END: Record<string, true> = { '。': true, '！': true, '？': true, '；': true, '：': true }
const CJK_CLOSERS: Record<string, true> = { '」': true, '』': true, '”': true, '’': true, '）': true, '】': true }

function wordBefore(text: string, i: number, start: number): string {
  let j = i
  while (j > start && /[\p{L}.]/u.test(text[j - 1]!)) j--
  return text.slice(j, i).toLowerCase()
}

function nextNonSpace(text: string, from: number): number {
  let i = from
  while (i < text.length && /\s/.test(text[i]!)) i++
  return i
}

/** Exclusive end of a chunk if a sentence/clause ends at `i`, else -1. */
function boundaryAt(text: string, start: number, i: number, complete: boolean): number {
  const ch = text[i]!
  if (ch === '\n') return text.slice(start, i).trim() ? i : -1
  if (ch === '.' || ch === '!' || ch === '?') {
    let j = i + 1
    while (j < text.length && !!CLOSERS[text[j]!]) j++
    if (ch === '.') {
      const word = wordBefore(text, i, start)
      if (ABBREVIATIONS[word]) return -1
      // Single-letter initial ("J. Smith"): not a sentence end.
      if (/^[a-z]$/.test(word) && i > start && /\p{Lu}/u.test(text[i - 1]!)) {
        const k = nextNonSpace(text, j)
        if (k < text.length && /\p{Lu}/u.test(text[k]!)) return -1
      }
      if (j >= text.length) return complete ? j : -1
      if (!/\s/.test(text[j]!)) return -1 // 3.14, foo.bar
      const k = nextNonSpace(text, j)
      if (k >= text.length) return complete ? j : -1
      if (/\p{Ll}/u.test(text[k]!)) return -1 // lowercase continuation, not a new sentence
      return j
    }
    if (j >= text.length) return complete ? j : -1
    return /\s/.test(text[j]!) ? j : -1
  }
  if (ch === ';' || ch === ':') {
    const j = i + 1
    if (j >= text.length) return complete ? j : -1
    return /\s/.test(text[j]!) ? j : -1
  }
  if (!!CJK_END[ch]) {
    let j = i + 1
    while (j < text.length && !!CJK_CLOSERS[text[j]!]) j++
    return j
  }
  return -1
}

function findBoundary(text: string, start: number, complete: boolean): number {
  for (let i = start; i < text.length; i++) {
    const b = boundaryAt(text, start, i, complete)
    if (b > start) return b
  }
  return -1
}

/** Cut at a comma or space before `start + maxChars`; fall back to a hard cut. */
function hardSplit(text: string, start: number, maxChars: number): number {
  const max = Math.min(text.length, start + maxChars)
  if (max <= start) return start
  const floor = start + Math.max(1, Math.floor(maxChars * 0.3))
  for (let i = max - 1; i >= floor; i--) {
    const ch = text[i]!
    if (ch === ',' || ch === '，' || ch === '、') return i + 1
  }
  for (let i = max - 1; i >= floor; i--) {
    if (/\s/.test(text[i]!)) return i
  }
  let cut = max
  const code = text.charCodeAt(cut - 1)
  if (code >= 0xd800 && code <= 0xdbff) cut--
  return Math.max(start + 1, cut)
}

/** Split clean prose into natural speakable chunks (each ≤ maxChars unless a single token is longer). */
export function splitSpeechChunks(text: string, maxChars = SPEECH_MAX_CHARS): string[] {
  const limit = Math.max(20, Math.floor(maxChars))
  const pieces: string[] = []
  for (const line of String(text ?? '').split(/\r?\n+/)) {
    const paragraph = line.replace(/\s+/g, ' ').trim()
    if (!paragraph) continue
    let start = 0
    while (start < paragraph.length) {
      while (start < paragraph.length && paragraph[start] === ' ') start++
      if (start >= paragraph.length) break
      let end = findBoundary(paragraph, start, true)
      if (end < 0) end = paragraph.length
      if (end - start > limit) {
        const cut = hardSplit(paragraph, start, limit)
        const piece = paragraph.slice(start, cut).trim()
        if (piece) pieces.push(piece)
        start = Math.max(cut, start + 1)
        continue
      }
      const piece = paragraph.slice(start, end).trim()
      if (piece) pieces.push(piece)
      start = end
    }
  }
  // Merge tiny fragments (<25 chars) into the following chunk when the result still fits.
  const merged: string[] = []
  for (const piece of pieces) {
    const prev = merged.at(-1)
    if (prev && prev.length < MIN_CHUNK && prev.length + 1 + piece.length <= limit) {
      merged[merged.length - 1] = `${prev} ${piece}`
    } else {
      merged.push(piece)
    }
  }
  return merged
}

/**
 * Extract the next complete sentence from a reply that is still growing.
 * `consumed` is the character offset already enqueued; `final` flushes the remaining tail.
 */
export function nextCompleteSpeechChunk(
  buffer: string,
  consumed: number,
  maxChars = SPEECH_MAX_CHARS,
  final = false,
): { chunk: string | null; nextOffset: number } {
  const text = String(buffer ?? '')
  const limit = Math.max(20, Math.floor(maxChars))
  let start = Math.max(0, Math.min(consumed, text.length))
  while (start < text.length && /\s/.test(text[start]!)) start++
  if (start >= text.length) return { chunk: null, nextOffset: final ? text.length : consumed }
  if (final) {
    const tail = text.slice(start).trim()
    return { chunk: tail || null, nextOffset: text.length }
  }
  let end = findBoundary(text, start, false)
  if (end > start) {
    if (text.slice(start, end).trim().length < MIN_CHUNK && end < text.length) {
      const nextEnd = findBoundary(text, end, false)
      if (nextEnd > end && nextEnd - start <= limit) end = nextEnd
    }
    if (end - start > limit) {
      const cut = hardSplit(text, start, limit)
      const piece = text.slice(start, cut).trim()
      return piece ? { chunk: piece, nextOffset: cut } : { chunk: null, nextOffset: consumed }
    }
    const chunk = text.slice(start, end).trim()
    return chunk ? { chunk, nextOffset: end } : { chunk: null, nextOffset: consumed }
  }
  // No sentence end yet: start speaking once a clause is long enough to be worth a request.
  if (text.length - start > limit) {
    const cut = hardSplit(text, start, limit)
    const piece = text.slice(start, cut).trim()
    if (piece) return { chunk: piece, nextOffset: cut }
  }
  return { chunk: null, nextOffset: consumed }
}
