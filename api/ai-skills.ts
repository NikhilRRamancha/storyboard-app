import { and, asc, eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { aiSkillConfigSchema, sameCrewRole } from '../shared/ai-agents.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { aiSkills } from './_lib/schema.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const db = getDatabase()
    if (req.method === 'GET') {
      const skills = await db.select().from(aiSkills).where(eq(aiSkills.ownerUserId, userId))
        .orderBy(asc(aiSkills.name))
      return res.status(200).json(skills.map(({ ownerUserId: _owner, ...skill }) => skill))
    }
    if (req.method === 'POST') {
      const input = aiSkillConfigSchema.parse(req.body)
      const [saved] = await db.insert(aiSkills).values({ ...input, ownerUserId: userId }).returning()
      const { ownerUserId: _owner, ...skill } = saved
      return res.status(201).json(skill)
    }
    if (req.method === 'PUT') {
      const id = z.string().uuid().parse(getStringParam(req, 'id'))
      const input = aiSkillConfigSchema.parse(req.body)
      const [existing] = await db.select().from(aiSkills)
        .where(and(eq(aiSkills.id, id), eq(aiSkills.ownerUserId, userId))).limit(1)
      if (!existing) return res.status(404).json({ error: 'Skill not found.' })
      if (!sameCrewRole(existing.role, input.role)) {
        return res.status(400).json({ error: 'A skill cannot change crew roles. Create a new skill for another role.' })
      }
      const [saved] = await db.update(aiSkills)
        .set({ name: input.name, description: input.description, instructions: input.instructions, updatedAt: new Date() })
        .where(and(eq(aiSkills.id, id), eq(aiSkills.ownerUserId, userId))).returning()
      const { ownerUserId: _owner, ...skill } = saved
      return res.status(200).json(skill)
    }
    return methodNotAllowed(res, ['GET', 'POST', 'PUT'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
