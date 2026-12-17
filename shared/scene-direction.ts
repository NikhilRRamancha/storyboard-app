import { z } from 'zod'
import type { PrevisScene, Vector3 } from './previs.js'

const vectorSchema = z.tuple([
  z.number().finite().min(-100).max(100),
  z.number().finite().min(-100).max(100),
  z.number().finite().min(-100).max(100),
])
const idSchema = z.string().trim().min(1).max(200)
const textSchema = z.string().trim().min(1).max(4000)

export const directingRoles = ['Director', 'Production designer', 'Cinematographer', 'Editor'] as const
export type DirectionRole = typeof directingRoles[number]

const directionBeatSchema = z.object({
  id: idSchema,
  sourceIds: z.array(idSchema).max(30),
  description: textSchema,
  essential: z.boolean(),
  locked: z.boolean(),
}).strict()

const directionLocationSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(200),
  center: vectorSchema,
  inferred: z.boolean(),
}).strict()

const directionBlockingSchema = z.object({
  actorId: idSchema,
  locationId: idSchema,
  position: vectorSchema,
  waypoints: z.array(vectorSchema).max(100),
  waypointBeatIds: z.array(idSchema).max(100).optional(),
}).strict()

const directionPropSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(200),
  kind: z.enum(['box', 'table', 'chair', 'sphere', 'cylinder', 'cone']),
  locationId: idSchema,
  position: vectorSchema,
  scale: z.tuple([
    z.number().finite().min(0.1).max(100),
    z.number().finite().min(0.1).max(100),
    z.number().finite().min(0.1).max(100),
  ]),
}).strict()

const directionShotSchema = z.object({
  id: idSchema,
  beatIds: z.array(idSchema).min(1).max(50),
  subjectId: idSchema,
  description: textSchema,
  purpose: textSchema,
  framing: z.enum(['wide', 'medium', 'close-up', 'insert']),
  angle: z.enum(['eye', 'low', 'high']),
  movement: z.enum(['static', 'track', 'push-in', 'pull-out', 'pan', 'orbit-right', 'orbit-left']),
  duration: z.number().finite().min(1).max(120),
  lens: z.number().finite().min(12).max(200),
  locked: z.boolean(),
  focus: z.enum(['whole', 'feet', 'waist', 'head', 'hand']).optional(),
  endFocus: z.enum(['whole', 'feet', 'waist', 'head', 'hand']).optional(),
  view: z.enum(['front', 'rear', 'left', 'right']).optional(),
  orbitDegrees: z.number().finite().min(1).max(360).optional(),
}).strict()

export const directionPlanSchema = z.object({
  version: z.literal(1),
  tone: z.string().max(1000),
  objective: z.string().max(2000),
  viewpoint: z.string().max(1000),
  rationale: z.string().max(2000),
  notes: z.array(z.string().max(1000)).max(30),
  beats: z.array(directionBeatSchema).min(1).max(50),
  locations: z.array(directionLocationSchema).min(1).max(8),
  blocking: z.array(directionBlockingSchema).max(100),
  props: z.array(directionPropSchema).max(30),
  shots: z.array(directionShotSchema).min(1).max(20),
}).strict()
  .refine((plan) => new Set(plan.beats.map((beat) => beat.id)).size === plan.beats.length, 'Beat IDs must be unique.')
  .refine((plan) => new Set(plan.locations.map((location) => location.id)).size === plan.locations.length, 'Location IDs must be unique.')
  .refine((plan) => new Set(plan.blocking.map((item) => item.actorId)).size === plan.blocking.length, 'Each cast member can have only one blocking plan.')
  .refine((plan) => new Set(plan.props.map((prop) => prop.id)).size === plan.props.length, 'Prop IDs must be unique.')
  .refine((plan) => new Set(plan.shots.map((shot) => shot.id)).size === plan.shots.length, 'Shot IDs must be unique.')
  .refine((plan) => plan.shots.reduce((sum, shot) => sum + shot.duration, 0) <= 7200, 'Shot durations cannot total more than 7200 seconds.')

export type DirectionPlan = z.infer<typeof directionPlanSchema>

export function assertDirectionSourceCoverage(beats: DirectionPlan['beats'], sourceIds: string[]): void {
  const missing = sourceIds.filter((id) => !beats.some((beat) => beat.sourceIds.includes(id)))
  if (missing.length) throw new Error(`Every supplied source entry must be covered by a beat. Missing: ${missing.slice(0, 5).join(', ')}.`)
}

export type DirectionSourceEntry = {
  id: string
  text: string
  type: 'scene' | 'cast' | 'prop' | 'dialogue' | 'action' | 'element' | 'blueprint'
}

