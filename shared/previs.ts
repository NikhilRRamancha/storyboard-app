import { z } from 'zod'
import { previsShapeDefinitionSchema, previsShapeDraftSchema, previsShapeWriteSchema } from './previs-shapes.js'
import { visualBlueprintSchema } from './visual-blueprint.js'

const vectorSchema = z.tuple([z.number().min(-100).max(100), z.number().min(-100).max(100), z.number().min(-100).max(100)])
const timeSchema = z.number().min(0).max(7200)
export const previsRunLean = 0.12
export const actorFrameSchema = z.object({
  time: timeSchema,
  position: vectorSchema,
  rotation: z.number().min(-100 * Math.PI).max(100 * Math.PI),
  pose: z.enum(['stand', 'walk', 'run', 'sit']),
})
export const cameraFrameSchema = z.object({
  time: timeSchema,
  position: vectorSchema,
  target: vectorSchema,
  focalLength: z.number().min(12).max(200),
  focusDistance: z.number().min(0.21).max(500).optional(),
  aperture: z.number().min(0.7).max(64).optional(),
  roll: z.number().min(-100 * Math.PI).max(100 * Math.PI).optional(),
}).refine((frame) => frame.position.some((value, index) => Math.abs(value - frame.target[index]) > 0.0001), 'Camera position and look-at target must differ.')
const orderedFrames = (frames: { time: number }[]) => frames.every((frame, index) => index === 0 || frame.time > frames[index - 1].time)
const cameraTrackSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(300),
  keyframes: z.array(cameraFrameSchema).min(1).max(500).refine(orderedFrames, 'Keyframes must be ordered and unique.'),
})
export const previsActorSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(300),
  kind: z.enum(['cast', 'box', 'table', 'chair', 'sphere', 'cylinder', 'cone', 'custom']),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  scale: z.tuple([z.number().min(0.1).max(100), z.number().min(0.1).max(100), z.number().min(0.1).max(100)]).default([1, 1, 1]),
  customShape: previsShapeDefinitionSchema.optional(),
  keyframes: z.array(actorFrameSchema).min(1).max(500).refine(orderedFrames, 'Keyframes must be ordered and unique.'),
}).refine((actor) => actor.kind === 'custom' ? Boolean(actor.customShape) : actor.customShape === undefined, 'Custom scene objects must include exactly one shape definition.')
const environmentReferenceSchema = z.string().max(800_000)
  .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/, 'Environment reference must be a compressed JPEG image.')
export const previsShotSchema = z.object({
  id: z.string().min(1).max(200),
  cameraId: z.string().min(1).max(200),
  start: timeSchema,
  end: timeSchema,
  description: z.string().max(1000),
}).refine((shot) => shot.end > shot.start, 'A shot must end after it starts.')
const multiCameraDocumentSchema = z.object({
  version: z.literal(2),
  duration: z.number().min(1).max(7200),
  aspect: z.number().min(0.4).max(3),
  actors: z.array(previsActorSchema).max(100),
  cameras: z.array(cameraTrackSchema).min(1).max(20),
  activeCameraId: z.string().min(1).max(200),
  environmentReference: environmentReferenceSchema.optional(),
  direction: z.object({
    jobId: z.string().uuid(),
    sourceFingerprint: z.string().length(64),
    revision: z.number().int().positive(),
    diverged: z.boolean(),
    lockedShotIds: z.array(z.string().min(1).max(200)).max(500),
    shotLinks: z.array(z.object({ shotId: z.string().min(1).max(200), beatIds: z.array(z.string().min(1).max(200)).min(1).max(50) })).max(20),
  }).optional(),
})
export const currentPrevisDocumentSchema = multiCameraDocumentSchema.extend({
  version: z.literal(3),
  shots: z.array(previsShotSchema).min(1).max(500),
}).refine((data) => new Set(data.actors.map((actor) => actor.id)).size === data.actors.length, 'Object IDs must be unique.')
  .refine((data) => new Set(data.cameras.map((camera) => camera.id)).size === data.cameras.length, 'Camera IDs must be unique.')
  .refine((data) => data.cameras.some((camera) => camera.id === data.activeCameraId), 'The active camera must exist.')
  .refine((data) => [...data.cameras.flatMap((camera) => camera.keyframes), ...data.actors.flatMap((actor) => actor.keyframes)].every((frame) => frame.time <= data.duration), 'Keyframes cannot exceed the scene duration.')
  .refine((data) => new Set(data.shots.map((shot) => shot.id)).size === data.shots.length, 'Shot IDs must be unique.')
  .refine((data) => data.shots.every((shot) => data.cameras.some((camera) => camera.id === shot.cameraId)), 'Every shot must reference an existing camera.')
  .refine((data) => data.shots[0]?.start === 0 && data.shots[data.shots.length - 1]?.end === data.duration
    && data.shots.every((shot, index) => index === 0 || shot.start === data.shots[index - 1].end),
  'Shots must cover the scene in order without gaps or overlaps.')
