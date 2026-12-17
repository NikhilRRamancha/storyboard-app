import { and, desc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getOwnedScript } from './_lib/access.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { scriptImportJobs } from './_lib/schema.js'
import { scriptImportSchema } from './_lib/validation.js'
import { maxAiScriptScenes } from '../shared/import-jobs.js'
import { splitScreenplayScenes } from '../shared/screenplay-split.js'
import { parseScreenplay } from '../src/lib/screenplay.js'
import { ensurePersonalWorkspace, getWorkspaceMember } from './_lib/workspaces.js'

const createJobSchema = z.object({
  workspaceId: z.string().uuid().optional(),
  targetScriptId: z.string().uuid().optional(),
  projectTitle: z.string().trim().min(1).max(200),
  projectType: z.enum(['movie', 'reel', 'drama']),
  aiVideo: z.boolean().default(false),
  episodeSubtitle: z.string().trim().max(200).default(''),
  sourceText: z.string().min(1).max(3000000),
  parsedScenes: scriptImportSchema.shape.scenes.optional(),
  useAi: z.boolean().default(true),
}).refine((value) => value.projectType !== 'drama' || value.episodeSubtitle.length > 0, 'An episode name is required for drama imports.')

const publicFields = {
  id: scriptImportJobs.id,
  workspaceId: scriptImportJobs.workspaceId,
  targetScriptId: scriptImportJobs.targetScriptId,
  projectTitle: scriptImportJobs.projectTitle,
  projectType: scriptImportJobs.projectType,
  aiVideo: scriptImportJobs.aiVideo,
  episodeSubtitle: scriptImportJobs.episodeSubtitle,
  status: scriptImportJobs.status,
  totalScenes: scriptImportJobs.totalScenes,
  completedScenes: scriptImportJobs.completedScenes,
  error: scriptImportJobs.error,
  resultScriptId: scriptImportJobs.resultScriptId,
  resultEpisodeId: scriptImportJobs.resultEpisodeId,
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  try {
    const db = getDatabase()
    if (req.method === 'GET') {
      const jobs = await db.select(publicFields).from(scriptImportJobs)
        .where(eq(scriptImportJobs.userId, userId)).orderBy(desc(scriptImportJobs.createdAt))
      return res.status(200).json(jobs)
    }
    if (req.method === 'POST') {
      const input = createJobSchema.parse(req.body)
      const target = input.targetScriptId ? await getOwnedScript(userId, input.targetScriptId) : undefined
      if (input.targetScriptId && (!target || target.projectType !== 'drama')) return res.status(404).json({ error: 'Drama project not found.' })
      const workspaceId = input.workspaceId ?? target?.workspaceId ?? (await ensurePersonalWorkspace(userId)).id
      if (!(await getWorkspaceMember(userId, workspaceId))) return res.status(403).json({ error: 'Workspace access is required.' })
      const chunks = input.useAi ? splitScreenplayScenes(input.sourceText) : []
      const sceneCount = input.useAi ? chunks.length : parseScreenplay(input.sourceText).length
      if (sceneCount === 0) return res.status(422).json({ error: 'No scene headings were found.' })
      const maxScenes = input.useAi ? maxAiScriptScenes : 300
      if (sceneCount > maxScenes) return res.status(422).json({ error: `Import supports up to ${maxScenes} scenes per script${input.useAi ? ' with AI' : ''}.` })
      if (chunks.some((chunk) => chunk.length > 400000)) return res.status(422).json({ error: 'A scene exceeds the 400,000-character limit.' })
      if (input.parsedScenes && input.parsedScenes.length !== sceneCount) {
        return res.status(400).json({ error: 'The parsed scenes do not match the source.' })
      }
      if (input.targetScriptId) {
        if (target?.workspaceId !== workspaceId) return res.status(404).json({ error: 'Drama project not found.' })
        if (input.projectType !== 'drama') return res.status(400).json({ error: 'Episodes can only be imported into drama projects.' })
      }
      const [job] = await db.insert(scriptImportJobs).values({
        ...input,
        workspaceId,
        userId,
        targetScriptId: input.targetScriptId ?? null,
        parsedScenes: input.parsedScenes ?? [],
        totalScenes: sceneCount,
        completedScenes: input.parsedScenes?.length ?? 0,
      }).returning(publicFields)
      return res.status(201).json(job)
    }
    const id = getStringParam(req, 'id')
    if (!id || !z.string().uuid().safeParse(id).success) return res.status(400).json({ error: 'A valid import job ID is required.' })
    if (req.method === 'PATCH') {
      const { withoutAi } = z.object({ withoutAi: z.boolean().default(false) }).parse(req.body ?? {})
      let localSceneCount: number | undefined
      if (withoutAi) {
        const [failed] = await db.select({ sourceText: scriptImportJobs.sourceText }).from(scriptImportJobs)
          .where(and(eq(scriptImportJobs.id, id), eq(scriptImportJobs.userId, userId), eq(scriptImportJobs.status, 'failed')))
        if (!failed) return res.status(404).json({ error: 'Failed import job not found.' })
        localSceneCount = parseScreenplay(failed.sourceText).length
        if (localSceneCount === 0 || localSceneCount > 300) return res.status(422).json({ error: 'The built-in parser requires between 1 and 300 scenes.' })
      }
      const [job] = await db.update(scriptImportJobs)
        .set({
          status: 'queued', error: '', updatedAt: new Date(),
          ...(withoutAi ? { useAi: false, parsedScenes: [], completedScenes: 0, totalScenes: localSceneCount } : {}),
        })
        .where(and(eq(scriptImportJobs.id, id), eq(scriptImportJobs.userId, userId), eq(scriptImportJobs.status, 'failed')))
        .returning(publicFields)
      if (!job) return res.status(404).json({ error: 'Failed import job not found.' })
      return res.status(200).json(job)
    }
    if (req.method === 'DELETE') {
      if (getStringParam(req, 'completedOnly') === 'true') {
        const [deleted] = await db.delete(scriptImportJobs)
          .where(and(eq(scriptImportJobs.id, id), eq(scriptImportJobs.userId, userId), eq(scriptImportJobs.status, 'completed')))
          .returning({ id: scriptImportJobs.id })
        if (!deleted) {
          const [current] = await db.select({ id: scriptImportJobs.id }).from(scriptImportJobs)
            .where(and(eq(scriptImportJobs.id, id), eq(scriptImportJobs.userId, userId)))
          if (current) return res.status(409).json({ error: 'Import is not completed.' })
        }
        return res.status(204).end()
      }
      const [job] = await db.delete(scriptImportJobs)
        .where(and(eq(scriptImportJobs.id, id), eq(scriptImportJobs.userId, userId), inArray(scriptImportJobs.status, ['queued', 'failed', 'completed'])))
        .returning({ id: scriptImportJobs.id })
      if (!job) return res.status(404).json({ error: 'Import job not found or currently processing.' })
      return res.status(204).end()
    }
    return methodNotAllowed(res, ['GET', 'POST', 'PATCH', 'DELETE'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
