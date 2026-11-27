import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = resolve(fileURLToPath(new URL('../', import.meta.url)))
const npmCli = process.env.npm_execpath

function runNpm(args, env = process.env) {
  if (!npmCli) {
    console.error('Unable to find the npm CLI entry point.')
    return 1
  }

  const result = spawnSync(process.execPath, [npmCli, ...args], {
    cwd: projectRoot,
    env,
    stdio: 'inherit',
  })

  if (result.error) {
    console.error(`Unable to run npm ${args.join(' ')}: ${result.error.message}`)
    return 1
  }

  return result.status ?? 1
}

if (process.env.VERCEL_ENV === 'production') {
  const connectionString = process.env.DATABASE_URL_UNPOOLED
  if (!connectionString) {
    console.error('DATABASE_URL_UNPOOLED must be set for production migrations.')
    process.exit(1)
  }

  let migrationUrl
  try {
    migrationUrl = new URL(connectionString)
  } catch {
    console.error('DATABASE_URL_UNPOOLED must be a valid PostgreSQL connection URL.')
    process.exit(1)
  }

  if (!['postgres:', 'postgresql:'].includes(migrationUrl.protocol) || !migrationUrl.hostname) {
    console.error('DATABASE_URL_UNPOOLED must be a valid PostgreSQL connection URL.')
    process.exit(1)
  }

  if (migrationUrl.hostname.toLowerCase().includes('-pooler')) {
    console.error("DATABASE_URL_UNPOOLED must use Neon's direct, non-pooled connection.")
    process.exit(1)
  }

  const migrationExitCode = runNpm(['run', 'db:migrate'], {
    ...process.env,
    DATABASE_URL: connectionString,
  })
  if (migrationExitCode !== 0) process.exit(migrationExitCode)
}

process.exit(runNpm(['run', 'build']))
