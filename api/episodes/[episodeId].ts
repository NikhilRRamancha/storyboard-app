import { eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from '../_lib/auth.js'
import { getOwnedEpisode } from '../_lib/access.js'
import { getDatabase } from '../_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from '../_lib/http.js'
import { episodes, scripts } from '../_lib/schema.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const episodeId = getStringParam(req, 'episodeId')
  if (!episodeId) return res.status(400).json({ error: 'An episode ID is required.' })

  try {
    if (req.method !== 'DELETE') return methodNotAllowed(res, ['DELETE'])
    const episode = await getOwnedEpisode(userId, episodeId)
    if (!episode) return res.status(404).json({ error: 'Episode not found.' })

    const db = getDatabase()
    await db.transaction(async (tx) => {
      await tx.delete(episodes).where(eq(episodes.id, episodeId))
      await tx.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, episode.scriptId))
    })
    return res.status(204).end()
  } catch (error) {
    return handleApiError(error, res)
  }
}
