import { and, eq, inArray } from 'drizzle-orm'
import { selectAgentSkills } from '../../shared/ai-agents.js'
import { AiError } from './ai-config.js'
import { getDatabase } from './db.js'
import { aiSkills } from './schema.js'

export async function resolveAgentSkills(userId: string, role: string, ids: string[]) {
  if (ids.length === 0) return []
  const skills = await getDatabase().select().from(aiSkills)
    .where(and(eq(aiSkills.ownerUserId, userId), inArray(aiSkills.id, ids)))
  try {
    return selectAgentSkills(role, ids, skills)
  } catch {
    throw new AiError('One or more skills are unavailable for this crew role.', 400)
  }
}
