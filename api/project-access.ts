import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { requireUserId } from './_lib/auth.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { getProjectAccess } from './_lib/production-access.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET'])
  const parsedId = z.string().uuid().safeParse(getStringParam(req, 'scriptId'))
  if (!parsedId.success) {
    return res.status(400).json({ error: 'A valid project ID is required.' })
  }
  try {
    const access = await getProjectAccess(userId, parsedId.data)
    if (!access) return res.status(404).json({ error: 'Project not found.' })
    return res.status(200).json(access)
  } catch (error) {
    return handleApiError(error, res)
  }
}
