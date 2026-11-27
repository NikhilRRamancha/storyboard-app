import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from 'dotenv'

const projectRoot = resolve(fileURLToPath(new URL('../', import.meta.url)))
config({ path: resolve(projectRoot, '.env.local') })

const vercelCli = resolve(projectRoot, 'node_modules/vercel/dist/vc.js')
const child = spawn(process.execPath, [vercelCli, 'dev', '--local', '--yes'], {
  cwd: projectRoot,
  env: process.env,
  stdio: 'inherit',
})

child.on('error', (error) => {
  console.error('Unable to start the local Vercel runtime:', error)
  process.exitCode = 1
})

child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
