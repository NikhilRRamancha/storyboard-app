import { and, asc, eq, isNull, or, sql } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getOwnedEpisode, getOwnedScript } from './_lib/access.js'
import { toCharacterRecord } from './_lib/character-storage.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { characters, episodes, scripts } from './_lib/schema.js'
import { getProjectAccess } from './_lib/production-access.js'
import { createCharacterSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const db = getDatabase()

    if (req.method === 'GET') {
      const scriptId = getStringParam(req, 'scriptId')
      const episodeId = getStringParam(req, 'episodeId')
      if (!scriptId) return res.status(400).json({ error: 'A script ID is required.' })
      const access = await getProjectAccess(userId, scriptId)
      if (!access?.permissions.viewCharacters) return res.status(404).json({ error: 'Script not found.' })

      if (episodeId) {
        const [episode] = await db.select({ id: episodes.id }).from(episodes)
          .where(and(eq(episodes.id, episodeId), eq(episodes.scriptId, scriptId))).limit(1)
        if (access.project.projectType !== 'drama' || !episode) {
          return res.status(404).json({ error: 'Episode not found.' })
        }
      }

      const whereClause = episodeId
        ? and(eq(characters.scriptId, scriptId), or(isNull(characters.episodeId), eq(characters.episodeId, episodeId)))
        : eq(characters.scriptId, scriptId)
      const result = await db.select().from(characters)
        .where(whereClause)
        .orderBy(sql`${characters.episodeId} is not null`, asc(characters.episodeId), asc(characters.position))
      return res.status(200).json(await Promise.all(result.map(toCharacterRecord)))
    }

    if (req.method === 'POST') {
      const input = createCharacterSchema.parse(req.body)
      const script = await getOwnedScript(userId, input.scriptId)
      if (!script) return res.status(404).json({ error: 'Script not found.' })
      if (input.episodeId) {
        const episode = await getOwnedEpisode(userId, input.episodeId)
        if (script.projectType !== 'drama' || !episode || episode.scriptId !== input.scriptId) {
          return res.status(400).json({ error: 'Episode characters must belong to an episode in this drama.' })
        }
      }
      if (script.projectType !== 'drama' && input.episodeId) {
        return res.status(400).json({ error: 'Only drama characters can be scoped to an episode.' })
      }

      const scope = input.episodeId
        ? eq(characters.episodeId, input.episodeId)
        : isNull(characters.episodeId)
      const [{ position }] = await db.select({
        position: sql<number>`coalesce(max(${characters.position}), -1) + 1`,
      }).from(characters)
        .where(and(eq(characters.scriptId, input.scriptId), scope))
      const [created] = await db.insert(characters).values({
        scriptId: input.scriptId,
        episodeId: input.episodeId ?? null,
        position,
        name: input.name,
        category: input.category,
        aliases: input.aliases ?? [],
        gender: input.gender ?? '',
        age: input.age ?? '',
        description: input.description ?? '',
        height: input.height ?? '',
        build: input.build ?? '',
        mannerisms: input.mannerisms ?? '',
      }).returning()
      await db.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, input.scriptId))
      return res.status(201).json(await toCharacterRecord(created))
    }

    return methodNotAllowed(res, ['GET', 'POST'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
