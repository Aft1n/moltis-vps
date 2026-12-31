import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CHECKPOINT_MARKER, MAX_CHECKPOINT_COMMAND,
  buildListCheckpointsCommand, buildRestoreCheckpointCommand,
  canRestoreTurn, filterCheckpointTurns, formatCheckpointAge, friendlyRestoreError,
  parseCheckpointOutput, parseRestoreOutput, restoreOrder, summarizeRestore,
  type CheckpointRecord, type CheckpointTurn,
} from './checkpoints.ts'

const hexId = (n: number) => n.toString(16).padStart(32, '0')
const PREFIX = "/sh node -e '"

function runScript(command: string) {
  assert.ok(command.startsWith(PREFIX), 'command starts with /sh node -e')
  assert.ok(command.endsWith("'"), 'command ends with single quote')
  const script = command.slice(PREFIX.length, -1)
  assert.ok(!script.includes("'"), 'script has no single quotes')
  assert.ok(!script.includes('\n'), 'script is one line')
  const res = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' })
  return { status: res.status ?? -1, stdout: res.stdout || '', stderr: res.stderr || '' }
}

function writeCheckpoint(root: string, id: string, manifest: object) {
  const dir = join(root, id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ id, ...manifest }))
  return dir
}

const record = (id: string, extra: Record<string, unknown> = {}): CheckpointRecord => ({
  id, created_at: 100, reason: 'Write', source_path: `/data/workspace/${id.slice(0, 4)}.txt`,
  source_kind: 'file' as const, existed: true, backup_path: 'snapshot/file', ...extra,
}) as CheckpointRecord

test('commands are single-line /sh node scripts without single quotes and under the cap', () => {
  const list = buildListCheckpointsCommand(50)
  assert.ok(list.startsWith(PREFIX) && list.endsWith("'"))
  assert.ok(list.length < MAX_CHECKPOINT_COMMAND)
  const script = list.slice(PREFIX.length, -1)
  assert.ok(!script.includes("'") && !script.includes('\n'))
  assert.ok(script.includes(CHECKPOINT_MARKER))
  assert.ok(buildListCheckpointsCommand(200).length < MAX_CHECKPOINT_COMMAND)

  const restore = buildRestoreCheckpointCommand('a'.repeat(32))
  assert.ok(restore.length < MAX_CHECKPOINT_COMMAND)
  const rscript = restore.slice(PREFIX.length, -1)
  assert.ok(!rscript.includes("'") && !rscript.includes('\n'))

  assert.throws(() => buildRestoreCheckpointCommand("'; rm -rf / #"), /Invalid checkpoint id/)
  assert.throws(() => buildRestoreCheckpointCommand('A'.repeat(32)), /Invalid checkpoint id/)
  assert.throws(() => buildRestoreCheckpointCommand('a'.repeat(31)), /Invalid checkpoint id/)
  assert.throws(() => buildListCheckpointsCommand(50, "/tmp/it's"), /unsafe/)
})

test('parseCheckpointOutput reads marked, echoed, plain, and manifest JSON and drops invalid records', () => {
  const idA = hexId(1), idB = hexId(2)
  const payload = [{
    run_id: 'r1', session_key: 'main', created_at: 100,
    checkpoints: [record(idA), record(idB, { existed: false, backup_path: null })],
  }]
  const marked = `noise\n${CHECKPOINT_MARKER}${JSON.stringify(payload)}${CHECKPOINT_MARKER}\nmore`
  const parsed = parseCheckpointOutput(marked)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0]!.run_id, 'r1')
  assert.equal(parsed[0]!.checkpoints.length, 2)
  assert.equal(parsed[0]!.checkpoints[1]!.existed, false)
  assert.equal(parsed[0]!.checkpoints[1]!.backup_path, null)

  // A response that echoes the command (marker literals inside the script) before the real output.
  const echoed = `$ node -e 'console.log("${CHECKPOINT_MARKER}"+JSON.stringify(O)+"${CHECKPOINT_MARKER}")'\n${CHECKPOINT_MARKER}${JSON.stringify(payload)}${CHECKPOINT_MARKER}\n`
  assert.deepEqual(parseCheckpointOutput(echoed), parsed)

  assert.deepEqual(parseCheckpointOutput(JSON.stringify(payload)), parsed)
  assert.deepEqual(parseCheckpointOutput('```json\n' + JSON.stringify(payload) + '\n```'), parsed)

  const singles = parseCheckpointOutput(JSON.stringify([record(idA)]))
  assert.equal(singles.length, 1)
  assert.equal(singles[0]!.session_key, '')
  assert.equal(singles[0]!.checkpoints[0]!.id, idA)

  assert.deepEqual(parseCheckpointOutput('not json at all'), [])
  const invalid = JSON.stringify([
    { run_id: 'bad', checkpoints: [record('not-hex'), record(idA, { existed: 'yes' }), record(idB, { backup_path: '../etc/passwd' })] },
    { run_id: 'empty', checkpoints: [] },
  ])
  assert.deepEqual(parseCheckpointOutput(invalid), [])

  const older = { run_id: 'old', session_key: 'a', created_at: 10, checkpoints: [record(idA, { created_at: 10 })] }
  const newer = { run_id: 'new', session_key: 'b', created_at: 20, checkpoints: [record(idB, { created_at: 20 })] }
  assert.deepEqual(parseCheckpointOutput(JSON.stringify([older, newer])).map((t) => t.run_id), ['new', 'old'])
})

