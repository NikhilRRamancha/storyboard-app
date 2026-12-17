import { config } from 'dotenv'
import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { and, asc, eq, sql } from 'drizzle-orm'
import { AiError, getAiConfigs, notConfiguredMessage } from '../api/_lib/ai-config.js'
import { parseChunk } from '../api/_lib/ai-script-parse.js'
import { insertImportedScenes } from '../api/_lib/import-scenes.js'
import { episodes, schema, scriptImportJobs, scripts, workspaceMembers } from '../api/_lib/schema.js'
import { scriptImportSchema } from '../api/_lib/validation.js'
import { parseScreenplay } from '../src/lib/screenplay.js'
import { splitScreenplayScenes } from '../shared/screenplay-split.js'

config({ path: '.env.local' })
config({ path: '.env.import-worker.local', quiet: true })

const databaseUrl = process.env.IMPORT_WORKER_DATABASE_URL ?? process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL
if (!databaseUrl) throw new Error('Set IMPORT_WORKER_DATABASE_URL or DATABASE_URL to a direct PostgreSQL connection.')
if (new URL(databaseUrl).hostname.includes('-pooler')) throw new Error('The import worker needs a direct, non-pooled PostgreSQL connection.')
process.env.DATABASE_URL = databaseUrl

const trustedLocalUrl = process.env.IMPORT_WORKER_TRUSTED_LOCAL_AI_URL?.replace(/\/$/, '')
if (trustedLocalUrl) {
  const url = new URL(trustedLocalUrl)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('IMPORT_WORKER_TRUSTED_LOCAL_AI_URL must be an exact loopback HTTP(S) URL without credentials.')
  }
}

const connection = postgres(databaseUrl, { max: 1, prepare: false, idle_timeout: 0, max_lifetime: 0 })
const db = drizzle(connection, { schema })
let stopping = false
process.on('SIGINT', () => { stopping = true })
process.on('SIGTERM', () => { stopping = true })

