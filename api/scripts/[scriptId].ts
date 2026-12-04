import { eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from '../_lib/auth.js'
import { getOwnedScript, getViewableFullScript } from '../_lib/access.js'
import { getDatabase } from '../_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from '../_lib/http.js'
import { scripts } from '../_lib/schema.js'
import { updateScriptSchema } from '../_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const scriptId = getStringParam(req, 'scriptId')
  const episodeId = getStringParam(req, 'episodeId')
  if (!scriptId) return res.status(400).json({ error: 'A script ID is required.' })

  try {
    if (req.method === 'GET') {
      const fullScript = await getViewableFullScript(userId, scriptId, episodeId ?? undefined)
      if (!fullScript) return res.status(404).json({ error: 'Script or episode not found.' })
      return res.status(200).json(fullScript)
    }

    const ownedScript = await getOwnedScript(userId, scriptId)
    if (!ownedScript) return res.status(404).json({ error: 'Script not found.' })

    if (req.method === 'PATCH') {
      const input = updateScriptSchema.parse(req.body)
      const [updated] = await getDatabase()
        .update(scripts)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(scripts.id, scriptId))
        .returning()
      return res.status(200).json(updated)
    }

    if (req.method === 'DELETE') {
      await getDatabase().delete(scripts).where(eq(scripts.id, scriptId))
      return res.status(204).end()
    }

    return methodNotAllowed(res, ['GET', 'PATCH', 'DELETE'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