test('helpers: turn restore order, filter, age, errors and summaries', () => {
  const a = record(hexId(1), { created_at: 10, source_path: '/w/a.txt' })
  const b = record(hexId(2), { created_at: 10, source_path: '/w/b.txt' })
  const c = record(hexId(3), { created_at: 20, source_path: '/w/c.txt' })
  const turn: CheckpointTurn = { run_id: 'r', session_key: 'main', created_at: 30, checkpoints: [a, c, b] }
  assert.equal(canRestoreTurn(turn), true)
  assert.equal(canRestoreTurn({ ...turn, checkpoints: [] }), false)
  // Newest first so the oldest pre-turn snapshot is written last.
  assert.deepEqual(restoreOrder(turn).map((x) => x.id), [c.id, b.id, a.id])
  assert.deepEqual(restoreOrder({ ...turn, checkpoints: [a, b] }).map((x) => x.id), [b.id, a.id])
  assert.deepEqual(filterCheckpointTurns([turn], 'main'), [turn])
  assert.deepEqual(filterCheckpointTurns([turn], 'other'), [])
  assert.deepEqual(filterCheckpointTurns([turn], null), [turn])

  const now = 1_800_000_000_000
  assert.equal(formatCheckpointAge(now / 1000 - 5, now), 'just now')
  assert.equal(formatCheckpointAge(now / 1000 - 180, now), '3m ago')
  assert.equal(formatCheckpointAge(now / 1000 - 7200, now), '2h ago')
  assert.equal(formatCheckpointAge(now / 1000 - 172800, now), '2d ago')
  assert.equal(formatCheckpointAge(0, now), 'Unknown time')

  assert.ok(parseRestoreOutput('noise\nOK:/data/workspace/a.txt\ndone').ok)
  assert.equal(parseRestoreOutput('OK:/data/workspace/a.txt').sourcePath, '/data/workspace/a.txt')
  const echoed = `$ node -e 'console.log("OK:"+s)'\nERR:refusing symlink /x`
  assert.deepEqual(parseRestoreOutput(echoed), { ok: false, error: 'refusing symlink /x' })
  assert.equal(parseRestoreOutput('boom').error, 'boom')

  assert.equal(friendlyRestoreError('shell commands cannot be queued'), 'Stop the running reply in this chat first, then restore.')
  assert.equal(friendlyRestoreError('session already has an active turn'), 'Stop the running reply in this chat first, then restore.')
  assert.equal(friendlyRestoreError('permission denied'), 'permission denied')

  const allOk = summarizeRestore([{ id: 'a', sourcePath: '/a', ok: true }, { id: 'b', sourcePath: '/b', ok: true }])
  assert.deepEqual(allOk, { ok: true, restored: 2, failed: 0, text: 'Restored 2 files.' })
  const partial = summarizeRestore([{ id: 'a', sourcePath: '/a', ok: true }, { id: 'b', sourcePath: '/b', ok: false, error: 'nope' }])
  assert.equal(partial.ok, false)
  assert.equal(partial.restored, 1)
  assert.match(partial.text, /Restored 1 of 2 files; 1 failed: \/b: nope/)
  assert.match(summarizeRestore([{ id: 'a', sourcePath: '/a', ok: false, error: 'nope' }]).text, /\/a: nope/)
})

function withRoot(fn: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'moltis-ckpt-'))
  try { fn(root) } finally { rmSync(root, { recursive: true, force: true }) }
}

