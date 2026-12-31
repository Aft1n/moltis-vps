// File checkpoints: AutoCheckpointHook snapshots Write/Edit/MultiEdit files under
// /data/checkpoints. The UI lists and restores them through one-line `/sh node -e ...`
// commands (no LLM turn), then parses the printed markers. Pure so node --test covers it.

export type CheckpointKind = 'file' | 'directory'

export interface CheckpointRecord {
  id: string
  created_at: number
  reason: string
  source_path: string
  source_kind: CheckpointKind
  existed: boolean
  backup_path: string | null
}

export interface CheckpointTurn {
  run_id: string
  session_key: string
  created_at: number
  checkpoints: CheckpointRecord[]
}

export interface RestoreResult {
  ok: boolean
  sourcePath?: string
  error?: string
}

export interface RestoreOutcome {
  id: string
  sourcePath: string
  ok: boolean
  error?: string
}

export const CHECKPOINT_MARKER = '__MOLTIS_CKPT_JSON__'
export const CHECKPOINT_ID_RE = /^[0-9a-f]{32}$/
export const CHECKPOINT_ROOT = '/data/checkpoints'
/** `explicit_shell_command` rejects command text over 4096 bytes. */
export const MAX_CHECKPOINT_COMMAND = 4096

const CHECKPOINT_SESSION_KEY = 'session:checkpoints-ui'

/** Dedicated session so checkpoint shell commands never collide with an active chat turn. */
export const CHECKPOINT_RPC_SESSION = CHECKPOINT_SESSION_KEY

function listScript(limit: number, root: string): string {
  return `const fs=require("fs"),R=${JSON.stringify(root)},M={};try{for(const id of fs.readdirSync(R)){if(!/^[0-9a-f]{32}$/.test(id))continue;try{const m=JSON.parse(fs.readFileSync(R+"/"+id+"/manifest.json","utf8"));if(m&&m.id===id&&typeof m.source_path==="string")M[id]=m}catch(e){}}}catch(e){}const O=[],S={};try{for(const l of fs.readFileSync(R+"/turns.jsonl","utf8").split("\\n")){if(!l.trim())continue;let t;try{t=JSON.parse(l)}catch(e){continue}if(!t||!Array.isArray(t.checkpoint_ids))continue;const c=t.checkpoint_ids.map(x=>M[x]).filter(Boolean);if(!c.length)continue;c.forEach(x=>{S[x.id]=1});O.push({run_id:String(t.run_id||""),session_key:String(t.session_key||""),created_at:Number(t.created_at)||0,checkpoints:c})}}catch(e){}for(const id in M){if(!S[id]){const m=M[id];O.push({run_id:"",session_key:"",created_at:Number(m.created_at)||0,checkpoints:[m]})}}O.sort((a,b)=>(b.created_at||0)-(a.created_at||0));console.log(${JSON.stringify(CHECKPOINT_MARKER)}+JSON.stringify(O.slice(0,${limit}))+${JSON.stringify(CHECKPOINT_MARKER)})`
}

function restoreScript(id: string, root: string): string {
  return `const fs=require("fs"),path=require("path"),D=path.join(${JSON.stringify(root)},${JSON.stringify(id)});function sym(p){let c=path.dirname(p);for(;;){let st=null;try{st=fs.lstatSync(c)}catch(e){if(e.code!=="ENOENT")throw e}if(st){if(st.isSymbolicLink())throw new Error("refusing symlink "+c);return}const u=path.dirname(c);if(u===c)return;c=u}}try{const m=JSON.parse(fs.readFileSync(path.join(D,"manifest.json"),"utf8"));if(!m||m.id!==${JSON.stringify(id)}||typeof m.source_path!=="string"||!m.source_path)throw new Error("invalid manifest");const b=m.backup_path;if(b!=null&&b!=="snapshot/file"&&b!=="snapshot/dir")throw new Error("invalid backup path");const s=m.source_path;sym(s);fs.rmSync(s,{recursive:true,force:true});if(m.existed&&b){const bk=path.join(D,b);fs.mkdirSync(path.dirname(s),{recursive:true});if(m.source_kind==="directory"||b==="snapshot/dir")fs.cpSync(bk,s,{recursive:true});else fs.copyFileSync(bk,s)}console.log("OK:"+s)}catch(e){console.log("ERR:"+(e&&e.message?e.message:String(e)));process.exit(1)}`
}

function shellCommand(script: string): string {
  if (script.includes("'") || script.includes('\n')) throw new Error('Checkpoint script contains unsafe characters')
  const command = `/sh node -e '${script}'`
  if (command.length > MAX_CHECKPOINT_COMMAND) throw new Error('Checkpoint command is too long')
  return command
}

export function buildListCheckpointsCommand(limit = 50, root = CHECKPOINT_ROOT): string {
  const n = Math.max(1, Math.min(200, Math.floor(Number.isFinite(limit) ? limit : 50)))
  return shellCommand(listScript(n, root))
}

export function buildRestoreCheckpointCommand(id: string, root = CHECKPOINT_ROOT): string {
  if (!CHECKPOINT_ID_RE.test(id)) throw new Error('Invalid checkpoint id')
  return shellCommand(restoreScript(id, root))
}

function numberOr(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : fallback
}

