import { and, asc, eq, sql } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getOwnedEpisode, getOwnedScript } from './_lib/access.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { acts, scripts } from './_lib/schema.js'
import { createActSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const scriptId = getStringParam(req, 'scriptId')
  const episodeId = getStringParam(req, 'episodeId')
  if (!scriptId) return res.status(400).json({ error: 'A script ID is required.' })

  try {
    const ownedScript = await getOwnedScript(userId, scriptId)
    if (!ownedScript) return res.status(404).json({ error: 'Script not found.' })
    const db = getDatabase()

    if (req.method === 'GET') {
      if (episodeId) {
        const episode = await getOwnedEpisode(userId, episodeId)
        if (!episode || episode.scriptId !== scriptId) return res.status(404).json({ error: 'Episode not found.' })
      }
      const result = await db.select().from(acts)
        .where(episodeId
          ? and(eq(acts.scriptId, scriptId), eq(acts.episodeId, episodeId))
          : eq(acts.scriptId, scriptId))
        .orderBy(asc(acts.position))
      return res.status(200).json(result)
    }

    if (req.method === 'POST') {
      const input = createActSchema.parse(req.body)
      let actEpisodeId: string | null = null
      if (ownedScript.projectType === 'drama') {
        if (!episodeId) return res.status(400).json({ error: 'An episode ID is required for drama acts.' })
        const episode = await getOwnedEpisode(userId, episodeId)
        if (!episode || episode.scriptId !== scriptId) return res.status(404).json({ error: 'Episode not found.' })
        actEpisodeId = episode.id
      } else if (episodeId) {
        return res.status(400).json({ error: 'Episodes can only be used with drama projects.' })
      }
      const [{ position }] = await db
        .select({ position: sql<number>`coalesce(max(${acts.position}), -1) + 1` })
        .from(acts)
        .where(actEpisodeId
          ? and(eq(acts.scriptId, scriptId), eq(acts.episodeId, actEpisodeId))
          : eq(acts.scriptId, scriptId))
      const [created] = await db
        .insert(acts)
        .values({ scriptId, episodeId: actEpisodeId, title: input.title, position })
        .returning()
      await db.update(scripts).set({ updatedAt: new Date() }).where(and(eq(scripts.id, scriptId), eq(scripts.ownerUserId, userId)))
      return res.status(201).json(created)
    }

    return methodNotAllowed(res, ['GET', 'POST'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
