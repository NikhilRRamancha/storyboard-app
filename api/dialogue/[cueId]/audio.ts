import { eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from '../../_lib/auth.js'
import { getOwnedDialogueCue } from '../../_lib/access.js'
import { toDialogueRecord, uploadDialogueAudio } from '../../_lib/character-storage.js'
import { getDatabase } from '../../_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from '../../_lib/http.js'
import { dialogueCues, scripts } from '../../_lib/schema.js'
import { readUpload, UploadRequestError } from '../../_lib/upload.js'

export const config = {
  api: { bodyParser: false },
}

const audioSizeLimit = 4 * 1024 * 1024

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const cueId = getStringParam(req, 'cueId')
  if (!cueId) return res.status(400).json({ error: 'A dialogue cue ID is required.' })

  try {
    if (req.method !== 'PUT') return methodNotAllowed(res, ['PUT'])
    const cue = await getOwnedDialogueCue(userId, cueId)
    if (!cue) return res.status(404).json({ error: 'Dialogue cue not found.' })

    const contentType = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? ''
    if (contentType !== 'audio/mpeg') {
      return res.status(415).json({ error: 'Upload an MP3 audio file.' })
    }
    const contentLength = Number(req.headers['content-length'] ?? 0)
    if (contentLength > audioSizeLimit) {
      return res.status(413).json({ error: 'The MP3 file must be smaller than 4 MB.' })
    }

    const body = await readUpload(req, audioSizeLimit)
    const key = `dialogue/${cue.scriptId}/${cue.sceneId}/${cue.id}/audio.mp3`
    await uploadDialogueAudio(key, body)
    const [updated] = await getDatabase().update(dialogueCues)
      .set({ audioKey: key, updatedAt: new Date() })
      .where(eq(dialogueCues.id, cue.id))
      .returning()
    await getDatabase().update(scripts).set({ updatedAt: new Date() })
      .where(eq(scripts.id, cue.scriptId))
    return res.status(200).json(await toDialogueRecord(updated))
  } catch (error) {
    if (error instanceof UploadRequestError) {
      return res.status(error.status).json({ error: error.message })
    }
    return handleApiError(error, res)
  }
}
