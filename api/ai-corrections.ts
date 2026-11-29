import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'
import { aiCorrections } from './_lib/schema.js'

const bodySchema = z.object({
  kind: z.enum(['logline', 'action', 'dialogue', 'outline']),
  original: z.string().trim().min(1).max(8000),
  final: z.string().trim().min(1).max(8000),
})

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
    const body = bodySchema.parse(req.body)
    if (body.original === body.final) return res.status(204).end()
    await getDatabase().insert(aiCorrections).values({ userId, ...body })
    return res.status(204).end()
  } catch (error) {
    return handleApiError(error, res)
  }
}