const legacyPrevisDocumentSchema = z.object({
  version: z.literal(1),
  duration: z.number().min(1).max(7200),
  aspect: z.number().min(0.4).max(3),
  actors: z.array(previsActorSchema).max(100),
  camera: z.array(cameraFrameSchema).min(1).max(500).refine(orderedFrames, 'Camera keyframes must be ordered and unique.'),
}).refine((data) => new Set(data.actors.map((actor) => actor.id)).size === data.actors.length, 'Object IDs must be unique.')
  .refine((data) => [...data.camera, ...data.actors.flatMap((actor) => actor.keyframes)].every((frame) => frame.time <= data.duration), 'Keyframes cannot exceed the scene duration.')
export const previsDocumentSchema = z.union([currentPrevisDocumentSchema, multiCameraDocumentSchema, legacyPrevisDocumentSchema])
  .transform((document): z.input<typeof currentPrevisDocumentSchema> => {
    if (document.version === 3) return document
    const migrated = document.version === 1 ? {
      duration: document.duration, aspect: document.aspect, actors: document.actors,
      cameras: [{ id: 'camera-1', name: 'Camera 1', keyframes: document.camera }], activeCameraId: 'camera-1',
    } : document
    return {
      ...migrated, version: 3 as const,
      shots: [{ id: 'shot-1', cameraId: migrated.activeCameraId, start: 0, end: migrated.duration, description: '' }],
    }
  }).pipe(currentPrevisDocumentSchema)