async function main() {
  const [lock] = await db.execute<{ acquired: boolean; pid: number }>(sql`
    select pg_try_advisory_lock(42173, 12342) as acquired, pg_backend_pid() as pid
  `)
  if (!lock.acquired) {
    if (process.argv.includes('--if-not-running')) {
      console.log('An import worker is already running for this database.')
      return
    }
    throw new Error('Another import worker is already running for this database.')
  }

  const verifyLock = async (tx: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0] = db) => {
    const [current] = await tx.execute<{ pid: number; locked: boolean }>(sql`
      select pg_backend_pid() as pid,
        exists(select 1 from pg_locks where pid = pg_backend_pid() and locktype = 'advisory'
          and classid = 42173 and objid = 12342 and objsubid = 2 and granted) as locked
    `)
    if (current.pid !== lock.pid || !current.locked) throw new Error('Lost the import worker database lock.')
  }

  await db.transaction(async (tx) => {
    await verifyLock(tx)
    await tx.update(scriptImportJobs).set({ status: 'queued', updatedAt: new Date() })
      .where(eq(scriptImportJobs.status, 'running'))
  })
  console.log('Import worker ready. Jobs are processed one at a time.')

  while (!stopping) {
    await verifyLock()
    const [next] = await db.select().from(scriptImportJobs)
      .where(eq(scriptImportJobs.status, 'queued'))
      .orderBy(asc(scriptImportJobs.createdAt), asc(scriptImportJobs.id)).limit(1)
    if (!next) {
      await new Promise((resolve) => setTimeout(resolve, 2000))
      continue
    }
    const [job] = await db.transaction(async (tx) => {
      await verifyLock(tx)
      return tx.update(scriptImportJobs)
        .set({ status: 'running', error: '', updatedAt: new Date() })
        .where(and(eq(scriptImportJobs.id, next.id), eq(scriptImportJobs.status, 'queued'))).returning()
    })
    if (!job) continue

    try {
      const chunks = splitScreenplayScenes(job.sourceText)
      let parsed = job.parsedScenes
      if (!job.useAi && parsed.length === 0) parsed = parseScreenplay(job.sourceText)
      if (job.useAi && parsed.length < chunks.length) {
        const configs = await getAiConfigs(job.userId)
        if (configs.length === 0) throw new AiError(notConfiguredMessage, 503)
        const safeConfigs = configs.map((item) => {
          const local = Boolean(trustedLocalUrl && item.provider === 'ollama' && item.baseUrl === trustedLocalUrl)
          return { ...item, allowLocal: local }
        })
        for (const [index, chunk] of chunks.entries()) {
          if (index < parsed.length) continue
          if (stopping) break
          await verifyLock()
          parsed = [...parsed, await parseChunk(chunk, safeConfigs)]
          const [updated] = await db.transaction(async (tx) => {
            await verifyLock(tx)
            return tx.update(scriptImportJobs)
              .set({ parsedScenes: parsed, completedScenes: parsed.length, updatedAt: new Date() })
              .where(and(eq(scriptImportJobs.id, job.id), eq(scriptImportJobs.status, 'running')))
              .returning({ id: scriptImportJobs.id })
          })
          if (!updated) break
        }
      }
      if (stopping) {
        await db.transaction(async (tx) => {
          await verifyLock(tx)
          await tx.update(scriptImportJobs).set({ status: 'queued', updatedAt: new Date() })
            .where(and(eq(scriptImportJobs.id, job.id), eq(scriptImportJobs.status, 'running')))
        })
        break
      }
      if (parsed.length !== job.totalScenes) throw new Error('Parsed scene count does not match the source.')
      const importScenes = scriptImportSchema.shape.scenes.parse(parsed)
      await db.transaction(async (tx) => {
        await verifyLock(tx)
        const [current] = await tx.select().from(scriptImportJobs)
          .where(and(eq(scriptImportJobs.id, job.id), eq(scriptImportJobs.status, 'running'))).for('update')
        if (!current) return
        const [membership] = await tx.select({ userId: workspaceMembers.userId }).from(workspaceMembers)
          .where(and(eq(workspaceMembers.workspaceId, current.workspaceId), eq(workspaceMembers.userId, current.userId))).limit(1)
        if (!membership) throw new Error('Workspace membership is no longer available.')
        let scriptId = current.targetScriptId
        if (scriptId) {
          const [target] = await tx.select().from(scripts)
            .where(and(eq(scripts.id, scriptId), eq(scripts.ownerUserId, current.userId))).for('update')
          if (!target || target.projectType !== 'drama') throw new Error('The target drama is no longer available.')
        } else {
          const runtimeSeconds = { movie: 7200, reel: 120, drama: 3600 }[current.projectType]
          if (!runtimeSeconds) throw new Error('Invalid project type.')
          const [created] = await tx.insert(scripts).values({
            ownerUserId: current.userId, workspaceId: current.workspaceId, title: current.projectTitle,
            projectType: current.projectType, aiVideo: current.aiVideo, runtimeSeconds,
          }).returning({ id: scripts.id })
          scriptId = created.id
        }
        let episodeId: string | null = null
        if (current.projectType === 'drama') {
          const [{ position }] = await tx.select({ position: sql<number>`coalesce(max(${episodes.position}), -1) + 1` })
            .from(episodes).where(eq(episodes.scriptId, scriptId))
          const [episode] = await tx.insert(episodes).values({
            scriptId, title: `Episode ${position + 1}`, subtitle: current.episodeSubtitle, position,
          }).returning({ id: episodes.id })
          episodeId = episode.id
        }
        await insertImportedScenes(tx, scriptId, episodeId, importScenes)
        await tx.update(scriptImportJobs).set({
          status: 'completed', resultScriptId: scriptId, resultEpisodeId: episodeId,
          sourceText: '', parsedScenes: [], completedScenes: current.totalScenes, updatedAt: new Date(),
        }).where(eq(scriptImportJobs.id, current.id))
      })
    } catch (error) {
      const message = error instanceof AiError ? error.message : 'Import could not be completed. Check the worker logs and retry.'
      console.error(`Import job ${job.id} failed: ${error instanceof Error ? error.name : 'Unknown error'}.`)
      await db.transaction(async (tx) => {
        await verifyLock(tx)
        await tx.update(scriptImportJobs).set({ status: 'failed', error: message, updatedAt: new Date() })
          .where(and(eq(scriptImportJobs.id, job.id), eq(scriptImportJobs.status, 'running')))
      })
    }
  }
}

try {
  await main()
} finally {
  await connection.end()
}