export function directionSourceEntries(scene: PrevisScene): DirectionSourceEntry[] {
  const entries: DirectionSourceEntry[] = []
  const add = (id: string, text: string, type: DirectionSourceEntry['type']) => {
    const trimmed = text.trim()
    if (trimmed) entries.push({ id, text: trimmed, type })
  }

  add('scene:action', scene.action, 'scene')
  add('scene:location-description', scene.locationDescription ?? '', 'scene')
  add('scene:shot', scene.shot ?? '', 'scene')
  add('scene:emotion', scene.emotion ?? '', 'scene')
  add('scene:transition-in', scene.transitionIn ?? '', 'scene')
  add('scene:transition-out', scene.transitionOut ?? '', 'scene')
  for (const character of scene.cast) {
    add(`cast:${character.id}`, [character.name, character.description, character.appearance].filter(Boolean).join(': '), 'cast')
  }
  for (const [index, prop] of scene.props.entries()) {
    add(`prop:${index}`, prop, 'prop')
  }
  for (const [index, item] of (scene.actions ?? []).entries()) {
    add(`action:${index}`, item.text, 'action')
  }
  for (const item of scene.dialogue) {
    add(`dialogue:${item.id}`, [item.speaker, item.line, item.delivery].filter(Boolean).join(': '), 'dialogue')
  }
  for (const [index, item] of (scene.elements ?? []).entries()) {
    add(`element:${index}`, item.text, 'element')
  }
  for (const field of visualBlueprintFieldNames) {
    const value = scene.visualBlueprint?.[field]
    if (typeof value === 'string') add(`blueprint:${field}`, value, 'blueprint')
  }
  return entries
}

const visualBlueprintFieldNames = [
  'environment', 'weather', 'architecture', 'atmosphere', 'lighting', 'colorPalette', 'visualStyle',
  'shotType', 'cameraAngle', 'cameraMovement', 'lens', 'pov', 'placement', 'orientation', 'movement',
  'interaction', 'distances', 'shotBreakdown', 'aiVideoPrompt',
] as const

export function validateDirectionPlan(
  plan: DirectionPlan,
  scene: PrevisScene,
  sourceIds: string[],
): void {
  const parsed = directionPlanSchema.parse(plan)
  const fail = (message: string): never => { throw new Error(message) }
  const locationIds = new Set(parsed.locations.map((location) => location.id))
  const beatIds = new Set(parsed.beats.map((beat) => beat.id))
  const actorIds = new Set(scene.cast.map((actor) => actor.id))
  const propIds = new Set(parsed.props.map((prop) => prop.id))
  const availableSourceIds = new Set(sourceIds)

  if (actorIds.size !== scene.cast.length) fail('Cast IDs must be unique.')
  const objectIds = new Set(actorIds)
  for (const prop of parsed.props) {
    if (objectIds.has(prop.id)) fail(`Prop "${prop.id}" duplicates a cast or prop ID; use a unique object ID.`)
    objectIds.add(prop.id)
  }
  for (const location of parsed.locations) {
    if (objectIds.has(location.id)) fail(`Location "${location.id}" duplicates a cast or prop ID; use a unique ID.`)
    objectIds.add(location.id)
  }
  for (let index = 0; index < parsed.locations.length; index += 1) {
    for (const side of ['north', 'south', 'east', 'west']) {
      const id = `room-${index + 1}-wall-${side}`
      if (objectIds.has(id)) fail(`Object ID "${id}" conflicts with a generated room wall; choose another ID.`)
      objectIds.add(id)
    }
  }

  for (const beat of parsed.beats) {
    for (const sourceId of beat.sourceIds) {
      if (!availableSourceIds.has(sourceId)) fail(`Beat "${beat.id}" references unknown source "${sourceId}".`)
    }
  }
  const blockingIds = new Set(parsed.blocking.map((item) => item.actorId))
  for (const actor of scene.cast) {
    if (!blockingIds.has(actor.id)) fail(`Cast member "${actor.name}" (${actor.id}) has no blocking entry.`)
  }
  for (const item of parsed.blocking) {
    if (!actorIds.has(item.actorId)) fail(`Blocking references unknown cast member "${item.actorId}".`)
    if (!locationIds.has(item.locationId)) fail(`Blocking for "${item.actorId}" references unknown location "${item.locationId}".`)
    if (item.waypointBeatIds && (item.waypointBeatIds.length !== item.waypoints.length
      || item.waypointBeatIds.some((id) => !beatIds.has(id)))) {
      fail(`Blocking for "${item.actorId}" must link each waypoint to a valid beat.`)
    }
  }
  for (const prop of parsed.props) {
    if (!locationIds.has(prop.locationId)) fail(`Prop "${prop.id}" references unknown location "${prop.locationId}".`)
  }
  for (const shot of parsed.shots) {
    if (!actorIds.has(shot.subjectId) && !propIds.has(shot.subjectId) && !locationIds.has(shot.subjectId)) {
      fail(`Shot "${shot.id}" references unknown subject "${shot.subjectId}".`)
    }
    for (const beatId of shot.beatIds) {
      if (!beatIds.has(beatId)) fail(`Shot "${shot.id}" references unknown beat "${beatId}".`)
    }
  }
  for (const beat of parsed.beats) {
    if (beat.essential && !parsed.shots.some((shot) => shot.beatIds.includes(beat.id))) {
      fail(`Essential beat "${beat.id}" is not covered by any shot.`)
    }
  }
}

export type { Vector3 }
