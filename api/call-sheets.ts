import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { callSheetDataSchema } from '../shared/call-sheet.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { getProjectAccess } from './_lib/production-access.js'
import { acts, callSheets, episodes, scenes, scripts } from './_lib/schema.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  try {
    if (req.method !== 'GET' && req.method !== 'PUT') return methodNotAllowed(res, ['GET', 'PUT'])
    const scriptId = z.string().uuid().parse(getStringParam(req, 'scriptId'))
    const episodeId = z.string().uuid().optional().parse(getStringParam(req, 'episodeId') || undefined)
    const access = await getProjectAccess(userId, scriptId)
    if (!access?.permissions.viewScript || (req.method === 'PUT' && !access.permissions.editCallSheet)) {
      return res.status(404).json({ error: 'Call sheet not found.' })
    }

    const db = getDatabase()
    const [project] = await db.select({ aiVideo: scripts.aiVideo }).from(scripts)
      .where(eq(scripts.id, scriptId)).limit(1)
    if (!project || project.aiVideo) return res.status(404).json({ error: 'Call sheet not found.' })
    if (episodeId) {
      const [episode] = await db.select({ id: episodes.id }).from(episodes)
        .where(and(eq(episodes.id, episodeId), eq(episodes.scriptId, scriptId))).limit(1)
      if (!episode) return res.status(404).json({ error: 'Episode not found.' })
    }
    const scope = and(eq(callSheets.scriptId, scriptId), episodeId
      ? eq(callSheets.episodeId, episodeId) : isNull(callSheets.episodeId))

    if (req.method === 'GET') {
      const [sheet] = await db.select({ revision: callSheets.revision, data: callSheets.data })
        .from(callSheets).where(scope).limit(1)
      const availableScenes = await db.select({
        id: scenes.id, title: scenes.title, location: scenes.location,
        act: acts.title, episode: episodes.title,
      }).from(scenes).innerJoin(acts, eq(scenes.actId, acts.id))
        .leftJoin(episodes, eq(acts.episodeId, episodes.id))
        .where(and(eq(acts.scriptId, scriptId), episodeId ? eq(acts.episodeId, episodeId) : undefined))
        .orderBy(asc(episodes.position), asc(acts.position), asc(scenes.position))
      return res.status(200).json({ sheet: sheet ?? null, scenes: availableScenes })
    }

    const input = z.object({
      revision: z.number().int().positive().nullable(),
      data: callSheetDataSchema,
    }).strict().parse(req.body)
    if (input.data.schedule.length > 0) {
      const selected = await db.select({ id: scenes.id }).from(scenes).innerJoin(acts, eq(scenes.actId, acts.id))
        .where(and(eq(acts.scriptId, scriptId), episodeId ? eq(acts.episodeId, episodeId) : undefined,
          inArray(scenes.id, input.data.schedule.map((item) => item.sceneId))))
      if (selected.length !== input.data.schedule.length) {
        return res.status(400).json({ error: 'A scheduled scene is unavailable in this project or episode.' })
      }
    }
    const [saved] = input.revision === null
      ? await db.insert(callSheets).values({ scriptId, episodeId: episodeId ?? null, data: input.data })
        .onConflictDoNothing().returning({ revision: callSheets.revision, data: callSheets.data })
      : await db.update(callSheets).set({ data: input.data, revision: sql`${callSheets.revision} + 1`, updatedAt: new Date() })
        .where(and(scope, eq(callSheets.revision, input.revision)))
        .returning({ revision: callSheets.revision, data: callSheets.data })
    if (!saved) return res.status(409).json({ error: 'This call sheet has changed. Reload it before saving your changes.' })
    return res.status(200).json({ sheet: saved })
  } catch (error) {
    return handleApiError(error, res)
  }
}
