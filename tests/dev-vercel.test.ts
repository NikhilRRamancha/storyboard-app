import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { startDevServices } from '../scripts/dev-vercel.mjs'

class FakeChild extends EventEmitter {
  pid = 1
  exitCode: number | null = null
  signalCode: string | null = null
  killed = false

  kill() {
    this.killed = true
    this.signalCode = 'SIGTERM'
    this.emit('exit', null, 'SIGTERM')
    return true
  }
}

test('local development starts both services and stops only its worker when Vercel exits', () => {
  const children: FakeChild[] = []
  const args: string[][] = []
  const originalExitCode = process.exitCode
  try {
    startDevServices((_command: string, commandArgs: string[]) => {
      args.push(commandArgs)
      const child = new FakeChild()
      children.push(child)
      return child
    })
    assert.match(args[0][0], /vercel[\\/]dist[\\/]vc\.js$/)
    assert.ok(args[1].some((arg) => arg.endsWith('import-worker.ts')))
    assert.ok(args[1].includes('--if-not-running'))
    children[0].exitCode = 0
    children[0].emit('exit', 0)
    assert.equal(children[1].killed, true)
  } finally {
    process.exitCode = originalExitCode
  }
})

test('a worker failure is reported without stopping Vercel', (t) => {
  const errors = t.mock.method(console, 'error', () => {})
  const children: FakeChild[] = []
  const originalExitCode = process.exitCode
  try {
    startDevServices(() => {
      const child = new FakeChild()
      children.push(child)
      return child
    })
    children[1].exitCode = 1
    children[1].emit('exit', 1)
    assert.equal(children[0].killed, false)
    assert.match(String(errors.mock.calls[0].arguments[0]), /imports will remain queued/)
    children[0].exitCode = 0
    children[0].emit('exit', 0)
  } finally {
    process.exitCode = originalExitCode
  }
})

test('a worker that exits successfully because another is running leaves Vercel running', () => {
  const children: FakeChild[] = []
  const originalExitCode = process.exitCode
  try {
    startDevServices(() => {
      const child = new FakeChild()
      children.push(child)
      return child
    })
    children[1].exitCode = 0
    children[1].emit('exit', 0)
    assert.equal(children[0].killed, false)
    children[0].exitCode = 0
    children[0].emit('exit', 0)
    assert.equal(children[1].killed, false)
  } finally {
    process.exitCode = originalExitCode
  }
})

test('optional worker startup still fails for missing database configuration', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/import-worker.ts', '--if-not-running'], {
    env: { ...process.env, IMPORT_WORKER_DATABASE_URL: '', DATABASE_URL_UNPOOLED: '', DATABASE_URL: '' },
    encoding: 'utf8',
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Set IMPORT_WORKER_DATABASE_URL or DATABASE_URL/)
})