function normalizeCheckpoint(value: unknown): CheckpointRecord | null {
  if (!value || typeof value !== 'object') return null
  const r = value as Record<string, unknown>
  const id = typeof r.id === 'string' ? r.id : ''
  const sourcePath = typeof r.source_path === 'string' ? r.source_path : ''
  if (!CHECKPOINT_ID_RE.test(id) || !sourcePath) return null
  if (typeof r.existed !== 'boolean') return null
  const backup = r.backup_path
  if (backup != null && backup !== 'snapshot/file' && backup !== 'snapshot/dir') return null
  return {
    id,
    created_at: numberOr(r.created_at, 0),
    reason: typeof r.reason === 'string' ? r.reason : '',
    source_path: sourcePath,
    source_kind: r.source_kind === 'directory' ? 'directory' : 'file',
    existed: r.existed,
    backup_path: backup ?? null,
  }
}

function normalizeTurns(value: unknown): CheckpointTurn[] {
  if (!Array.isArray(value)) return []
  const turns: CheckpointTurn[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    if (Array.isArray(r.checkpoints)) {
      const checkpoints = r.checkpoints.map(normalizeCheckpoint).filter((c): c is CheckpointRecord => c !== null)
      if (!checkpoints.length) continue
      turns.push({
        run_id: typeof r.run_id === 'string' ? r.run_id : '',
        session_key: typeof r.session_key === 'string' ? r.session_key : '',
        created_at: numberOr(r.created_at, 0),
        checkpoints,
      })
      continue
    }
    const single = normalizeCheckpoint(r)
    if (single) turns.push({ run_id: '', session_key: '', created_at: single.created_at, checkpoints: [single] })
  }
  return turns.sort((a, b) => b.created_at - a.created_at)
}

function extractPlainJson(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed) return null
  try { return JSON.parse(trimmed) } catch { /* not bare JSON */ }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fenced?.[1]) {
    try { return JSON.parse(fenced[1].trim()) } catch { /* not fenced JSON */ }
  }
  const first = trimmed.indexOf('[')
  const last = trimmed.lastIndexOf(']')
  if (first !== -1 && last > first) {
    try { return JSON.parse(trimmed.slice(first, last + 1)) } catch { /* not JSON array */ }
  }
  return null
}

/** Pull checkpoint turns out of a `/sh` response: marked JSON first, plain/fenced JSON fallback. */
export function parseCheckpointOutput(text: string): CheckpointTurn[] {
  if (!text) return []
  const marker = CHECKPOINT_MARKER
  const at: number[] = []
  for (let i = text.indexOf(marker); i !== -1; i = text.indexOf(marker, i + marker.length)) at.push(i)
  for (let i = 0; i < at.length - 1; i++) {
    try {
      const turns = normalizeTurns(JSON.parse(text.slice(at[i]! + marker.length, at[i + 1]!).trim()))
      if (turns.length) return turns
    } catch { /* try the next marker pair */ }
  }
  return normalizeTurns(extractPlainJson(text))
}

export function parseRestoreOutput(text: string): RestoreResult {
  for (const line of (text || '').split(/\r?\n/)) {
    const t = line.trim()
    if (t.startsWith('OK:')) return { ok: true, sourcePath: t.slice(3).trim() }
    if (t.startsWith('ERR:')) return { ok: false, error: t.slice(4).trim() || 'Restore failed' }
  }
  const fallback = (text || '').trim()
  return { ok: false, error: fallback ? fallback.slice(0, 300) : 'Restore failed' }
}

export function friendlyRestoreError(message: string): string {
  if (/cannot be queued|already has an active turn|active turn|session (?:is )?busy|\bbusy\b/i.test(message)) {
    return 'Stop the running reply in this chat first, then restore.'
  }
  return message
}

export function canRestoreTurn(turn: CheckpointTurn): boolean {
  return turn.checkpoints.some((c) => CHECKPOINT_ID_RE.test(c.id) && !!c.source_path)
}

/** Newest snapshot first so the oldest (pre-turn) snapshot is the final state. */
export function restoreOrder(turn: CheckpointTurn): CheckpointRecord[] {
  return [...turn.checkpoints].reverse().sort((a, b) => b.created_at - a.created_at)
}

export function filterCheckpointTurns(turns: CheckpointTurn[], sessionKey: string | null | undefined): CheckpointTurn[] {
  if (!sessionKey) return turns
  return turns.filter((t) => t.session_key === sessionKey)
}

export function formatCheckpointAge(createdAtSeconds: number, nowMs: number = Date.now()): string {
  if (!Number.isFinite(createdAtSeconds) || createdAtSeconds <= 0) return 'Unknown time'
  const diff = Math.max(0, Math.floor(nowMs / 1000) - Math.floor(createdAtSeconds))
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return `${Math.floor(diff / 86400)}d ago`
}

export function summarizeRestore(results: RestoreOutcome[]): { ok: boolean; restored: number; failed: number; text: string } {
  const restored = results.filter((r) => r.ok).length
  const failed = results.filter((r) => !r.ok)
  const files = `${results.length} file${results.length === 1 ? '' : 's'}`
  const detail = failed.map((f) => `${f.sourcePath}: ${f.error || 'failed'}`).join('; ')
  if (results.length > 0 && failed.length === 0) return { ok: true, restored, failed: 0, text: `Restored ${files}.` }
  if (restored > 0) return { ok: false, restored, failed: failed.length, text: `Restored ${restored} of ${files}; ${failed.length} failed: ${detail}` }
  return { ok: false, restored: 0, failed: failed.length, text: detail || 'Restore failed' }
}
