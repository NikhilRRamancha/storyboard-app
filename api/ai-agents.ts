import { and, desc, eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { aiAgentConfigSchema } from '../shared/ai-agents.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { aiAgents, projectAiAgentAssignments } from './_lib/schema.js'
import { resolveAgentSkills } from './_lib/ai-skills.js'
import { AiError } from './_lib/ai-config.js'

function publicAgent(agent: typeof aiAgents.$inferSelect) {
  return {
    id: agent.id,
    name: agent.name,
    role: agent.role,
    description: agent.description,
    instructions: agent.instructions,
    skills: agent.skills,
    skillIds: agent.skillIds,
    preferences: agent.preferences,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const db = getDatabase()
    const id = getStringParam(req, 'id')

    if (req.method === 'GET') {
      const agents = await db.select().from(aiAgents)
        .where(eq(aiAgents.ownerUserId, userId)).orderBy(desc(aiAgents.updatedAt))
      return res.status(200).json(agents.map(publicAgent))
    }

    if (req.method === 'POST') {
      const input = aiAgentConfigSchema.parse(req.body)
      await resolveAgentSkills(userId, input.role, input.skillIds)
      const [agent] = await db.insert(aiAgents).values({ ...input, ownerUserId: userId }).returning()
      return res.status(201).json(publicAgent(agent))
    }

    if (req.method === 'PUT') {
      if (!id) return res.status(400).json({ error: 'An agent ID is required.' })
      const input = aiAgentConfigSchema.parse(req.body)
      await resolveAgentSkills(userId, input.role, input.skillIds)
      const [agent] = await db.update(aiAgents).set({ ...input, updatedAt: new Date() })
        .where(and(eq(aiAgents.id, id), eq(aiAgents.ownerUserId, userId))).returning()
      return agent ? res.status(200).json(publicAgent(agent)) : res.status(404).json({ error: 'Agent not found.' })
    }

    if (req.method === 'DELETE') {
      if (!id) return res.status(400).json({ error: 'An agent ID is required.' })
      const [owned] = await db.select({ id: aiAgents.id }).from(aiAgents)
        .where(and(eq(aiAgents.id, id), eq(aiAgents.ownerUserId, userId))).limit(1)
      if (!owned) return res.status(404).json({ error: 'Agent not found.' })
      const assigned = await db.select({ scriptId: projectAiAgentAssignments.scriptId })
        .from(projectAiAgentAssignments).where(eq(projectAiAgentAssignments.agentId, id)).limit(1)
      if (assigned.length > 0) return res.status(409).json({ error: 'Remove this agent from its projects before deleting it.' })
      const removed = await db.delete(aiAgents)
        .where(and(eq(aiAgents.id, id), eq(aiAgents.ownerUserId, userId))).returning({ id: aiAgents.id })
      return removed.length > 0 ? res.status(204).end() : res.status(404).json({ error: 'Agent not found.' })
    }

    return methodNotAllowed(res, ['GET', 'POST', 'PUT', 'DELETE'])
  } catch (error) {
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  }
}
