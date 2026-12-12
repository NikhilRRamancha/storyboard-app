import { z } from 'zod'

const vectorSchema = z.tuple([z.number().min(-100).max(100), z.number().min(-100).max(100), z.number().min(-100).max(100)])
const timeSchema = z.number().min(0).max(7200)
export const actorFrameSchema = z.object({
  time: timeSchema,
  position: vectorSchema,
  rotation: z.number().min(-100 * Math.PI).max(100 * Math.PI),
  pose: z.enum(['stand', 'walk', 'sit']),
})
export const cameraFrameSchema = z.object({
  time: timeSchema,
  position: vectorSchema,
  target: vectorSchema,
  focalLength: z.number().min(12).max(200),
}).refine((frame) => frame.position.some((value, index) => Math.abs(value - frame.target[index]) > 0.0001), 'Camera position and look-at target must differ.')
const orderedFrames = (frames: { time: number }[]) => frames.every((frame, index) => index === 0 || frame.time > frames[index - 1].time)
export const previsActorSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(300),
  kind: z.enum(['cast', 'box', 'table', 'chair']),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  keyframes: z.array(actorFrameSchema).min(1).max(500).refine(orderedFrames, 'Keyframes must be ordered and unique.'),
})
export const previsDocumentSchema = z.object({
  version: z.literal(1),
  duration: z.number().min(1).max(7200),
  aspect: z.number().min(0.4).max(3),
  actors: z.array(previsActorSchema).max(100),
  camera: z.array(cameraFrameSchema).min(1).max(500).refine(orderedFrames, 'Camera keyframes must be ordered and unique.'),
}).refine((data) => new Set(data.actors.map((actor) => actor.id)).size === data.actors.length, 'Object IDs must be unique.')
  .refine((data) => [...data.camera, ...data.actors.flatMap((actor) => actor.keyframes)].every((frame) => frame.time <= data.duration), 'Keyframes cannot exceed the scene duration.')

export const previsSceneSchema = z.object({
  id: z.string().min(1).max(200),
  title: z.string().min(1).max(300),
  location: z.string().max(1000),
  action: z.string().max(50000),
  shot: z.string().max(1000).optional(),
  emotion: z.string().max(1000).optional(),
  locationDescription: z.string().max(10000).optional(),
  setting: z.string().max(60).optional(),
  timeOfDay: z.string().max(100).optional(),
  transitionIn: z.string().max(300).optional(),
  transitionOut: z.string().max(300).optional(),
  elements: z.array(z.object({ type: z.enum(['subheader', 'shot', 'intercut']), text: z.string().max(300) })).max(200).optional(),
  actions: z.array(z.object({ afterCueId: z.string().nullable(), text: z.string().max(5000) })).max(200).optional(),
  duration: z.number().min(1).max(7200),
  cameraLabel: z.string().max(300),
  lensLabel: z.string().max(300),
  focalLength: z.number().min(12).max(200),
  aspect: z.number().min(0.4).max(3),
  cast: z.array(z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(300) })).max(100),
  props: z.array(z.string().min(1).max(300)).max(100),
  dialogue: z.array(z.object({
    id: z.string().min(1).max(200),
    speaker: z.string().max(300),
    line: z.string().max(10000),
    delivery: z.string().max(10000).optional(),
    extension: z.string().max(40).optional(),
    overlapGroupId: z.string().max(200).nullable().optional(),
    overlapStart: z.number().int().min(0).max(10000).nullable().optional(),
    time: timeSchema,
  })).max(1000),
})

export const previsGenerationSchema = z.object({
  document: previsDocumentSchema,
  notes: z.array(z.string().min(1).max(1000)).max(12),
})

export const maxPrevisVideoBytes = 250 * 1024 * 1024
export const savedPrevisSchema = z.object({
  version: z.literal(1), document: previsDocumentSchema,
  notes: z.array(z.string().max(1000)).max(12),
  savedAt: z.string().datetime(),
  video: z.object({
    key: z.string().min(1).max(1000), size: z.number().int().min(1).max(maxPrevisVideoBytes),
    duration: z.number().min(1).max(7200), createdAt: z.string().datetime(),
  }).optional(),
})
export const savedPrevisResponseSchema = z.object({
  kind: z.literal('saved'), preview: savedPrevisSchema,
  etag: z.string().min(1).max(200), videoUrl: z.string().url().optional(),
})
const etagSchema = z.string().min(1).max(200)
export const previsOperationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save'), document: previsDocumentSchema,
    notes: z.array(z.string().max(1000)).max(12), expectedETag: etagSchema.nullable(),
  }),
  z.object({
    action: z.literal('upload'), expectedETag: etagSchema,
    size: z.number().int().min(1).max(maxPrevisVideoBytes), duration: z.number().min(1).max(7200),
  }),
  z.object({
    action: z.literal('complete'), expectedETag: etagSchema, key: z.string().min(1).max(1000),
    size: z.number().int().min(1).max(maxPrevisVideoBytes), duration: z.number().min(1).max(7200),
  }),
])
export const previsOperationResultSchema = z.union([
  savedPrevisResponseSchema,
  z.object({ kind: z.literal('upload'), key: z.string().min(1).max(1000), url: z.string().url() }),
])

