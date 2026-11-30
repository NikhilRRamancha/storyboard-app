import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getFullScript, getOwnedEpisode, getOwnedScript } from './_lib/access.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'
import { insertImportedScenes } from './_lib/import-scenes.js'
import { scriptImportSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
    const input = scriptImportSchema.parse(req.body)
    const script = await getOwnedScript(userId, input.scriptId)
    if (!script) return res.status(404).json({ error: 'Script not found.' })

    let episodeId: string | null = null
    if (script.projectType === 'drama') {
      if (!input.episodeId) return res.status(400).json({ error: 'An episode ID is required for drama imports.' })
      const episode = await getOwnedEpisode(userId, input.episodeId)
      if (!episode || episode.scriptId !== script.id) return res.status(404).json({ error: 'Episode not found.' })
      episodeId = episode.id
    } else if (input.episodeId) {
      return res.status(400).json({ error: 'Episodes can only be used with drama projects.' })
    }

    await getDatabase().transaction((tx) => insertImportedScenes(tx, script.id, episodeId, input.scenes))
    return res.status(201).json(await getFullScript(userId, script.id, episodeId ?? undefined))
  } catch (error) {
    return handleApiError(error, res)
  }
}
