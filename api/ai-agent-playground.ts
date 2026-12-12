import { and, eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { aiAgentConfigSchema, aiAgentPlaygroundSchema, type AiAgentConfig } from '../shared/ai-agents.js'
import { AiError, getAiConfigs, notConfiguredMessage } from './_lib/ai-config.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { runAgentPlayground } from './_lib/ai-agents-service.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'
import { aiAgents } from './_lib/schema.js'
import { resolveAgentSkills } from './_lib/ai-skills.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const input = aiAgentPlaygroundSchema.parse(req.body)
    let agent: AiAgentConfig
    if (input.agentId) {
      const [saved] = await getDatabase().select().from(aiAgents)
        .where(and(eq(aiAgents.id, input.agentId), eq(aiAgents.ownerUserId, userId))).limit(1)
      if (!saved) return res.status(404).json({ error: 'Agent not found.' })
      agent = aiAgentConfigSchema.parse({
        name: saved.name,
        role: saved.role,
        description: saved.description,
        instructions: saved.instructions,
        skills: saved.skills,
        skillIds: saved.skillIds,
        preferences: saved.preferences,
      })
    } else {
      agent = input.agent!
    }

    const skills = await resolveAgentSkills(userId, agent.role, agent.skillIds)
    const providers = await getAiConfigs(userId)
    if (providers.length === 0) return res.status(503).json({ error: notConfiguredMessage })
    const result = await runAgentPlayground(agent, input.prompt, providers, skills)
    return res.status(200).json(result)
  } catch (error) {
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  }
}
