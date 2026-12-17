import { z } from 'zod'
import { previsGenerationSchema, previsSceneSchema } from '../../shared/previs'
import { directionJobSchema, type DirectionJob } from '../../shared/direction-workflow'
import { directionPlanSchema } from '../../shared/scene-direction'
import { apiRequest } from './api'

const stateSchema = z.object({
  source: previsSceneSchema,
  sourceIds: z.array(z.object({ id: z.string(), text: z.string(), type: z.string() })),
  fingerprint: z.string(),
  profiles: z.array(z.object({ id: z.string(), name: z.string(), role: z.string(), skillCount: z.number() })),
  jobs: z.array(directionJobSchema), approvedId: z.string().nullable(), revision: z.number(),
})
export type { DirectionJob }
export type DirectionState = z.infer<typeof stateSchema>
type Action =
  | { action: 'start'; profileIds: string[]; fingerprint: string; expectedRevision: number }
  | { action: 'step' | 'cancel' | 'fork'; jobId: string; version: number }
  | { action: 'approve'; jobId: string; version: number; plan: z.infer<typeof directionPlanSchema>; expectedRevision: number }
  | { action: 'restore'; jobId: string; expectedRevision: number; fingerprint: string }
  | { action: 'compile'; jobId: string }
  | { action: 'revise'; jobId: string; version: number; beatId: string; prompt: string }

export function directionEndpoint(scriptId: string, sceneId: string, episodeId?: string) {
  const params = new URLSearchParams({ scriptId, sceneId })
  if (episodeId) params.set('episodeId', episodeId)
  return `/api/scene-direction?${params}`
}

export async function loadDirection(url: string, signal: AbortSignal) {
  return stateSchema.parse(await apiRequest<unknown>(url, { signal }))
}

export async function directionAction(url: string, action: Action, signal: AbortSignal) {
  const response = await apiRequest<unknown>(url, { method: 'POST', body: JSON.stringify(action), signal })
  if (action.action === 'compile') return { kind: 'compiled' as const, generation: previsGenerationSchema.parse(response) }
  if (action.action === 'approve' || action.action === 'restore') {
    return { kind: 'approval' as const, ...z.object({ job: directionJobSchema, approvedId: z.string().nullable(), revision: z.number() }).parse(response) }
  }
  return { kind: 'job' as const, ...z.object({ job: directionJobSchema }).parse(response) }
}
