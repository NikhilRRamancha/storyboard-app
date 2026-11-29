import { and, eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from '../../_lib/auth.js'
import { toWardrobeRecord, uploadCharacterAsset } from '../../_lib/character-storage.js'
import { getDatabase } from '../../_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from '../../_lib/http.js'
import { scripts, wardrobeItems } from '../../_lib/schema.js'
import { readUpload, UploadRequestError } from '../../_lib/upload.js'

export const config = {
  api: { bodyParser: false },
}

const imageLimit = 4 * 1024 * 1024
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const wardrobeId = getStringParam(req, 'wardrobeId')
  if (!wardrobeId) return res.status(400).json({ error: 'A wardrobe ID is required.' })

  try {
    if (req.method !== 'PUT') return methodNotAllowed(res, ['PUT'])
    const db = getDatabase()
    const [item] = await db.select({ item: wardrobeItems }).from(wardrobeItems)
      .innerJoin(scripts, eq(wardrobeItems.scriptId, scripts.id))
      .where(and(eq(wardrobeItems.id, wardrobeId), eq(scripts.ownerUserId, userId)))
      .limit(1)
    if (!item) return res.status(404).json({ error: 'Wardrobe item not found.' })

    const contentType = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? ''
    if (!imageTypes.has(contentType)) return res.status(415).json({ error: 'Unsupported image file type.' })
    if (Number(req.headers['content-length'] ?? 0) > imageLimit) {
      return res.status(413).json({ error: 'The image must be smaller than 4 MB.' })
    }

    const body = await readUpload(req, imageLimit)
    const key = `wardrobe/${item.item.scriptId}/${item.item.id}/image`
    await uploadCharacterAsset(key, body, contentType)
    const [updated] = await db.update(wardrobeItems)
      .set({ imageKey: key, updatedAt: new Date() })
      .where(eq(wardrobeItems.id, wardrobeId))
      .returning()
    await db.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, item.item.scriptId))
    return res.status(200).json(await toWardrobeRecord(updated))
  } catch (error) {
    if (error instanceof UploadRequestError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  }
}
