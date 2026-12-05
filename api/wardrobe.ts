import { and, asc, eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { getProjectAccess } from './_lib/production-access.js'
import { toWardrobeRecord } from './_lib/character-storage.js'
import { acts, characters, scenes, sceneWardrobe, sceneWardrobeItems, scripts, wardrobeItems, wardrobeOutfitItems, wardrobeOutfits } from './_lib/schema.js'
import { createWardrobeSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const db = getDatabase()

    if (req.method === 'GET') {
      const scriptId = getStringParam(req, 'scriptId')
      if (!scriptId) return res.status(400).json({ error: 'A script ID is required.' })
      const access = await getProjectAccess(userId, scriptId)
      if (!access?.permissions.viewWardrobe) return res.status(404).json({ error: 'Wardrobe not found.' })

      const items = await db.select().from(wardrobeItems)
        .where(eq(wardrobeItems.scriptId, scriptId))
        .orderBy(asc(wardrobeItems.createdAt))
      const assignments = await db
        .select({
          sceneId: sceneWardrobe.sceneId,
          characterId: sceneWardrobe.characterId,
          wardrobeId: sceneWardrobe.wardrobeId,
        })
        .from(sceneWardrobe)
        .innerJoin(wardrobeItems, eq(sceneWardrobe.wardrobeId, wardrobeItems.id))
        .where(eq(wardrobeItems.scriptId, scriptId))
      const sceneItems = await db
        .select({ sceneId: sceneWardrobeItems.sceneId, wardrobeId: sceneWardrobeItems.wardrobeId })
        .from(sceneWardrobeItems)
        .innerJoin(wardrobeItems, eq(sceneWardrobeItems.wardrobeId, wardrobeItems.id))
        .where(eq(wardrobeItems.scriptId, scriptId))
      const outfitRows = await db
        .select({
          id: wardrobeOutfits.id,
          sceneId: wardrobeOutfits.sceneId,
          name: wardrobeOutfits.name,
          wardrobeId: wardrobeOutfitItems.wardrobeId,
        })
        .from(wardrobeOutfits)
        .innerJoin(wardrobeOutfitItems, eq(wardrobeOutfitItems.outfitId, wardrobeOutfits.id))
        .innerJoin(wardrobeItems, eq(wardrobeOutfitItems.wardrobeId, wardrobeItems.id))
        .where(eq(wardrobeItems.scriptId, scriptId))
        .orderBy(asc(wardrobeOutfits.createdAt))
      const outfits = new Map<string, { id: string; sceneId: string; name: string; wardrobeIds: string[] }>()
      for (const row of outfitRows) {
        const outfit = outfits.get(row.id) ?? { id: row.id, sceneId: row.sceneId, name: row.name, wardrobeIds: [] }
        outfit.wardrobeIds.push(row.wardrobeId)
        outfits.set(row.id, outfit)
      }
      const sceneReferences = await db.select({ id: scenes.id, name: scenes.title })
        .from(scenes).innerJoin(acts, eq(scenes.actId, acts.id))
        .where(eq(acts.scriptId, scriptId)).orderBy(asc(scenes.position))
      const characterReferences = await db.select({ id: characters.id, name: characters.name })
        .from(characters).where(eq(characters.scriptId, scriptId)).orderBy(asc(characters.position))
      return res.status(200).json({
        items: await Promise.all(items.map(toWardrobeRecord)),
        assignments,
        sceneItems,
        outfits: [...outfits.values()],
        sceneReferences,
        characterReferences,
      })
    }

    if (req.method === 'POST') {
      const input = createWardrobeSchema.parse(req.body)
      const access = await getProjectAccess(userId, input.scriptId)
      if (!access?.permissions.editWardrobe) return res.status(404).json({ error: 'Wardrobe not found.' })
      if (input.sceneId) {
        const [scene] = await db.select({ id: scenes.id }).from(scenes)
          .innerJoin(acts, eq(scenes.actId, acts.id))
          .where(and(eq(scenes.id, input.sceneId), eq(acts.scriptId, input.scriptId))).limit(1)
        if (!scene) return res.status(404).json({ error: 'Scene not found.' })
      }
      const [created] = await db.insert(wardrobeItems).values({
        scriptId: input.scriptId,
        name: input.name,
        description: input.description ?? '',
      }).returning()
      if (input.sceneId) {
        await db.insert(sceneWardrobeItems).values({ sceneId: input.sceneId, wardrobeId: created.id })
      }
      await db.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, input.scriptId))
      return res.status(201).json(await toWardrobeRecord(created))
    }

    if (req.method === 'DELETE') {
      const id = getStringParam(req, 'id')
      if (!id) return res.status(400).json({ error: 'A wardrobe ID is required.' })
      const [item] = await db.select({ id: wardrobeItems.id, scriptId: wardrobeItems.scriptId })
        .from(wardrobeItems)
        .where(eq(wardrobeItems.id, id))
        .limit(1)
      if (!item || !(await getProjectAccess(userId, item.scriptId))?.permissions.editWardrobe) {
        return res.status(404).json({ error: 'Wardrobe item not found.' })
      }
      await db.delete(wardrobeItems).where(eq(wardrobeItems.id, id))
      return res.status(204).end()
    }

    return methodNotAllowed(res, ['GET', 'POST', 'DELETE'])
  } catch (error) {
    return handleApiError(error, res)
  }
}

