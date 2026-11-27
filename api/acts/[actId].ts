import { eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from '../_lib/auth.js'
import { getOwnedAct } from '../_lib/access.js'
import { getDatabase } from '../_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from '../_lib/http.js'
import { acts, scripts } from '../_lib/schema.js'
import { updateActSchema } from '../_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const actId = getStringParam(req, 'actId')
  if (!actId) return res.status(400).json({ error: 'An act ID is required.' })

  try {
    const ownedAct = await getOwnedAct(userId, actId)
    if (!ownedAct) return res.status(404).json({ error: 'Act not found.' })

    if (req.method === 'PATCH') {
      const input = updateActSchema.parse(req.body)
      const [updated] = await getDatabase().update(acts)
        .set({ title: input.title, updatedAt: new Date() })
        .where(eq(acts.id, actId))
        .returning()
      await getDatabase().update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, ownedAct.scriptId))
      return res.status(200).json(updated)
    }

    if (req.method === 'DELETE') {
      await getDatabase().delete(acts).where(eq(acts.id, actId))
      await getDatabase().update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, ownedAct.scriptId))
      return res.status(204).end()
    }

    return methodNotAllowed(res, ['PATCH', 'DELETE'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
