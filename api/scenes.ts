import { asc, eq, sql } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getOwnedAct, getOwnedScript } from './_lib/access.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { acts, scenes, scripts } from './_lib/schema.js'
import { createSceneSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const actId = getStringParam(req, 'actId')
  if (!actId) return res.status(400).json({ error: 'An act ID is required.' })

  try {
    const ownedAct = await getOwnedAct(userId, actId)
    if (!ownedAct) return res.status(404).json({ error: 'Act not found.' })
    const db = getDatabase()

    if (req.method === 'GET') {
      const result = await db.select().from(scenes).where(eq(scenes.actId, actId)).orderBy(asc(scenes.position))
      return res.status(200).json(result)
    }

    if (req.method === 'POST') {
      const input = createSceneSchema.parse(req.body)
      const script = await getOwnedScript(userId, ownedAct.scriptId)
      if (!script) return res.status(404).json({ error: 'Script not found.' })
      if (input.visualBlueprint && !script.aiVideo) return res.status(400).json({ error: 'Visual blueprints are available only for AI video projects.' })
      const [{ position }] = await db
        .select({
          position: sql<number>`coalesce(max(${scenes.position}), -1) + 1`,
        })
        .from(scenes)
        .where(eq(scenes.actId, actId))
      const [{ startSeconds }] = await db
        .select({
          startSeconds: sql<number>`coalesce(max(${scenes.startSeconds} + ${scenes.durationSeconds}), 0)`,
        })
        .from(scenes)
        .innerJoin(acts, eq(scenes.actId, acts.id))
        .where(script.projectType === 'drama' && ownedAct.episodeId
          ? eq(acts.episodeId, ownedAct.episodeId)
          : eq(acts.scriptId, ownedAct.scriptId))
      const [created] = await db.insert(scenes).values({
        actId,
        position,
        title: input.title,
        startSeconds: input.startSeconds ?? startSeconds,
        durationSeconds: input.durationSeconds ?? 120,
        location: input.location ?? '',
        locationDescription: input.locationDescription ?? '',
        action: input.action ?? '',
        sceneNumber: input.sceneNumber ?? '',
        setting: input.setting ?? '',
        timeOfDay: input.timeOfDay ?? '',
        transitionIn: input.transitionIn ?? '',
        transitionOut: input.transitionOut ?? '',
        emotion: input.emotion ?? '',
        shot: input.shot ?? '',
        camera: input.camera ?? '',
        props: input.props ?? [],
        visualBlueprint: input.visualBlueprint ?? {},
        imageUrl: input.imageUrl ?? '',
      }).returning()
      await db.update(scripts).set({ updatedAt: new Date() })
        .where(eq(scripts.id, ownedAct.scriptId))
      return res.status(201).json(created)
    }

    return methodNotAllowed(res, ['GET', 'POST'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
