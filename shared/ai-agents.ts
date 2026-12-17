import { z } from 'zod'

export const crewRoles = [
  'Director', 'Cinematographer', 'Screenwriter', 'Editor', 'Production designer',
  'Costume designer', 'Sound designer', 'Composer', 'VFX supervisor',
] as const

export function sameCrewRole(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase()
}

export const aiSkillConfigSchema = z.object({
  name: z.string().trim().min(1).max(100),
  role: z.string().trim().min(1).max(80),
  description: z.string().trim().max(1000).default(''),
  instructions: z.string().trim().min(1).max(6000),
}).strict()

export type AiSkillConfig = z.infer<typeof aiSkillConfigSchema>
export type AiSkillRecord = AiSkillConfig & { id: string; createdAt: string; updatedAt: string }

export function selectAgentSkills<T extends { id: string; role: string }>(role: string, ids: string[], available: T[]): T[] {
  return ids.map((id) => {
    const skill = available.find((item) => item.id === id && sameCrewRole(item.role, role))
    if (!skill) throw new Error('One or more skills are unavailable for this crew role.')
    return skill
  })
}

export const aiAgentPreferencesSchema = z.object({
  cameraPosition: z.string().trim().max(800).default(''),
  lens: z.string().trim().max(500).default(''),
  framing: z.string().trim().max(800).default(''),
  cameraMovement: z.string().trim().max(800).default(''),
  lighting: z.string().trim().max(800).default(''),
  composition: z.string().trim().max(800).default(''),
}).strict()

export const aiAgentConfigSchema = z.object({
  name: z.string().trim().min(1).max(100),
  role: z.string().trim().min(1).max(80),
  description: z.string().trim().max(1000).default(''),
  instructions: z.string().trim().max(6000).default(''),
  skills: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  skillIds: z.array(z.string().uuid()).max(20)
    .refine((ids) => new Set(ids).size === ids.length, 'Select each skill only once.').default([]),
  preferences: aiAgentPreferencesSchema.default({
    cameraPosition: '',
    lens: '',
    framing: '',
    cameraMovement: '',
    lighting: '',
    composition: '',
  }),
}).strict()

export const aiAgentPlaygroundSchema = z.object({
  agentId: z.string().uuid().optional(),
  agent: aiAgentConfigSchema.optional(),
  prompt: z.string().trim().min(1).max(4000),
}).strict().refine((value) => Boolean(value.agentId) !== Boolean(value.agent), {
  message: 'Provide either a saved agent ID or an agent configuration.',
})

export const projectAiAgentsSchema = z.object({
  agentIds: z.array(z.string().uuid()).max(30).refine((ids) => new Set(ids).size === ids.length),
}).strict()

export type AiAgentPreferences = z.infer<typeof aiAgentPreferencesSchema>
export type AiAgentConfig = z.infer<typeof aiAgentConfigSchema>
