import { and, asc, eq, sql } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getOwnedScript } from './_lib/access.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { acts, scripts } from './_lib/schema.js'
import { createActSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const scriptId = getStringParam(req, 'scriptId')
  if (!scriptId) return res.status(400).json({ error: 'A script ID is required.' })

  try {
    const ownedScript = await getOwnedScript(userId, scriptId)
    if (!ownedScript) return res.status(404).json({ error: 'Script not found.' })
    const db = getDatabase()

    if (req.method === 'GET') {
      const result = await db.select().from(acts).where(eq(acts.scriptId, scriptId)).orderBy(asc(acts.position))
      return res.status(200).json(result)
    }

    if (req.method === 'POST') {
      const input = createActSchema.parse(req.body)
      const [{ position }] = await db
        .select({ position: sql<number>`coalesce(max(${acts.position}), -1) + 1` })
        .from(acts)
        .where(eq(acts.scriptId, scriptId))
      const [created] = await db
        .insert(acts)
        .values({ scriptId, title: input.title, position })
        .returning()
      await db.update(scripts).set({ updatedAt: new Date() }).where(and(eq(scripts.id, scriptId), eq(scripts.ownerUserId, userId)))
      return res.status(201).json(created)
    }

    return methodNotAllowed(res, ['GET', 'POST'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
