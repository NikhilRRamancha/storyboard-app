import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  currentPrevisDocumentSchema, orientActorFrameAlongPath, previewFov, sampleActor, sampleCamera, shotAtTime, splitPrevisShot,
  type ActorFrame, type PrevisDocument, type Vector3,
} from '../../shared/previs.js'
import { AiError } from './ai-config.js'

export const stairTraversalSchema = z.object({
  actorId: z.string().min(1).max(200),
  stairsId: z.string().min(1).max(200),
  cameraId: z.string().min(1).max(200),
  start: z.number().min(0).max(7200),
  end: z.number().min(0).max(7200),
  gait: z.enum(['walk', 'run']),
  direction: z.literal('up'),
  cameraStyle: z.literal('low-rear-follow'),
})

export function planStairTraversal(current: PrevisDocument, motion: z.infer<typeof stairTraversalSchema>): PrevisDocument {
  const { start, end } = motion
  if (end <= start || end > current.duration) {
    throw new AiError('The stair action must end after it starts and within the scene duration.', 422)
  }
  const actor = current.actors.find((item) => item.id === motion.actorId && item.kind === 'cast')
  const stairs = current.actors.find((item) => item.id === motion.stairsId && item.kind === 'custom')
  const camera = current.cameras.find((item) => item.id === motion.cameraId)
  if (!actor || !stairs?.customShape || !camera) {
    throw new AiError('Choose an existing character, a placed custom staircase, and an existing camera for the stair action.', 422)
  }
  const surface = sampleActor(stairs.keyframes, start)
  const surfaceFrames = [sampleActor(stairs.keyframes, end), ...stairs.keyframes.filter((frame) => frame.time > start && frame.time < end)]
  if (surfaceFrames.some((frame) => frame.position.some((value, axis) => Math.abs(value - surface.position[axis]) > 0.0001)
    || Math.abs(frame.rotation - surface.rotation) > 0.0001)) {
    throw new AiError('Keep the staircase stationary during the stair action.', 422)
  }
  const treads = stairs.customShape.parts.filter((part) => part.kind === 'box'
    && Math.abs(Math.sin(part.rotation)) < 0.0001
    && part.scale[1] <= Math.min(part.scale[0], part.scale[2]) * 0.5)
    .map((part): Vector3 => [part.position[0], part.position[1] + 0.4 * part.scale[1], part.position[2]])
    .sort((left, right) => left[1] - right[1])
  if (treads.length < 3 || treads.some((point, index) => index > 0
    && (point[1] - treads[index - 1][1] < 0.0001
      || Math.hypot(point[0] - treads[index - 1][0], point[2] - treads[index - 1][2]) < 0.0001))) {
    throw new AiError('The staircase needs at least three distinct, rising horizontal box treads. Review its shape before planning the climb.', 422)
  }
  const points = treads.map((point): Vector3 => {
    const [x, y, z] = point.map((value, axis) => value * stairs.scale[axis])
    return [
      surface.position[0] + x * Math.cos(surface.rotation) + z * Math.sin(surface.rotation),
      surface.position[1] + y,
      surface.position[2] - x * Math.sin(surface.rotation) + z * Math.cos(surface.rotation),
    ]
  })
  const initial = sampleActor(actor.keyframes, start)
  if (Math.hypot(...initial.position.map((value, axis) => value - points[0][axis])) > 0.0001) {
    points.unshift(initial.position)
  }
  const distances = points.map((point, index) => index === 0 ? 0
    : Math.hypot(...point.map((value, axis) => value - points[index - 1][axis])))
  const total = distances.reduce((sum, distance) => sum + distance, 0)
  let traveled = 0
  const frames: ActorFrame[] = points.map((position, index) => {
    traveled += distances[index]
    return {
      time: index === points.length - 1 ? end : start + (end - start) * traveled / total,
      position, rotation: initial.rotation,
      pose: index === points.length - 1 ? 'stand' : motion.gait,
    }
  })
  if (frames.some((frame, index) => index > 0 && frame.time - frames[index - 1].time <= 0.001)) {
    throw new AiError('Allow more time for the stair action so its waypoints remain distinct.', 422)
  }
  const actorFrames = frames.map((frame) => orientActorFrameAlongPath(frames, frame))
  const initialCamera = sampleCamera(camera.keyframes, start)
  const focalLength = initialCamera.focalLength
  const distance = Math.max(
    1.3 * Math.max(actor.scale[0], actor.scale[2]),
    1.4 * actor.scale[1] / Math.tan(previewFov(focalLength, current.aspect) * Math.PI / 360),
  )
  const cameraFrames = actorFrames.map((frame) => ({
    ...initialCamera, time: frame.time,
    position: [
      frame.position[0] - Math.sin(frame.rotation) * distance,
      frame.position[1] + 0.45 * actor.scale[1],
      frame.position[2] - Math.cos(frame.rotation) * distance,
    ],
    target: [frame.position[0], frame.position[1] + 1.15 * actor.scale[1], frame.position[2]],
  }))
  const parsed = currentPrevisDocumentSchema.safeParse({
    ...current,
    activeCameraId: camera.id,
    actors: current.actors.map((item) => item.id === actor.id ? {
      ...item, keyframes: [
        ...item.keyframes.filter((frame) => frame.time < start),
        ...actorFrames,
        ...item.keyframes.filter((frame) => frame.time > end),
      ],
    } : item),
    cameras: current.cameras.map((item) => item.id === camera.id ? {
      ...item, keyframes: [
        ...item.keyframes.filter((frame) => frame.time < start),
        ...cameraFrames,
        ...item.keyframes.filter((frame) => frame.time > end),
      ],
    } : item),
  })
  if (!parsed.success) {
    throw new AiError(`The stair action cannot fit the scene bounds or track limits: ${parsed.error.issues[0]?.message}`, 422)
  }
  let document = parsed.data
  const cuts = [start, end].filter((cut) => cut > 0 && cut < current.duration && !document.shots.some((shot) => shot.start === cut))
  if (document.shots.length + cuts.length > 500) {
    throw new AiError('The stair action exceeds the scene shot limit. Remove an unused cut and retry.', 422)
  }
  for (const cut of cuts) {
    const previous = shotAtTime(document, cut)
    const id = randomUUID()
    document = splitPrevisShot(document, cut, id)
    document.shots = document.shots.map((shot) => shot.id === id
      ? { ...shot, cameraId: previous.cameraId, description: previous.description } : shot)
  }
  const result = currentPrevisDocumentSchema.safeParse({
    ...document,
    shots: document.shots.map((shot) => shot.start >= start && shot.end <= end ? {
      ...shot, cameraId: camera.id,
      description: `${actor.name} ${motion.gait === 'run' ? 'runs' : 'walks'} ${motion.direction} ${stairs.name}; low-angle rear follow.`,
    } : shot),
  })
  if (!result.success) throw new AiError('The stair action exceeds the scene shot limit. Remove an unused cut and retry.', 422)
  return result.data
}
