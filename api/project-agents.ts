import { eq, inArray } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { projectAiAgentsSchema } from '../shared/ai-agents.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { getProjectAccess } from './_lib/production-access.js'
import { aiAgents, projectAiAgentAssignments } from './_lib/schema.js'
import { z } from 'zod'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const scriptId = z.string().uuid().parse(getStringParam(req, 'scriptId'))
    const access = await getProjectAccess(userId, scriptId)
    if (!access) return res.status(404).json({ error: 'Project not found.' })
    if (!access.canManageProject) return res.status(403).json({ error: 'Project administrator access is required.' })
    const db = getDatabase()

    if (req.method === 'GET') {
      const assigned = await db.select({
        id: aiAgents.id,
        name: aiAgents.name,
        role: aiAgents.role,
        description: aiAgents.description,
      }).from(projectAiAgentAssignments)
        .innerJoin(aiAgents, eq(aiAgents.id, projectAiAgentAssignments.agentId))
        .where(eq(projectAiAgentAssignments.scriptId, scriptId))
      const owned = await db.select({
        id: aiAgents.id,
        name: aiAgents.name,
        role: aiAgents.role,
        description: aiAgents.description,
      }).from(aiAgents).where(eq(aiAgents.ownerUserId, userId))
      const agents = new Map([...assigned, ...owned].map((agent) => [agent.id, agent]))
      return res.status(200).json({
        agents: [...agents.values()],
        assignedIds: assigned.map((agent) => agent.id),
      })
    }

    if (req.method === 'PUT') {
      const { agentIds } = projectAiAgentsSchema.parse(req.body)
      const current = await db.select({ agentId: projectAiAgentAssignments.agentId })
        .from(projectAiAgentAssignments).where(eq(projectAiAgentAssignments.scriptId, scriptId))
      const currentIds = new Set(current.map(({ agentId }) => agentId))
      const requested = agentIds.length
        ? await db.select({ id: aiAgents.id, ownerUserId: aiAgents.ownerUserId })
          .from(aiAgents).where(inArray(aiAgents.id, agentIds))
        : []
      if (requested.length !== agentIds.length) return res.status(404).json({ error: 'One or more agents were not found.' })
      if (requested.some((agent) => agent.ownerUserId !== userId && !currentIds.has(agent.id))) {
        return res.status(403).json({ error: 'You can only assign agents from your own library.' })
      }

      await db.transaction(async (tx) => {
        await tx.delete(projectAiAgentAssignments).where(eq(projectAiAgentAssignments.scriptId, scriptId))
        if (agentIds.length > 0) {
          await tx.insert(projectAiAgentAssignments).values(agentIds.map((agentId) => ({
            scriptId,
            agentId,
            assignedByUserId: userId,
          })))
        }
      })
      return res.status(204).end()
    }

    return methodNotAllowed(res, ['GET', 'PUT'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
