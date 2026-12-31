// Memory: memory.* RPCs (status, config, QMD) and the Managed Files tree (/api/files).
import { ref, shallowRef } from 'vue'
import { useMoltis } from '~/composables/useMoltis'
import { createSharedComposable, errMsg } from './shared'
import {
  addMemoryEntry, parseMemoryTimeline, removeMemoryEntry, restoreMemoryEntry, serializeMemoryTimeline,
  updateMemoryEntry, type MemoryEntry, type MemorySourceChat,
} from '~/utils/memoryTimeline'

/**
 * UI-saved memories ("Remember this" / Save to memory) live in a normal memory Markdown file inside the
 * main agent's workspace, which the memory watcher indexes (agents.files.get/set is the only direct memory
 * file RPC on the gateway; /api/files is the separate Managed Files tree). Provenance links ride in the
 * entry footer, so no server change is needed.
 */
export const MEMORY_TIMELINE_AGENT = 'main'
export const MEMORY_TIMELINE_FILE = 'memory/timeline.md'

export interface MemoryStatus {
  available?: boolean
  has_embeddings?: boolean
  backend?: string
  total_files?: number
  total_chunks?: number
  embedding_model?: string
  db_size_display?: string
  backend_type?: string
  hnsw_percent?: number | null
}

export interface MemoryConfig {
  style: string
  agent_write_mode: string
  user_profile_write_mode: string
  backend: string
  provider: string
  citations: string
  llm_reranking: boolean
  search_merge_strategy: string
  session_export: string
  prompt_memory_mode: string
  qmd_feature_enabled?: boolean
  zvec_feature_enabled?: boolean
  enable_prefetch: boolean
  prefetch_limit: number
  auto_extract_interval: number
  enable_session_summary: boolean
  enable_self_improvement: boolean
  disable_rag: boolean
}

export interface QmdStatus {
  available?: boolean
  version?: string
}

export interface FileEntry {
  name: string
  path: string
  kind: 'file' | 'directory' | 'other'
  sizeBytes: number | null
  modifiedAt: string | null
}

export interface FilePreview {
  text: string | null
  url: string
  mime: string
  size: number
}

/** X-Moltis-File-Path: base64url(UTF-8 path), as the native Files page sends it. */
function pathHeader(path: string): string {
  const bytes = new TextEncoder().encode(path)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `base64url:${btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`
}

async function fail(response: Response, fallback: string): Promise<never> {
  const body = await response.text().catch(() => '')
  let message = body.trim()
  try {
    const parsed: unknown = JSON.parse(message)
    if (parsed && typeof parsed === 'object') {
      const e = Reflect.get(parsed, 'error')
      const m = Reflect.get(parsed, 'message')
      message = typeof e === 'string' ? e : typeof m === 'string' ? m : message
    }
  } catch { /* plain text is fine */ }
  throw new Error(message || fallback)
}