test('list script reads turns.jsonl + manifests and falls back to standalone manifests', () => {
  withRoot((root) => {
    const idA = hexId(0xa), idB = hexId(0xb), idC = hexId(0xc), idD = hexId(0xd)
    writeCheckpoint(root, idA, record(idA, { created_at: 100, source_path: '/w/a.txt' }))
    writeCheckpoint(root, idB, record(idB, { created_at: 101, source_path: '/w/b.txt', existed: false, backup_path: null }))
    writeCheckpoint(root, idC, record(idC, { created_at: 200, source_path: '/w/c.txt' }))
    writeCheckpoint(root, idD, record(idD, { created_at: 50, source_path: '/w/d.txt' }))
    const turns = [
      { run_id: 'run-a', session_key: 'chat-a', created_at: 110, checkpoint_ids: [idA, idB], source_paths: ['/w/a.txt', '/w/b.txt'] },
      { run_id: 'run-b', session_key: 'chat-b', created_at: 210, checkpoint_ids: [idC], source_paths: ['/w/c.txt'] },
    ]
    writeFileSync(join(root, 'turns.jsonl'), turns.map((t) => JSON.stringify(t)).join('\n') + '\nnot-json\n')

    const { status, stdout } = runScript(buildListCheckpointsCommand(50, root))
    assert.equal(status, 0)
    const parsed = parseCheckpointOutput(stdout)
    assert.deepEqual(parsed.map((t) => t.run_id), ['run-b', 'run-a', ''])
    assert.equal(parsed[1]!.session_key, 'chat-a')
    assert.deepEqual(parsed[1]!.checkpoints.map((c) => c.id), [idA, idB])
    assert.equal(parsed[2]!.checkpoints[0]!.id, idD)
    assert.deepEqual(filterCheckpointTurns(parsed, 'chat-a').map((t) => t.run_id), ['run-a'])
    assert.equal(filterCheckpointTurns(parsed, 'chat-a')[0]!.checkpoints.length, 2)
  })
})

test('restore script restores files/dirs, removes newly created files, and refuses symlink parents', () => {
  withRoot((root) => {
    const workspace = join(root, 'workspace')
    mkdirSync(workspace, { recursive: true })

    // Existing file restored from snapshot.
    const idA = hexId(1)
    const targetA = join(workspace, 'note.txt')
    writeFileSync(targetA, 'new content')
    const dirA = writeCheckpoint(root, idA, record(idA, { source_path: targetA }))
    mkdirSync(join(dirA, 'snapshot'), { recursive: true })
    writeFileSync(join(dirA, 'snapshot/file'), 'old content')
    const resA = runScript(buildRestoreCheckpointCommand(idA, root))
    assert.equal(resA.status, 0)
    assert.equal(readFileSync(targetA, 'utf8'), 'old content')
    assert.deepEqual(parseRestoreOutput(resA.stdout), { ok: true, sourcePath: targetA })

    // Newly created file (existed: false) is removed.
    const idB = hexId(2)
    const targetB = join(workspace, 'created.txt')
    writeFileSync(targetB, 'made during turn')
    writeCheckpoint(root, idB, record(idB, { source_path: targetB, existed: false, backup_path: null }))
    const resB = runScript(buildRestoreCheckpointCommand(idB, root))
    assert.equal(resB.status, 0)
    assert.equal(existsSync(targetB), false)

    // Directory restored recursively.
    const idC = hexId(3)
    const targetC = join(workspace, 'docs')
    mkdirSync(targetC, { recursive: true })
    writeFileSync(join(targetC, 'changed.txt'), 'new')
    const dirC = writeCheckpoint(root, idC, record(idC, { source_path: targetC, source_kind: 'directory', backup_path: 'snapshot/dir' }))
    mkdirSync(join(dirC, 'snapshot/dir'), { recursive: true })
    writeFileSync(join(dirC, 'snapshot/dir/backup.txt'), 'from backup')
    const resC = runScript(buildRestoreCheckpointCommand(idC, root))
    assert.equal(resC.status, 0)
    assert.equal(existsSync(join(targetC, 'changed.txt')), false)
    assert.equal(readFileSync(join(targetC, 'backup.txt'), 'utf8'), 'from backup')

    // Symlinked target parent is refused and the real file stays untouched.
    const real = join(root, 'real')
    mkdirSync(real, { recursive: true })
    writeFileSync(join(real, 'keep.txt'), 'keep')
    const link = join(root, 'link')
    symlinkSync(real, link)
    const idD = hexId(4)
    const targetD = join(link, 'keep.txt')
    const dirD = writeCheckpoint(root, idD, record(idD, { source_path: targetD }))
    mkdirSync(join(dirD, 'snapshot'), { recursive: true })
    writeFileSync(join(dirD, 'snapshot/file'), 'overwritten')
    const resD = runScript(buildRestoreCheckpointCommand(idD, root))
    assert.equal(resD.status, 1)
    assert.match(resD.stdout, /^ERR:refusing symlink /m)
    assert.equal(readFileSync(join(real, 'keep.txt'), 'utf8'), 'keep')
  })
})
