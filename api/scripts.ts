import { desc, eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'
import { scripts } from './_lib/schema.js'
import { createScriptSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const db = getDatabase()

    if (req.method === 'GET') {
      const result = await db
        .select()
        .from(scripts)
        .where(eq(scripts.ownerUserId, userId))
        .orderBy(desc(scripts.updatedAt))
      return res.status(200).json(result)
    }

    if (req.method === 'POST') {
      const input = createScriptSchema.parse(req.body)
      const runtimeSeconds = {
        movie: 120 * 60,
        reel: 2 * 60,
        drama: 60 * 60,
      }[input.projectType]
      const [created] = await db
        .insert(scripts)
        .values({
          ownerUserId: userId,
          title: input.title,
          logline: input.logline ?? '',
          projectType: input.projectType,
          aiVideo: input.aiVideo,
          runtimeSeconds: input.runtimeSeconds ?? runtimeSeconds,
        })
        .returning()
      return res.status(201).json(created)
    }

    return methodNotAllowed(res, ['GET', 'POST'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