export const previsSceneSchema = z.object({
  id: z.string().min(1).max(200),
  title: z.string().min(1).max(300),
  location: z.string().max(1000),
  action: z.string().max(50000),
  shot: z.string().max(1000).optional(),
  emotion: z.string().max(1000).optional(),
  locationDescription: z.string().max(10000).optional(),
  visualBlueprint: visualBlueprintSchema.partial().optional(),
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
  cast: z.array(z.object({
    id: z.string().min(1).max(200), name: z.string().min(1).max(300),
    description: z.string().max(10000).optional(), appearance: z.string().max(10000).optional(),
  })).max(100),
  props: z.array(z.string().min(1).max(300)).max(100),
  dialogue: z.array(z.object({
    id: z.string().min(1).max(200),
    speaker: z.string().max(300),
    characterId: z.string().min(1).max(200).optional(),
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
const aiHistoryMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(3000),
})
export const previsAiEditRequestSchema = z.object({
  action: z.literal('ai-edit'),
  document: previsDocumentSchema,
  prompt: z.string().trim().min(1).max(3000),
  history: z.array(aiHistoryMessageSchema).max(12),
  playheadTime: timeSchema,
  referenceImage: environmentReferenceSchema.optional(),
  interval: z.object({ start: timeSchema, end: timeSchema })
    .refine((value) => value.end > value.start, 'Choose a positive edit interval.').optional(),
})
export const previsAiShapeEditRequestSchema = z.object({
  action: z.literal('ai-shape-edit'),
  draft: previsShapeDraftSchema.safeExtend({ name: z.string().trim().max(120) }),
  prompt: z.string().trim().min(1).max(3000),
  history: z.array(aiHistoryMessageSchema).max(12),
})
export const previsAiShapeEditResultSchema = z.object({
  kind: z.literal('ai-shape-edit'),
  shape: previsShapeDraftSchema,
  reply: z.string().trim().min(1).max(3000),
})
const previsShapeSaveOperationSchema = z.object({
  action: z.literal('save-shape'),
  shape: previsShapeWriteSchema,
})
export const previsRequestOperationSchema = z.union([
  previsOperationSchema,
  previsAiEditRequestSchema,
  previsAiShapeEditRequestSchema,
  z.object({
    action: z.literal('propose-direction'), jobId: z.string().uuid(), version: z.number().int().positive(),
    beatId: z.string().min(1).max(200), prompt: z.string().trim().min(1).max(3000),
  }),
  z.object({ action: z.literal('list-shapes') }),
  previsShapeSaveOperationSchema,
  z.object({ action: z.literal('delete-shape'), id: z.string().uuid() }),
])
export const previsOperationResultSchema = z.union([
  savedPrevisResponseSchema,
  z.object({ kind: z.literal('upload'), key: z.string().min(1).max(1000), url: z.string().url() }),
  z.object({ kind: z.literal('ai-edit'), document: previsDocumentSchema, reply: z.string().min(1).max(3000) }),
  previsAiShapeEditResultSchema,
  z.object({ kind: z.literal('direction-proposed'), jobId: z.string().uuid() }),
  z.object({ kind: z.literal('shape-library'), shapes: z.array(previsShapeDefinitionSchema).max(500) }),
  z.object({ kind: z.literal('shape-saved'), shape: previsShapeDefinitionSchema }),
  z.object({ kind: z.literal('shape-deleted'), id: z.string().uuid() }),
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
    requestId: z.string().uuid(), operation: previsRequestOperationSchema,
  }),
  z.object({
    type: z.literal('previs:cancel-request'), version: z.literal(1), sessionId: z.string().uuid(),
    requestId: z.string().uuid(),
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
export type CameraTrack = z.infer<typeof cameraTrackSchema>
export type PrevisShot = z.infer<typeof previsShotSchema>
export type PrevisActor = z.infer<typeof previsActorSchema>
export type PrevisDocument = z.infer<typeof previsDocumentSchema>
export type PrevisScene = z.infer<typeof previsSceneSchema>
export type PrevisMessage = z.infer<typeof previsMessageSchema>
export type PrevisGeneration = z.infer<typeof previsGenerationSchema>
export type SavedPrevis = z.infer<typeof savedPrevisSchema>
export type SavedPrevisResponse = z.infer<typeof savedPrevisResponseSchema>
export type PrevisOperation = z.infer<typeof previsOperationSchema>
export type PrevisAiEditRequest = z.infer<typeof previsAiEditRequestSchema>
export type PrevisAiShapeEditRequest = z.infer<typeof previsAiShapeEditRequestSchema>
export type PrevisAiShapeEditResult = z.infer<typeof previsAiShapeEditResultSchema>
export type PrevisRequestOperation = z.infer<typeof previsRequestOperationSchema>
export type PrevisOperationResult = z.infer<typeof previsOperationResultSchema>

export const previsColors = ['#dbb878', '#79a8bd', '#b296c7', '#81b99d', '#d68f85', '#8ea0d4']
export const previsCameraMovements = [
  { id: 'static', label: 'Static' },
  { id: 'dolly-in', label: 'Dolly in' },
  { id: 'dolly-out', label: 'Dolly out' },
  { id: 'pan-left', label: 'Pan left' },
  { id: 'pan-right', label: 'Pan right' },
  { id: 'track-left', label: 'Track left' },
  { id: 'track-right', label: 'Track right' },
] as const
export type PrevisCameraMovement = typeof previsCameraMovements[number]['id']

export function createPrevisDocument(scene: PrevisScene): PrevisDocument {
  const camera: CameraTrack = {
    id: 'camera-1', name: scene.cameraLabel || 'Camera 1',
    keyframes: [{ time: 0, position: [0, 2.5, 8], target: [0, 1.2, 0], focalLength: scene.focalLength, focusDistance: 8, aperture: 2.8, roll: 0 }],
  }
  return {
    version: 3, duration: scene.duration, aspect: scene.aspect, cameras: [camera], activeCameraId: camera.id,
    shots: [{ id: 'shot-1', cameraId: camera.id, start: 0, end: scene.duration, description: '' }],
    actors: [
      ...scene.cast.map((character, index): PrevisActor => ({
        id: character.id, name: character.name, kind: 'cast', color: previsColors[index % previsColors.length],
        scale: [1, 1, 1],
        keyframes: [{ time: 0, position: [(index % 5 - (Math.min(scene.cast.length, 5) - 1) / 2) * 1.8, 0, 0 - Math.floor(index / 5) * 2], rotation: 0, pose: 'stand' }],
      })),
      ...scene.props.slice(0, Math.max(0, 100 - scene.cast.length)).map((name, index): PrevisActor => ({
        id: `prop-${index}`, name, kind: 'box', color: '#8d929e', scale: [1, 1, 1],
        keyframes: [{ time: 0, position: [index % 5 * 1.5 - 3, 0, -4 - Math.floor(index / 5) * 1.5], rotation: 0, pose: 'stand' }],
      })),
    ],
  }
}

export function shotAtTime(document: PrevisDocument, time: number): PrevisShot {
  return document.shots.find((shot) => time < shot.end) ?? document.shots[document.shots.length - 1]
}

export function programCameraAtTime(document: PrevisDocument, time: number): CameraTrack {
  const shot = shotAtTime(document, time)
  const camera = document.cameras.find((item) => item.id === shot.cameraId)
  if (!camera) throw new Error('The shot references a missing camera.')
  return camera
}

export function splitPrevisShot(document: PrevisDocument, time: number, id: string): PrevisDocument {
  const shot = shotAtTime(document, time)
  if (time <= shot.start || time >= shot.end) throw new Error('Place the playhead inside a shot, not on an existing cut.')
  return previsDocumentSchema.parse({
    ...document,
    shots: document.shots.flatMap((item) => item.id === shot.id ? [
      { ...item, end: time },
      { id, cameraId: document.activeCameraId, start: time, end: item.end, description: '' },
    ] : [item]),
  })
}

export function movePrevisCut(document: PrevisDocument, shotId: string, time: number): PrevisDocument {
  const index = document.shots.findIndex((shot) => shot.id === shotId)
  if (index <= 0) throw new Error('Only cuts between existing shots can move.')
  if (!Number.isFinite(time) || time <= document.shots[index - 1].start || time >= document.shots[index].end) {
    throw new Error('Keep the cut after the preceding shot starts and before this shot ends.')
  }
  return previsDocumentSchema.parse({
    ...document,
    shots: document.shots.map((shot, shotIndex) => shotIndex === index
      ? { ...shot, start: time } : shotIndex === index - 1 ? { ...shot, end: time } : shot),
  })
}

export function removePrevisShot(document: PrevisDocument, shotId: string): PrevisDocument {
  const index = document.shots.findIndex((shot) => shot.id === shotId)
  if (index < 0 || document.shots.length === 1) throw new Error('The scene must retain at least one shot.')
  const removed = document.shots[index]
  return previsDocumentSchema.parse({
    ...document,
    shots: document.shots.filter((shot) => shot.id !== shotId).map((shot, remainingIndex) => {
      if (index === 0 && remainingIndex === 0) return { ...shot, start: 0 }
      if (remainingIndex === index - 1) return { ...shot, end: removed.end }
      return shot
    }),
  })
}

export function cameraMovementFrames(
  movement: PrevisCameraMovement, frame: CameraFrame, startTime: number, duration: number,
): CameraFrame[] {
  const start = { ...frame, time: startTime }
  if (startTime >= duration) return [start]
  if (movement === 'static') return [start, { ...start, time: duration }]
  const direction: Vector3 = [
    frame.target[0] - frame.position[0],
    frame.target[1] - frame.position[1],
    frame.target[2] - frame.position[2],
  ]
  let position = frame.position
  let target = frame.target
  if (movement === 'dolly-in' || movement === 'dolly-out') {
    const scale = movement === 'dolly-in' ? 0.65 : 1.5
    position = [
      frame.target[0] - direction[0] * scale,
      frame.target[1] - direction[1] * scale,
      frame.target[2] - direction[2] * scale,
    ]
  } else if (movement === 'pan-left' || movement === 'pan-right') {
    const angle = movement === 'pan-left' ? -Math.PI / 6 : Math.PI / 6
    target = [
      frame.position[0] + direction[0] * Math.cos(angle) - direction[2] * Math.sin(angle),
      frame.position[1] + direction[1],
      frame.position[2] + direction[0] * Math.sin(angle) + direction[2] * Math.cos(angle),
    ]
  } else {
    const offset = movement === 'track-left' ? -3 : 3
    position = [frame.position[0] + offset, frame.position[1], frame.position[2]]
    target = [frame.target[0] + offset, frame.target[1], frame.target[2]]
  }
  return [start, { ...frame, time: duration, position, target }]
}

export function cameraMovementInterval(
  camera: CameraTrack, movement: PrevisCameraMovement, start: number, end: number,
): CameraTrack {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > 7200) {
    throw new Error('Camera movement must end after the playhead and within the scene.')
  }
  return {
    ...camera,
    keyframes: [
      ...camera.keyframes.filter((frame) => frame.time < start),
      ...cameraMovementFrames(movement, sampleCamera(camera.keyframes, start), start, end),
      ...camera.keyframes.filter((frame) => frame.time > end),
    ],
  }
}

export function orientActorFrameAlongPath(frames: ActorFrame[], frame: ActorFrame): ActorFrame {
  const path = upsertFrame(frames, frame)
  const index = path.findIndex((point) => point.time === frame.time)
  const next = path[index + 1]
  const previous = path[index - 1]
  const from = previous?.position
  const to = next?.position
  const direction = to
    ? to.map((value, axis) => value - frame.position[axis]) as Vector3
    : from ? frame.position.map((value, axis) => value - from[axis]) as Vector3 : null
  if (!direction || Math.hypot(direction[0], direction[2]) < 0.0001) return frame
  return { ...frame, rotation: Math.atan2(direction[0], direction[2]) }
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
  const leftOptics = cameraOptics(left)
  const rightOptics = cameraOptics(right)
  const rollDelta = Math.atan2(Math.sin((right.roll ?? 0) - (left.roll ?? 0)), Math.cos((right.roll ?? 0) - (left.roll ?? 0)))
  return {
    time, position: interpolateVector(left.position, right.position, progress),
    target: interpolateVector(left.target, right.target, progress),
    focalLength: left.focalLength + (right.focalLength - left.focalLength) * progress,
    ...(left.focusDistance !== undefined || right.focusDistance !== undefined ? {
      focusDistance: leftOptics.focusDistance + (rightOptics.focusDistance - leftOptics.focusDistance) * progress,
    } : {}),
    ...(left.aperture !== undefined || right.aperture !== undefined ? {
      aperture: leftOptics.aperture + (rightOptics.aperture - leftOptics.aperture) * progress,
    } : {}),
    ...(left.roll !== undefined || right.roll !== undefined ? { roll: (left.roll ?? 0) + rollDelta * progress } : {}),
  }
}

export function upsertFrame<T extends { time: number }>(frames: T[], frame: T): T[] {
  return [...frames.filter((item) => Math.abs(item.time - frame.time) > 0.001), frame].sort((left, right) => left.time - right.time)
}

export function previewFov(focalLength: number, aspect: number) {
  return 2 * Math.atan(36 / aspect / (2 * focalLength)) * 180 / Math.PI
}

export function cameraOptics(frame: CameraFrame) {
  return {
    focusDistance: frame.focusDistance ?? Math.max(0.21, Math.hypot(...frame.target.map((value, axis) => value - frame.position[axis]))),
    aperture: frame.aperture ?? 2.8,
  }
}

export function cameraRotation(frame: CameraFrame): Vector3 {
  const [x, y, z] = frame.target.map((value, axis) => value - frame.position[axis])
  const roll = frame.roll ?? 0
  return [Math.atan2(y, Math.hypot(x, z)), Math.atan2(-x, -z), Math.atan2(Math.sin(roll), Math.cos(roll))]
}

export function rotatePrevisCamera(frame: CameraFrame, rotation: Vector3): CameraFrame {
  const distance = Math.hypot(...frame.target.map((value, axis) => value - frame.position[axis]))
  const [pitch, yaw, roll] = rotation
  return {
    ...frame, roll,
    target: [
      frame.position[0] - Math.sin(yaw) * Math.cos(pitch) * distance,
      frame.position[1] + Math.sin(pitch) * distance,
      frame.position[2] - Math.cos(yaw) * Math.cos(pitch) * distance,
    ],
  }
}

export function translatePrevisCamera(frame: CameraFrame, position: Vector3): CameraFrame {
  return {
    ...frame, position,
    target: [
      frame.target[0] + position[0] - frame.position[0],
      frame.target[1] + position[1] - frame.position[1],
      frame.target[2] + position[2] - frame.position[2],
    ],
  }
}

export function previewDepthOfField(frame: CameraFrame) {
  const { focusDistance, aperture } = cameraOptics(frame)
  const focal = frame.focalLength / 1000
  const circleOfConfusion = 0.00003
  const hyperfocal = focal * focal / (aperture * circleOfConfusion) + focal
  const numerator = (hyperfocal - focal) * focusDistance
  return {
    near: numerator / (hyperfocal + focusDistance - 2 * focal),
    far: focusDistance >= hyperfocal ? null : numerator / (hyperfocal - focusDistance),
    hyperfocal,
  }
}

export function previewBlurParameters(frame: CameraFrame) {
  const { focusDistance, aperture } = cameraOptics(frame)
  const focal = frame.focalLength / 1000
  return {
    focusDistance,
    // Thin-lens blur radius normalized to the 36mm sensor width; the shader supplies |depth - focus| / depth.
    blurScale: focal * focal / (aperture * (focusDistance - focal) * 2 * 0.036),
  }
}

export function previewFrustum(frame: CameraFrame, aspect: number, distance = cameraOptics(frame).focusDistance) {
  const height = 2 * distance * Math.tan(previewFov(frame.focalLength, aspect) * Math.PI / 360)
  return { distance, width: height * aspect, height }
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
