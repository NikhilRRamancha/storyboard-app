import {
  actorFrameSchema, cameraFrameSchema, previsColors, previsDocumentSchema,
  sampleActor, sampleCamera,
  type ActorFrame, type CameraFrame, type PrevisActor, type PrevisDocument, type PrevisScene, type Vector3,
} from './previs.js'
import { previsPrimitiveCenterY } from './previs-shapes.js'
import { directionPlanSchema, directionSourceEntries, validateDirectionPlan, type DirectionPlan } from './scene-direction.js'

type Bounds = { width: number; height: number; depth: number }
type DirectionResult = { document: PrevisDocument; notes: string[] }

const wallColor = '#777c86'
const objectColor = '#8d929e'
const roomHalfWidth = 6
const roomHalfDepth = 6
const roomHeight = 4
const objectBounds: Record<DirectionPlan['props'][number]['kind'], Bounds> = {
  box: { width: 0.8, height: 0.8, depth: 0.8 },
  table: { width: 1.8, height: 0.91, depth: 1 },
  chair: { width: 0.6, height: 1.175, depth: 0.6 },
  sphere: { width: 1, height: 1, depth: 1 },
  cylinder: { width: 1, height: 1, depth: 1 },
  cone: { width: 1, height: 1, depth: 1 },
}

function add(a: Vector3, b: Vector3): Vector3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

function subtract(a: Vector3, b: Vector3): Vector3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

function scale(vector: Vector3, amount: number): Vector3 {
  return [vector[0] * amount, vector[1] * amount, vector[2] * amount]
}

function length(vector: Vector3): number {
  return Math.hypot(vector[0], vector[1], vector[2])
}

function normalize(vector: Vector3): Vector3 {
  const magnitude = length(vector)
  return magnitude > 1e-8 ? scale(vector, 1 / magnitude) : [0, 0, 1]
}

