import { and, count, desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { previsShapeDefinitionSchema, previsShapeDraftSchema } from '../shared/previs-shapes.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { previsShapes } from './_lib/schema.js'

const createSchema = previsShapeDraftSchema
const updateSchema = previsShapeDraftSchema.extend({ id: z.string().uuid() })

function shapeFromRow(row: typeof previsShapes.$inferSelect) {
  const parsed = previsShapeDefinitionSchema.safeParse({
    id: row.id, name: row.name, category: row.category, parts: row.parts,
  })
  if (!parsed.success) {
    console.error('A saved Previs shape is invalid.', { id: row.id })
    throw new Error('A saved shape could not be read. Contact support if the problem continues.')
  }
  return parsed.data
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method ?? '')) {
    return methodNotAllowed(res, ['GET', 'POST', 'PUT', 'DELETE'])
  }

  try {
    const db = getDatabase()
    res.setHeader('Cache-Control', 'private, no-store')

    if (req.method === 'GET') {
      const rows = await db.select().from(previsShapes)
        .where(eq(previsShapes.userId, userId))
        .orderBy(desc(previsShapes.updatedAt), desc(previsShapes.createdAt))
        .limit(500)
      return res.status(200).json({ kind: 'shape-library', shapes: rows.map(shapeFromRow) })
    }

    if (req.method === 'POST') {
      const input = createSchema.parse(req.body)
      const [result] = await db.select({ total: count() }).from(previsShapes).where(eq(previsShapes.userId, userId))
      if ((result?.total ?? 0) >= 500) return res.status(409).json({ error: 'Your shape library can contain at most 500 shapes.' })
      const [row] = await db.insert(previsShapes).values({ ...input, userId }).returning()
      if (!row) throw new Error('The saved shape could not be read back.')
      return res.status(201).json({ kind: 'shape-saved', shape: shapeFromRow(row) })
    }

    if (req.method === 'PUT') {
      const input = updateSchema.parse(req.body)
      const [row] = await db.update(previsShapes).set({
        name: input.name, category: input.category, parts: input.parts, updatedAt: new Date(),
      }).where(and(eq(previsShapes.id, input.id), eq(previsShapes.userId, userId))).returning()
      return row
        ? res.status(200).json({ kind: 'shape-saved', shape: shapeFromRow(row) })
        : res.status(404).json({ error: 'Shape not found.' })
    }

    const id = getStringParam(req, 'id')
    const input = z.object({ id: z.string().uuid() }).parse({ id })
    const [deleted] = await db.delete(previsShapes)
      .where(and(eq(previsShapes.id, input.id), eq(previsShapes.userId, userId)))
      .returning({ id: previsShapes.id })
    return deleted
      ? res.status(200).json({ kind: 'shape-deleted', id: deleted.id })
      : res.status(404).json({ error: 'Shape not found.' })
  } catch (error) {
    return handleApiError(error, res)
  }
}
