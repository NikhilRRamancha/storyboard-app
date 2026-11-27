import { eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from '../../_lib/auth.js'
import { getOwnedCharacter } from '../../_lib/access.js'
import { toCharacterRecord, uploadCharacterAsset } from '../../_lib/character-storage.js'
import { getDatabase } from '../../_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from '../../_lib/http.js'
import { characters, scripts } from '../../_lib/schema.js'
import { readUpload, UploadRequestError } from '../../_lib/upload.js'

export const config = {
  api: { bodyParser: false },
}

const fileTypes: Record<'photo' | 'voice', { limit: number; contentTypes: ReadonlySet<string> }> = {
  photo: {
    limit: 4 * 1024 * 1024,
    contentTypes: new Set<string>(['image/jpeg', 'image/png', 'image/webp']),
  },
  voice: {
    limit: 4 * 1024 * 1024,
    contentTypes: new Set<string>(['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/ogg', 'audio/webm']),
  },
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const characterId = getStringParam(req, 'characterId')
  if (!characterId) return res.status(400).json({ error: 'A character ID is required.' })

  try {
    if (req.method !== 'PUT') return methodNotAllowed(res, ['PUT'])
    const character = await getOwnedCharacter(userId, characterId)
    if (!character) return res.status(404).json({ error: 'Character not found.' })
    const assetType = getStringParam(req, 'type')
    if (assetType !== 'photo' && assetType !== 'voice') {
      return res.status(400).json({ error: 'Asset type must be photo or voice.' })
    }

    const contentType = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? ''
    const rules = fileTypes[assetType]
    if (!rules.contentTypes.has(contentType)) {
      return res.status(415).json({ error: `Unsupported ${assetType} file type.` })
    }
    const contentLength = Number(req.headers['content-length'] ?? 0)
    if (contentLength > rules.limit) {
      return res.status(413).json({ error: `The ${assetType} file must be smaller than ${Math.ceil(rules.limit / 1024 / 1024)} MB.` })
    }

    const body = await readUpload(req, rules.limit)
    const key = `characters/${character.scriptId}/${character.id}/${assetType}`
    await uploadCharacterAsset(key, body, contentType)
    const [updated] = await getDatabase().update(characters)
      .set({
        ...(assetType === 'photo' ? { photoKey: key } : { voiceKey: key }),
        updatedAt: new Date(),
      })
      .where(eq(characters.id, character.id))
      .returning()
    await getDatabase().update(scripts).set({ updatedAt: new Date() })
      .where(eq(scripts.id, character.scriptId))
    return res.status(200).json(await toCharacterRecord(updated))
  } catch (error) {
    if (error instanceof UploadRequestError) {
      return res.status(error.status).json({ error: error.message })
    }
    return handleApiError(error, res)
  }
}
