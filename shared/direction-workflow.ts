import { z } from 'zod'
import { aiAgentPreferencesSchema } from './ai-agents.js'
import { directionPlanSchema } from './scene-direction.js'

export const directionCrewSchema = z.object({
  id: z.string().uuid(), name: z.string().min(1).max(100), role: z.string().max(80),
  instructions: z.string().max(6000),
  preferences: aiAgentPreferencesSchema,
  skills: z.array(z.object({
    id: z.string().uuid(), name: z.string().max(100), instructions: z.string().max(6000),
  })).min(1).max(20),
})
export type DirectionCrew = z.infer<typeof directionCrewSchema>
export const directionJobSchema = z.object({
  id: z.string().uuid(),
  version: z.number().int().positive(),
  status: z.enum(['pending', 'running', 'failed', 'cancelled', 'draft', 'approved']),
  stage: z.number().int().min(0).max(4),
  plan: directionPlanSchema.nullable(),
  error: z.string().max(3000),
  sourceFingerprint: z.string(),
  crew: z.array(directionCrewSchema).length(4),
  updatedAt: z.string(),
})
export type DirectionJob = z.infer<typeof directionJobSchema>
export const directionActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'), profileIds: z.array(z.string().uuid()).length(4),
    fingerprint: z.string().length(64), expectedRevision: z.number().int().min(0),
  }).strict(),
  z.object({ action: z.literal('step'), jobId: z.string().uuid(), version: z.number().int().positive() }).strict(),
  z.object({ action: z.literal('cancel'), jobId: z.string().uuid(), version: z.number().int().positive() }).strict(),
  z.object({
    action: z.literal('approve'), jobId: z.string().uuid(), version: z.number().int().positive(),
    plan: directionPlanSchema, expectedRevision: z.number().int().min(0),
  }).strict(),
  z.object({
    action: z.literal('restore'), jobId: z.string().uuid(), fingerprint: z.string().length(64),
    expectedRevision: z.number().int().min(0),
  }).strict(),
  z.object({ action: z.literal('compile'), jobId: z.string().uuid() }).strict(),
  z.object({ action: z.literal('fork'), jobId: z.string().uuid(), version: z.number().int().positive() }).strict(),
  z.object({
    action: z.literal('revise'), jobId: z.string().uuid(), version: z.number().int().positive(),
    beatId: z.string().min(1).max(200), prompt: z.string().trim().min(1).max(3000),
  }).strict(),
])