export const useMemory = createSharedComposable(() => {
  const { rpc, onReady } = useMoltis()

  const status = shallowRef<MemoryStatus | null>(null)
  const config = shallowRef<MemoryConfig | null>(null)
  const qmd = shallowRef<QmdStatus | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const saving = ref(false)

  const filePath = ref('')
  const files = shallowRef<FileEntry[]>([])
  const filesLoading = ref(false)
  const filesError = ref<string | null>(null)

  const timeline = shallowRef<MemoryEntry[]>([])
  const timelineLoading = ref(false)
  const timelineError = ref<string | null>(null)
  const timelineLoaded = ref(false)
  let timelineSeq = 0

  async function refresh() {
    loading.value = true
    try {
      const [s, c, q] = await Promise.all([
        rpc<MemoryStatus>('memory.status', {}),
        rpc<Partial<MemoryConfig>>('memory.config.get', {}),
        rpc<QmdStatus>('memory.qmd.status', {}).catch(() => null),
      ])
      status.value = s
      config.value = {
        style: 'hybrid',
        agent_write_mode: 'hybrid',
        user_profile_write_mode: 'explicit-and-auto',
        backend: 'builtin',
        provider: 'auto',
        citations: 'auto',
        llm_reranking: false,
        search_merge_strategy: 'rrf',
        session_export: 'on-new-or-reset',
        prompt_memory_mode: 'live-reload',
        enable_prefetch: true,
        prefetch_limit: 3,
        auto_extract_interval: 5,
        enable_session_summary: true,
        enable_self_improvement: true,
        disable_rag: false,
        ...c,
      }
      qmd.value = q
      error.value = null
    } catch (e) {
      error.value = errMsg(e, 'Could not load memory settings')
    } finally {
      loading.value = false
    }
  }

  async function save(next: MemoryConfig) {
    saving.value = true
    try {
      config.value = await rpc<MemoryConfig>('memory.config.update', {
        style: next.style,
        agent_write_mode: next.agent_write_mode,
        user_profile_write_mode: next.user_profile_write_mode,
        backend: next.backend,
        provider: next.provider,
        citations: next.citations,
        llm_reranking: next.llm_reranking,
        search_merge_strategy: next.search_merge_strategy,
        session_export: next.session_export,
        prompt_memory_mode: next.prompt_memory_mode,
        enable_prefetch: next.enable_prefetch,
        prefetch_limit: next.prefetch_limit,
        auto_extract_interval: next.auto_extract_interval,
        enable_session_summary: next.enable_session_summary,
        enable_self_improvement: next.enable_self_improvement,
        disable_rag: next.disable_rag,
      })
      return config.value
    } finally {
      saving.value = false
    }
  }

  async function loadFiles(path = filePath.value) {
    filesLoading.value = true
    try {
      const res = await fetch(`/api/files/entries`, {
        credentials: 'same-origin',
        headers: { 'X-Moltis-File-Path': pathHeader(path) },
      })
      if (!res.ok) await fail(res, 'Could not load files')
      const data = (await res.json()) as { entries?: FileEntry[] }
      files.value = data.entries ?? []
      filePath.value = path
      filesError.value = null
    } catch (e) {
      filesError.value = errMsg(e, 'Could not load files')
    } finally {
      filesLoading.value = false
    }
  }

  /** Reads a file into a text preview (for markdown/text) and/or an object URL for viewing. */
  async function readFile(path: string): Promise<FilePreview> {
    const res = await fetch('/api/files/content', {
      credentials: 'same-origin',
      headers: { 'X-Moltis-File-Path': pathHeader(path) },
    })
    if (!res.ok) await fail(res, 'Could not open this file')
    const blob = await res.blob()
    const mime = res.headers.get('content-type') || 'application/octet-stream'
    const isText = mime.startsWith('text/') || /json|xml|yaml|markdown/.test(mime)
      || /\.(md|txt|json|csv|yml|yaml|toml|log|ts|js|vue|css|html)$/i.test(path)
    const text = isText && blob.size <= 1_000_000 ? await blob.text() : null
    return { text, url: URL.createObjectURL(blob), mime, size: blob.size }
  }

  async function writeFile(path: string, content: string) {
    const res = await fetch('/api/files/content', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Moltis-File-Path': pathHeader(path),
        'X-Moltis-Overwrite': 'true',
      },
      body: content,
    })
    if (!res.ok) await fail(res, 'Could not save this file')
  }

  async function uploadFile(file: File, path: string) {
    const res = await fetch('/api/files/content', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-Moltis-File-Path': pathHeader(path),
        'X-Moltis-Overwrite': 'true',
      },
      body: file,
    })
    if (!res.ok) await fail(res, `Could not upload ${file.name}`)
  }

  async function deleteEntry(path: string, recursive = false) {
    const res = await fetch('/api/files/entries', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, recursive }),
    })
    if (!res.ok) await fail(res, 'Could not delete this entry')
  }

  async function makeFolder(path: string) {
    const res = await fetch('/api/files/directories', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    })
    if (!res.ok) await fail(res, 'Could not create this folder')
  }

  // ── remembered timeline (agents.files.get/set on memory/timeline.md) ──
  async function loadTimeline(): Promise<MemoryEntry[]> {
    const seq = ++timelineSeq
    timelineLoading.value = true
    try {
      const res = await rpc<{ content?: string }>('agents.files.get', { agent_id: MEMORY_TIMELINE_AGENT, path: MEMORY_TIMELINE_FILE })
      if (seq !== timelineSeq) return timeline.value
      timeline.value = parseMemoryTimeline(res?.content ?? '')
      timelineError.value = null
      timelineLoaded.value = true
    } catch (e) {
      if (seq !== timelineSeq) return timeline.value
      const msg = errMsg(e, 'Could not load memories')
      // No file yet is the honest empty state; any other failure is shown as an error.
      if (/not found|no such file|ENOENT/i.test(msg)) {
        timeline.value = []
        timelineError.value = null
        timelineLoaded.value = true
      } else {
        timelineError.value = msg
      }
    } finally {
      if (seq === timelineSeq) timelineLoading.value = false
    }
    return timeline.value
  }

  async function persistTimeline(next: MemoryEntry[]) {
    await rpc('agents.files.set', { agent_id: MEMORY_TIMELINE_AGENT, path: MEMORY_TIMELINE_FILE, content: serializeMemoryTimeline(next) })
    timeline.value = next
    timelineError.value = null
    timelineLoaded.value = true
  }

  async function ensureTimeline(): Promise<MemoryEntry[]> {
    if (!timelineLoaded.value) await loadTimeline()
    return timeline.value
  }

  async function addTimelineEntry(input: { text: string; chat?: MemorySourceChat | null; at?: number }): Promise<MemoryEntry> {
    const current = await ensureTimeline()
    const { entries, entry } = addMemoryEntry(current, input)
    await persistTimeline(entries)
    return entry
  }

  async function updateTimelineEntry(id: string, text: string): Promise<MemoryEntry> {
    const current = await ensureTimeline()
    const res = updateMemoryEntry(current, id, text)
    if (!res) throw new Error('That memory is no longer there')
    await persistTimeline(res.entries)
    return res.entry
  }

  async function removeTimelineEntry(id: string): Promise<MemoryEntry | null> {
    const current = await ensureTimeline()
    const { entries, removed } = removeMemoryEntry(current, id)
    if (!removed) return null
    await persistTimeline(entries)
    return removed
  }

  async function restoreTimelineEntry(entry: MemoryEntry): Promise<void> {
    const current = await ensureTimeline()
    await persistTimeline(restoreMemoryEntry(current, entry))
  }

  onReady(refresh)

  return {
    status, config, qmd, loading, error, saving,
    filePath, files, filesLoading, filesError,
    refresh, save, loadFiles, readFile, writeFile, uploadFile, deleteEntry, makeFolder,
    timeline, timelineLoading, timelineError, timelineLoaded,
    loadTimeline, addTimelineEntry, updateTimelineEntry, removeTimelineEntry, restoreTimelineEntry,
  }
})