function dot(a: Vector3, b: Vector3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

function cross(a: Vector3, b: Vector3): Vector3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

function assertVectorBounds(vector: Vector3, label: string): void {
  if (vector.some((value) => !Number.isFinite(value) || value < -100 || value > 100)) {
    throw new Error(`${label} is outside the supported -100 to 100 Previs world bounds.`)
  }
}

function assertBounds(center: Vector3, half: Vector3, label: string): void {
  for (let axis = 0; axis < 3; axis += 1) {
    if (center[axis] - half[axis] < -100 || center[axis] + half[axis] > 100) {
      throw new Error(`${label} geometry extends outside the supported -100 to 100 Previs world bounds.`)
    }
  }
}

function validateRoomPlacement(plan: DirectionPlan): void {
  const check = (locationId: string, position: Vector3, halfWidth: number, halfDepth: number, height: number, label: string) => {
    const location = plan.locations.find((item) => item.id === locationId)
    if (!location) throw new Error(`${label} references unknown location "${locationId}".`)
    if (Math.abs(position[1] - location.center[1]) > 1e-6) {
      throw new Error(`${label} must be grounded at location "${location.name}" floor y=${location.center[1]}.`)
    }
    if (Math.abs(position[0] - location.center[0]) + halfWidth > roomHalfWidth - 0.1
      || Math.abs(position[2] - location.center[2]) + halfDepth > roomHalfDepth - 0.1
      || height > roomHeight) {
      throw new Error(`${label} must fit inside assigned room "${location.name}" (12×12×4); adjust its position or scale.`)
    }
  }
  for (const blocking of plan.blocking) {
    for (const [index, position] of [blocking.position, ...blocking.waypoints].entries()) {
      const locationId = index === 0 ? blocking.locationId : plan.locations.find((location) =>
        Math.abs(position[1] - location.center[1]) < 1e-6
        && Math.abs(position[0] - location.center[0]) + 0.35 <= roomHalfWidth - 0.1
        && Math.abs(position[2] - location.center[2]) + 0.35 <= roomHalfDepth - 0.1)?.id
      if (!locationId) throw new Error(`Blocking point ${index} for "${blocking.actorId}" must be grounded inside a defined room.`)
      check(locationId, position, 0.35, 0.35, 1.85, `Blocking point ${index} for "${blocking.actorId}"`)
    }
  }
  for (const prop of plan.props) {
    const bounds = objectBounds[prop.kind]
    check(prop.locationId, prop.position, bounds.width * prop.scale[0] / 2, bounds.depth * prop.scale[2] / 2,
      bounds.height * prop.scale[1], `Prop "${prop.id}"`)
  }
}

function createActorFrame(time: number, position: Vector3, rotation: number): ActorFrame {
  return actorFrameSchema.parse({ time, position, rotation, pose: 'stand' })
}

function castFrames(plan: DirectionPlan, actorId: string, duration: number): ActorFrame[] {
  const blocking = plan.blocking.find((item) => item.actorId === actorId)
  if (!blocking) throw new Error(`Cast member "${actorId}" has no blocking entry.`)
  const points = [blocking.position, ...blocking.waypoints]
  let elapsed = 0
  const beatEnds = new Map<string, number>()
  for (const shot of plan.shots) {
    elapsed += shot.duration
    for (const id of shot.beatIds) beatEnds.set(id, elapsed)
  }
  const times = points.map((_, index) => index === 0 ? 0 : blocking.waypointBeatIds
    ? beatEnds.get(blocking.waypointBeatIds[index - 1])
    : duration * index / (points.length - 1))
  if (times.some((time, index) => time === undefined || (index > 0 && time <= (times[index - 1] ?? 0)))) {
    throw new Error(`Blocking for "${actorId}" needs waypoint beats with strictly increasing shot end times.`)
  }
  const result = points.map((position, index) => {
    const time = times[index]!
    const next = points[index + 1]
    const previous = points[index - 1]
    const direction = next ? subtract(next, position) : previous ? subtract(position, previous) : [0, 0, 0] as Vector3
    const rotation = Math.hypot(direction[0], direction[2]) > 1e-8 ? Math.atan2(direction[0], direction[2]) : 0
    assertVectorBounds(position, `Blocking point for "${actorId}"`)
    assertBounds([position[0], position[1] + 0.9, position[2]], [0.35, 0.9, 0.3], `Cast member "${actorId}"`)
    const speed = next ? length(subtract(next, position)) / (times[index + 1]! - time) : 0
    return { ...createActorFrame(time, position, rotation), pose: speed > 2.2 ? 'run' as const : speed > 1e-6 ? 'walk' as const : 'stand' as const }
  })
  const last = result[result.length - 1]
  return last.time < duration ? [...result, { ...last, time: duration }] : result
}

function makeCastActors(plan: DirectionPlan, scene: PrevisScene, duration: number): PrevisActor[] {
  return scene.cast.map((character, index) => {
    return {
      id: character.id,
      name: character.name,
      kind: 'cast' as const,
      color: previsColors[index % previsColors.length],
      scale: [1, 1, 1] as Vector3,
      keyframes: castFrames(plan, character.id, duration),
    }
  })
}

function makeRoomWalls(plan: DirectionPlan): PrevisActor[] {
  const rooms = plan.locations.flatMap((location, index) => {
    const [x, y, z] = location.center
    const parts: { side: string; position: Vector3; scale: Vector3 }[] = [
      { side: 'north', position: [x, y, z - roomHalfDepth], scale: [roomHalfWidth * 2 / 0.8, roomHeight / 0.8, 0.2 / 0.8] },
      { side: 'south', position: [x, y, z + roomHalfDepth], scale: [roomHalfWidth * 2 / 0.8, roomHeight / 0.8, 0.2 / 0.8] },
      { side: 'east', position: [x + roomHalfWidth, y, z], scale: [0.2 / 0.8, roomHeight / 0.8, roomHalfDepth * 2 / 0.8] },
      { side: 'west', position: [x - roomHalfWidth, y, z], scale: [0.2 / 0.8, roomHeight / 0.8, roomHalfDepth * 2 / 0.8] },
    ]
    return parts.map((part): PrevisActor => {
      assertVectorBounds(part.position, `Room "${location.name}" ${part.side} wall`)
      assertBounds(
        [part.position[0], part.position[1] + part.scale[1] * 0.4, part.position[2]],
        [part.scale[0] * 0.4, part.scale[1] * 0.4, part.scale[2] * 0.4],
        `Room "${location.name}" ${part.side} wall`,
      )
      return {
        id: `room-${index + 1}-wall-${part.side}`,
        name: `${location.name} — ${part.side} wall`,
        kind: 'box',
        color: wallColor,
        scale: part.scale,
        keyframes: [createActorFrame(0, part.position, 0)],
      }
    })
  })
  return rooms
}

function makePropActors(plan: DirectionPlan): PrevisActor[] {
  return plan.props.map((prop) => {
    assertVectorBounds(prop.position, `Prop "${prop.name}" position`)
    const bounds = objectBounds[prop.kind]
    assertBounds(
      [
        prop.position[0],
        prop.position[1] + previsPrimitiveCenterY[prop.kind] * prop.scale[1],
        prop.position[2],
      ],
      [
        bounds.width * prop.scale[0] / 2,
        bounds.height * prop.scale[1] / 2,
        bounds.depth * prop.scale[2] / 2,
      ],
      `Prop "${prop.name}"`,
    )
    return {
      id: prop.id,
      name: prop.name,
      kind: prop.kind,
      color: objectColor,
      scale: prop.scale,
      keyframes: [createActorFrame(0, prop.position, 0)],
    }
  })
}

function voiceOverCharacterIds(scene: PrevisScene): Set<string> {
  const isVoice = (line: PrevisScene['dialogue'][number]) => /\b(?:V\.?O\.?|VOICE[\s-]?OVER)\b/.test(`${line.extension ?? ''} ${line.speaker}`.toUpperCase())
  const visibleDialogueIds = new Set(scene.dialogue.filter((line) => !isVoice(line)).map((line) => line.characterId))
  return new Set(scene.dialogue.flatMap((line) => {
    const marker = `${line.extension ?? ''} ${line.speaker}`.toUpperCase()
    return line.characterId && !visibleDialogueIds.has(line.characterId) && /\b(?:V\.?O\.?|VOICE[\s-]?OVER)\b/.test(marker) ? [line.characterId] : []
  }))
}

function subjectFrames(plan: DirectionPlan, shot: DirectionPlan['shots'][number], duration: number): ActorFrame[] | null {
  const cast = plan.blocking.find((item) => item.actorId === shot.subjectId)
  if (cast) return castFrames(plan, cast.actorId, duration)
  const prop = plan.props.find((item) => item.id === shot.subjectId)
  if (prop) return [createActorFrame(0, prop.position, 0)]
  const location = plan.locations.find((item) => item.id === shot.subjectId)
  return location ? [createActorFrame(0, location.center, 0)] : null
}

function subjectGeometry(plan: DirectionPlan, shot: DirectionPlan['shots'][number], focus = shot.focus): { bounds: Bounds; focusOffset: number } {
  if (plan.blocking.some((item) => item.actorId === shot.subjectId)) {
    if (focus && focus !== 'whole') return {
      bounds: { width: focus === 'hand' ? 0.35 : 0.7, height: focus === 'feet' ? 0.4 : 0.55, depth: 0.4 },
      focusOffset: focus === 'feet' ? 0.2 : focus === 'head' ? 1.65 : 1,
    }
    return { bounds: { width: 0.7, height: 1.85, depth: 0.55 }, focusOffset: 1.05 }
  }
  if (plan.locations.some((item) => item.id === shot.subjectId)) {
    return { bounds: { width: roomHalfWidth * 2, height: roomHeight, depth: roomHalfDepth * 2 }, focusOffset: roomHeight / 2 }
  }
  const prop = plan.props.find((item) => item.id === shot.subjectId)
  if (!prop) throw new Error(`Shot "${shot.id}" references an unknown subject "${shot.subjectId}".`)
  const baseBounds = objectBounds[prop.kind]
  return {
    bounds: { width: baseBounds.width * prop.scale[0], height: baseBounds.height * prop.scale[1], depth: baseBounds.depth * prop.scale[2] },
    focusOffset: previsPrimitiveCenterY[prop.kind] * prop.scale[1],
  }
}

function subjectPoint(frames: ActorFrame[], time: number, focusOffset: number): { point: Vector3; rotation: number } {
  const sampled = sampleActor(frames, time)
  return {
    point: [sampled.position[0], sampled.position[1] + focusOffset, sampled.position[2]],
    rotation: sampled.rotation,
  }
}

function fittingDistance(bounds: Bounds, framing: DirectionPlan['shots'][number]['framing'], lens: number, aspect: number): number {
  const sensorWidth = Math.min(36, 24 * aspect)
  const sensorHeight = Math.min(24, 36 / aspect)
  const horizontalHalfAngle = Math.atan(sensorWidth / (2 * lens))
  const verticalHalfAngle = Math.atan(sensorHeight / (2 * lens))
  const fill = framing === 'wide' ? 0.35 : framing === 'medium' ? 0.62 : framing === 'close-up' ? 0.82 : 0.88
  return Math.max(
    0.75,
    bounds.width / (2 * Math.tan(horizontalHalfAngle) * fill),
    bounds.height / (2 * Math.tan(verticalHalfAngle) * fill),
  )
}

function cameraPosition(
  point: Vector3, rotation: number, distance: number, elevation: number, yawOffset: number,
): Vector3 {
  const yaw = rotation + yawOffset
  return [
    point[0] + Math.sin(yaw) * distance * Math.cos(elevation),
    point[1] + Math.sin(elevation) * distance,
    point[2] + Math.cos(yaw) * distance * Math.cos(elevation),
  ]
}

function cameraFrames(
  plan: DirectionPlan,
  shot: DirectionPlan['shots'][number],
  frames: ActorFrame[],
  start: number,
  end: number,
  aspect: number,
): CameraFrame[] {
  const { bounds, focusOffset } = subjectGeometry(plan, shot)
  const endGeometry = subjectGeometry(plan, shot, shot.endFocus ?? shot.focus)
  const startSubject = subjectPoint(frames, start, focusOffset)
  const desiredDistance = Math.max(fittingDistance(bounds, shot.framing, shot.lens, aspect), fittingDistance(endGeometry.bounds, shot.framing, shot.lens, aspect))
  const baseDistance = plan.locations.some((location) => location.id === shot.subjectId)
    ? Math.min(desiredDistance, roomHalfDepth - 0.5)
    : desiredDistance
  const elevation = shot.angle === 'high' ? 0.5 : shot.angle === 'low' ? -0.08 : 0.12
  const viewAngle = shot.view === 'rear' ? Math.PI : shot.view === 'left' ? -Math.PI / 2 : shot.view === 'right' ? Math.PI / 2 : 0
  const orbitAngle = (shot.orbitDegrees ?? 60) * Math.PI / 180
  const startPosition = cameraPosition(startSubject.point, startSubject.rotation, baseDistance, elevation, viewAngle)
  const times = new Set([start, end])
  if (shot.movement !== 'static') {
    for (const frame of frames) {
      if (frame.time > start && frame.time < end) times.add(frame.time)
    }
  }
  if (shot.movement === 'orbit-right' || shot.movement === 'orbit-left') {
    const segments = Math.max(8, Math.ceil((shot.orbitDegrees ?? 60) / 7.5))
    for (let i = 1; i < segments; i += 1) times.add(start + (end - start) * i / segments)
  }
  const result = [...times].sort((a, b) => a - b).map((time): CameraFrame => {
    const progress = (time - start) / (end - start)
    const offset = focusOffset + (endGeometry.focusOffset - focusOffset) * progress
    const subject = subjectPoint(frames, time, offset).point
    let position: Vector3 = startPosition
    let target: Vector3 = [startSubject.point[0], startSubject.point[1] + offset - focusOffset, startSubject.point[2]]
    if (shot.movement !== 'static') {
      target = subject
      if (shot.movement === 'track') {
        position = add(startPosition, subtract(subject, startSubject.point))
      } else if (shot.movement === 'push-in' || shot.movement === 'pull-out') {
        const multiplier = 1 + (shot.movement === 'push-in' ? -0.32 : 0.42) * progress
        position = cameraPosition(subject, startSubject.rotation, baseDistance * multiplier, elevation, viewAngle)
      } else if (shot.movement === 'orbit-right' || shot.movement === 'orbit-left') {
        const angle = viewAngle + (shot.movement === 'orbit-right' ? 1 : -1) * orbitAngle * progress
        position = cameraPosition(subject, startSubject.rotation, baseDistance, elevation, angle)
      }
    }
    assertVectorBounds(position, `Camera for shot "${shot.id}" at ${time}s`)
    assertVectorBounds(target, `Camera target for shot "${shot.id}" at ${time}s`)
    return cameraFrameSchema.parse({ time, position, target, focalLength: shot.lens })
  })
  return start > 0 ? [{ ...result[0], time: 0 }, ...result] : result
}

function shotDescription(shot: DirectionPlan['shots'][number]): string {
  return `${shot.description}\nPurpose: ${shot.purpose}`.slice(0, 1000)
}

function makeRoomCamera(cameraId: string, locationName: string, center: Vector3, time: number, scene: PrevisScene) {
  const position: Vector3 = [center[0], center[1] + 2.2, center[2] + 5]
  const target: Vector3 = [center[0], center[1] + 1, center[2]]
  assertVectorBounds(position, `Optional camera for "${locationName}"`)
  assertVectorBounds(target, `Optional camera target for "${locationName}"`)
  return {
    id: cameraId,
    name: `${locationName} — off-screen voice coverage`,
    keyframes: (time > 0 ? [0, time] : [0]).map((frameTime) =>
      cameraFrameSchema.parse({ time: frameTime, position, target, focalLength: scene.focalLength })),
  }
}

function pointInsideWallSegment(start: Vector3, end: Vector3, wall: PrevisActor): boolean {
  const frame = wall.keyframes[0]
  const center: Vector3 = [frame.position[0], frame.position[1] + wall.scale[1] * 0.4, frame.position[2]]
  const half = wall.scale.map((value) => value * 0.4)
  const direction = subtract(end, start)
  let near = 0
  let far = 1
  for (let axis = 0; axis < 3; axis += 1) {
    const low = center[axis] - half[axis]
    const high = center[axis] + half[axis]
    if (Math.abs(direction[axis]) < 1e-8) {
      if (start[axis] < low || start[axis] > high) return false
      continue
    }
    let first = (low - start[axis]) / direction[axis]
    let second = (high - start[axis]) / direction[axis]
    if (first > second) [first, second] = [second, first]
    near = Math.max(near, first)
    far = Math.min(far, second)
    if (near > far) return false
  }
  return far > 0.01 && near < 0.99 && near <= far
}

function boundsIntersectWall(center: Vector3, half: Vector3, wall: PrevisActor): boolean {
  const wallCenter: Vector3 = [
    wall.keyframes[0].position[0],
    wall.keyframes[0].position[1] + wall.scale[1] * 0.4,
    wall.keyframes[0].position[2],
  ]
  return center.every((value, axis) => Math.abs(value - wallCenter[axis]) < half[axis] + wall.scale[axis] * 0.4)
}

function proxyIntersectionWarnings(plan: DirectionPlan, walls: PrevisActor[], duration: number): string[] {
  const warnings: string[] = []
  for (let left = 0; left < plan.locations.length; left += 1) {
    for (let right = left + 1; right < plan.locations.length; right += 1) {
      const a = plan.locations[left]
      const b = plan.locations[right]
      if (Math.abs(a.center[0] - b.center[0]) < roomHalfWidth * 2
        && Math.abs(a.center[2] - b.center[2]) < roomHalfDepth * 2) {
        warnings.push(`Room proxies "${a.name}" and "${b.name}" may overlap; move their centers farther apart.`)
      }
    }
  }
  for (const blocking of plan.blocking) {
    const actorFrames = castFrames(plan, blocking.actorId, duration)
    const sampleTimes = actorFrames.flatMap((frame, index) => {
      const next = actorFrames[index + 1]
      return next ? [frame.time, (frame.time + next.time) / 2] : [frame.time]
    })
    const collision = sampleTimes.some((time) => {
      const sample = sampleActor(actorFrames, time)
      const center: Vector3 = [sample.position[0], sample.position[1] + 0.9, sample.position[2]]
      return walls.some((wall) => boundsIntersectWall(center, [0.35, 0.9, 0.3], wall))
    })
    if (collision) warnings.push(`Cast member "${blocking.actorId}" may intersect a room proxy wall; adjust blocking or the set layout.`)
  }
  for (const prop of plan.props) {
    const bounds = objectBounds[prop.kind]
    const center: Vector3 = [
      prop.position[0],
      prop.position[1] + previsPrimitiveCenterY[prop.kind] * prop.scale[1],
      prop.position[2],
    ]
    const half: Vector3 = [
      bounds.width * prop.scale[0] / 2,
      bounds.height * prop.scale[1] / 2,
      bounds.depth * prop.scale[2] / 2,
    ]
    if (walls.some((wall) => boundsIntersectWall(center, half, wall))) {
      warnings.push(`Prop "${prop.name}" may intersect a room proxy wall; reposition the prop or revise the set layout.`)
    }
  }
  return warnings
}

function framingWarning(
  shot: DirectionPlan['shots'][number],
  plan: DirectionPlan,
  subjectFramesForShot: ActorFrame[],
  camera: { keyframes: CameraFrame[] },
  start: number,
  end: number,
  aspect: number,
): string | null {
  const { bounds, focusOffset } = subjectGeometry(plan, shot)
  const endGeometry = subjectGeometry(plan, shot, shot.endFocus ?? shot.focus)
  const checkpoints = [...new Set([start, end,
    ...camera.keyframes.map((frame) => frame.time).filter((time) => time > start && time < end),
    ...subjectFramesForShot.map((frame) => frame.time).filter((time) => time > start && time < end),
  ])].sort((a, b) => a - b)
  const sampleTimes = checkpoints.flatMap((time, index) =>
    index < checkpoints.length - 1 ? [time, (time + checkpoints[index + 1]) / 2] : [time])
  const sensorWidth = Math.min(36, 24 * aspect)
  const sensorHeight = Math.min(24, 36 / aspect)
  for (const time of sampleTimes) {
    const frame = sampleCamera(camera.keyframes, time)
    const progress = (time - start) / (end - start)
    const offset = focusOffset + (endGeometry.focusOffset - focusOffset) * progress
    const subject = subjectPoint(subjectFramesForShot, time, offset).point
    const forward = normalize(subtract(frame.target, frame.position))
    const right = normalize(cross(forward, [0, 1, 0]))
    const up = normalize(cross(right, forward))
    const relative = subtract(subject, frame.position)
    const depth = dot(relative, forward)
    if (depth <= 0) return `Shot "${shot.id}" may place its subject behind the camera; adjust its framing or movement.`
    const halfWidth = depth * sensorWidth / (2 * frame.focalLength)
    const halfHeight = depth * sensorHeight / (2 * frame.focalLength)
    if (Math.abs(dot(relative, right)) + Math.max(bounds.width, endGeometry.bounds.width) / 2 > halfWidth
      || Math.abs(dot(relative, up)) + Math.max(bounds.height, endGeometry.bounds.height) / 2 > halfHeight) {
      return `Shot "${shot.id}" may crop its subject at ${Number(time.toFixed(2))}s; widen the framing or adjust the camera plan.`
    }
  }
  return null
}

function uniqueNotes(notes: string[]): string[] {
  return [...new Set(notes.filter(Boolean))].slice(0, 12).map((note) => note.slice(0, 1000))
}

export function compileDirectionPrevis(plan: DirectionPlan, scene: PrevisScene): DirectionResult {
  const parsed = directionPlanSchema.parse(plan)
  validateDirectionPlan(parsed, scene, directionSourceEntries(scene).map((entry) => entry.id))
  validateRoomPlacement(parsed)
  const duration = parsed.shots.reduce((sum, shot) => sum + shot.duration, 0)
  const notes = [
    'Room walls are simple box proxies; character body and hand animation are not synthesized.',
  ]
  if (parsed.blocking.some((item) => item.waypoints.length && !item.waypointBeatIds)) {
    notes.push('Unlinked blocking waypoints use equal time intervals across the whole scene; review travel timing.')
  }
  if (parsed.shots.some((shot) => shot.focus && shot.focus !== 'whole')) {
    notes.push('Feet, waist, head and hand focus use approximate proxy heights, not articulated body-part animation.')
  }
  if (parsed.shots.some((shot) => shot.framing === 'insert' || shot.framing === 'close-up')) {
    notes.push('Insert and close-up framing uses approximate whole-object bounds, not detailed body parts or prop features.')
  }
  if (parsed.shots.some((shot) => parsed.locations.some((location) => location.id === shot.subjectId))) {
    notes.push('Location coverage uses an interior room-center proxy; wide lenses or camera adjustments may be needed to fit the set.')
  }
  for (const location of parsed.locations) {
    if (location.inferred) notes.push(`Location "${location.name}" is inferred and should be confirmed by production.`)
  }
  const visibleSubjects = new Set(parsed.shots.map((shot) => shot.subjectId))
  const voiceOverIds = voiceOverCharacterIds(scene)
  const offscreenVoiceIds = new Set([...voiceOverIds].filter((id) => !visibleSubjects.has(id)))

  for (const id of offscreenVoiceIds) {
    const blocking = parsed.blocking.find((item) => item.actorId === id)!
    const programRooms = parsed.shots.map((shot) =>
      parsed.locations.find((location) => location.id === shot.subjectId)?.id
      ?? parsed.blocking.find((item) => item.actorId === shot.subjectId)?.locationId
      ?? parsed.props.find((prop) => prop.id === shot.subjectId)?.locationId)
    if (programRooms.includes(blocking.locationId)) {
      throw new Error(`Voice-over character "${id}" needs a separate off-program room, or an explicit appearance shot before being staged in a program room.`)
    }
    const character = scene.cast.find((item) => item.id === id)
    if (character) notes.push(`Voice-over character "${character.name}" remains off-screen in the program plan, with an editable proxy and optional room camera for review.`)
  }

  const walls = makeRoomWalls(parsed)
  const props = makePropActors(parsed)
  const cast = makeCastActors(parsed, scene, duration)
  const actors = [...cast, ...props, ...walls]
  if (actors.length > 100) {
    throw new Error(`The plan needs ${actors.length} Previs actors, exceeding the 100-object limit; reduce cast, props, or room proxies.`)
  }

  const cameras: {
    id: string
    name: string
    keyframes: CameraFrame[]
  }[] = []
  const shots = []
  const cameraForShot = new Map<string, { id: string; name: string; keyframes: CameraFrame[] }>()
  let elapsed = 0
  for (const [index, shot] of parsed.shots.entries()) {
    const start = elapsed
    const end = elapsed + shot.duration
    const frames = subjectFrames(parsed, shot, duration)
    if (!frames) throw new Error(`Shot "${shot.id}" has no blocking path for its subject "${shot.subjectId}".`)
    const camera = {
      id: `camera-${index + 1}`,
      name: `${shot.id} — ${shot.framing}`,
      keyframes: cameraFrames(parsed, shot, frames, start, end, scene.aspect),
    }
    cameras.push(camera)
    cameraForShot.set(shot.id, camera)
    shots.push({
      id: shot.id,
      cameraId: camera.id,
      start,
      end,
      description: shotDescription(shot),
    })
    elapsed = end
  }

  const roomCamerasAdded = new Set<string>()
  for (const line of scene.dialogue) {
    const speakerIsVo = voiceOverIds.has(line.characterId ?? '')
    if (!speakerIsVo || !line.characterId || visibleSubjects.has(line.characterId)) continue
    const blocking = parsed.blocking.find((item) => item.actorId === line.characterId)
    const location = blocking && parsed.locations.find((item) => item.id === blocking.locationId)
    if (!location || roomCamerasAdded.has(location.id)) continue
    if (cameras.length >= 20) {
      notes.push(`No optional off-screen room camera was added for "${location.name}" because the 20-camera limit is reached.`)
      continue
    }
    cameras.push(makeRoomCamera(`vo-room-${cameras.length + 1}`, location.name, location.center, 0, scene))
    roomCamerasAdded.add(location.id)
  }

  const wallActors = walls
  notes.push(...proxyIntersectionWarnings(parsed, wallActors, duration))
  for (const shot of parsed.shots) {
    const camera = cameraForShot.get(shot.id)
    const frames = subjectFrames(parsed, shot, duration)
    if (!camera || !frames) continue
    const start = shots.find((item) => item.id === shot.id)?.start ?? 0
    const end = shots.find((item) => item.id === shot.id)?.end ?? start + shot.duration
    const warning = framingWarning(shot, parsed, frames, camera, start, end, scene.aspect)
    if (warning) notes.push(warning)
    const checkpoints = camera.keyframes.map((frame) => frame.time).filter((time) => time >= start && time <= end)
    const samples = checkpoints.flatMap((time, index) =>
      index < checkpoints.length - 1 ? [time, (time + checkpoints[index + 1]) / 2] : [time])
    if (samples.some((time) => {
      const sample = sampleCamera(camera.keyframes, time)
      return wallActors.some((wall) => pointInsideWallSegment(sample.position, sample.target, wall))
    })) {
      notes.push(`Shot "${shot.id}" camera sightline may cross a room proxy wall; reposition the camera or revise the set layout.`)
    }
  }

  const document = previsDocumentSchema.parse({
    version: 3,
    duration,
    aspect: scene.aspect,
    actors,
    cameras,
    activeCameraId: cameras[0].id,
    shots,
  })
  return { document, notes: uniqueNotes([...notes, ...parsed.notes]) }
}