export const previsMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('previs:ready'), version: z.literal(1) }),
  z.object({
    type: z.literal('previs:load'), version: z.literal(1), sessionId: z.string().uuid(),
    storageScope: z.string().min(1).max(1000), scene: previsSceneSchema,
    initialDocument: previsDocumentSchema.optional(), notes: z.array(z.string().max(1000)).max(12).optional(),
    saved: savedPrevisResponseSchema.optional(), cloudError: z.string().max(2000).optional(),
  }),
  z.object({ type: z.literal('previs:loaded'), version: z.literal(1), sessionId: z.string().uuid(), sceneId: z.string().min(1).max(200) }),
  z.object({ type: z.literal('previs:error'), version: z.literal(1), sessionId: z.string().uuid(), message: z.string().max(1000) }),
  z.object({ type: z.literal('previs:close'), version: z.literal(1), sessionId: z.string().uuid() }),
  z.object({ type: z.literal('previs:state'), version: z.literal(1), sessionId: z.string().uuid(), dirty: z.boolean(), busy: z.boolean() }),
  z.object({
    type: z.literal('previs:request'), version: z.literal(1), sessionId: z.string().uuid(),
    requestId: z.string().uuid(), operation: previsOperationSchema,
  }),
  z.object({
    type: z.literal('previs:response'), version: z.literal(1), sessionId: z.string().uuid(),
    requestId: z.string().uuid(), result: previsOperationResultSchema,
  }),
  z.object({
    type: z.literal('previs:request-error'), version: z.literal(1), sessionId: z.string().uuid(),
    requestId: z.string().uuid(), message: z.string().max(2000),
  }),
])

export type Vector3 = z.infer<typeof vectorSchema>
export type ActorFrame = z.infer<typeof actorFrameSchema>
export type CameraFrame = z.infer<typeof cameraFrameSchema>
export type PrevisActor = z.infer<typeof previsActorSchema>
export type PrevisDocument = z.infer<typeof previsDocumentSchema>
export type PrevisScene = z.infer<typeof previsSceneSchema>
export type PrevisMessage = z.infer<typeof previsMessageSchema>
export type PrevisGeneration = z.infer<typeof previsGenerationSchema>
export type SavedPrevis = z.infer<typeof savedPrevisSchema>
export type SavedPrevisResponse = z.infer<typeof savedPrevisResponseSchema>
export type PrevisOperation = z.infer<typeof previsOperationSchema>
export type PrevisOperationResult = z.infer<typeof previsOperationResultSchema>

export const previsColors = ['#dbb878', '#79a8bd', '#b296c7', '#81b99d', '#d68f85', '#8ea0d4']

export function createPrevisDocument(scene: PrevisScene): PrevisDocument {
  return {
    version: 1, duration: scene.duration, aspect: scene.aspect,
    actors: [
      ...scene.cast.map((character, index): PrevisActor => ({
        id: character.id, name: character.name, kind: 'cast', color: previsColors[index % previsColors.length],
        keyframes: [{ time: 0, position: [(index % 5 - (Math.min(scene.cast.length, 5) - 1) / 2) * 1.8, 0, 0 - Math.floor(index / 5) * 2], rotation: 0, pose: 'stand' }],
      })),
      ...scene.props.slice(0, Math.max(0, 100 - scene.cast.length)).map((name, index): PrevisActor => ({
        id: `prop-${index}`, name, kind: 'box', color: '#8d929e',
        keyframes: [{ time: 0, position: [index % 5 * 1.5 - 3, 0, -4 - Math.floor(index / 5) * 1.5], rotation: 0, pose: 'stand' }],
      })),
    ],
    camera: [{ time: 0, position: [0, 2.5, 8], target: [0, 1.2, 0], focalLength: scene.focalLength }],
  }
}

function framePair<T extends { time: number }>(frames: T[], time: number): [T, T, number] {
  const nextIndex = frames.findIndex((frame) => frame.time > time)
  if (nextIndex === 0) return [frames[0], frames[0], 0]
  if (nextIndex === -1) return [frames[frames.length - 1], frames[frames.length - 1], 0]
  const left = frames[nextIndex - 1]
  const right = frames[nextIndex]
  return [left, right, (time - left.time) / (right.time - left.time)]
}

function interpolateVector(left: Vector3, right: Vector3, progress: number): Vector3 {
  return [left[0] + (right[0] - left[0]) * progress, left[1] + (right[1] - left[1]) * progress, left[2] + (right[2] - left[2]) * progress]
}

export function sampleActor(frames: ActorFrame[], time: number): ActorFrame {
  const [left, right, progress] = framePair(frames, time)
  const rotationDelta = Math.atan2(Math.sin(right.rotation - left.rotation), Math.cos(right.rotation - left.rotation))
  return { time, position: interpolateVector(left.position, right.position, progress), rotation: left.rotation + rotationDelta * progress, pose: left.pose }
}

export function sampleCamera(frames: CameraFrame[], time: number): CameraFrame {
  const [left, right, progress] = framePair(frames, time)
  return {
    time, position: interpolateVector(left.position, right.position, progress),
    target: interpolateVector(left.target, right.target, progress),
    focalLength: left.focalLength + (right.focalLength - left.focalLength) * progress,
  }
}

export function upsertFrame<T extends { time: number }>(frames: T[], frame: T): T[] {
  return [...frames.filter((item) => Math.abs(item.time - frame.time) > 0.001), frame].sort((left, right) => left.time - right.time)
}

export function previewFov(focalLength: number, aspect: number) {
  return 2 * Math.atan(36 / aspect / (2 * focalLength)) * 180 / Math.PI
}

export function previsStorageKey(scope: string) {
  return `storyboard-previs:v1:${scope}`
}

export function loadPrevisDraft(storage: Pick<Storage, 'getItem'>, scope: string) {
  const saved = storage.getItem(previsStorageKey(scope))
  return saved === null ? null : previsDocumentSchema.parse(JSON.parse(saved))
}

export function savePrevisDraft(storage: Pick<Storage, 'setItem'>, scope: string, draft: PrevisDocument) {
  storage.setItem(previsStorageKey(scope), JSON.stringify(previsDocumentSchema.parse(draft)))
}
