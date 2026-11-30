import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from 'dotenv'

const projectRoot = resolve(fileURLToPath(new URL('../', import.meta.url)))

export function startDevServices(spawnProcess = spawn) {
  const options = { cwd: projectRoot, env: process.env, stdio: 'inherit' }
  const vercel = spawnProcess(process.execPath, [resolve(projectRoot, 'node_modules', 'vercel', 'dist', 'vc.js'), 'dev', '--local', '--yes'], options)
  const worker = spawnProcess(process.execPath, ['--import', 'tsx', resolve(projectRoot, 'scripts', 'import-worker.ts'), '--if-not-running'], options)
  let stopping = false

  const stop = (code) => {
    if (stopping) return
    stopping = true
    process.off('SIGINT', onInterrupt)
    process.off('SIGTERM', onTerminate)
    for (const child of [worker, vercel]) {
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill()
    }
    process.exitCode = code
  }
  const onInterrupt = () => stop(130)
  const onTerminate = () => stop(143)
  process.on('SIGINT', onInterrupt)
  process.on('SIGTERM', onTerminate)

  vercel.on('error', (error) => {
    console.error('Unable to start the local Vercel runtime:', error)
    stop(1)
  })
  vercel.on('exit', (code) => stop(code ?? 1))
  worker.on('error', (error) => {
    console.error('Unable to start the import worker; imports will remain queued:', error)
  })
  worker.on('exit', (code) => {
    if (!stopping && code !== 0) console.error('The import worker stopped; imports will remain queued. Restart the development command to try again.')
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  config({ path: resolve(projectRoot, '.env.local') })
  startDevServices()
}
