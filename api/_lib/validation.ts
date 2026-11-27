import { z } from 'zod'

const nonEmptyString = (max: number) => z.string().trim().min(1).max(max)

export const createScriptSchema = z.object({
  title: nonEmptyString(200),
  projectType: z.enum(['movie', 'reel', 'drama']).default('movie'),
  logline: z.string().max(10000).optional(),
  runtimeSeconds: z.number().int().min(1).max(86400).optional(),
})

export const updateScriptSchema = z.object({
  title: nonEmptyString(200).optional(),
  logline: z.string().max(10000).optional(),
  runtimeSeconds: z.number().int().min(1).max(86400).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.')

export const createActSchema = z.object({
  title: nonEmptyString(120),
})

export const createEpisodeSchema = z.object({
  subtitle: nonEmptyString(200),
})

export const createCharacterSchema = z.object({
  scriptId: z.string().uuid(),
  episodeId: z.string().uuid().optional(),
  name: nonEmptyString(120),
  category: z.enum(['main', 'supporting', 'background']).default('supporting'),
  aliases: z.array(nonEmptyString(120)).max(50)
    .refine((aliases) => new Set(aliases.map((alias) => alias.toLocaleLowerCase())).size === aliases.length, 'Alias names must be unique.').optional(),
  gender: z.string().max(120).optional(),
  age: z.string().max(120).optional(),
  description: z.string().max(10000).optional(),
  height: z.string().max(120).optional(),
  build: z.string().max(120).optional(),
  mannerisms: z.string().max(10000).optional(),
}).strict()

export const updateCharacterSchema = z.object({
  category: z.enum(['main', 'supporting', 'background']).optional(),
  episodeId: z.string().uuid().nullable().optional(),
}).strict().refine(
  (value) => value.category !== undefined || value.episodeId !== undefined,
  'At least one field is required.',
)

export const sceneCharactersSchema = z.object({
  characterIds: z.array(z.string().uuid()).max(100)
    .refine((ids) => new Set(ids).size === ids.length, 'Character IDs must be unique.'),
}).strict()

export const updateActSchema = z.object({
  title: nonEmptyString(120),
}).strict()

export const createSceneSchema = z.object({
  title: nonEmptyString(200).default('New scene'),
  startSeconds: z.number().int().min(0).optional(),
  durationSeconds: z.number().int().min(1).max(86400).optional(),
  location: z.string().max(300).optional(),
  locationDescription: z.string().max(10000).optional(),
  action: z.string().max(10000).optional(),
  emotion: z.string().max(200).optional(),
  shot: z.string().max(200).optional(),
  props: z.array(z.string().trim().min(1).max(300)).max(100).optional(),
  imageUrl: z.string().max(2000).optional(),
})

export const updateSceneSchema = z.object({
  title: nonEmptyString(200).optional(),
  startSeconds: z.number().int().min(0).optional(),
  durationSeconds: z.number().int().min(1).max(86400).optional(),
  location: z.string().max(300).optional(),
  locationDescription: z.string().max(10000).optional(),
  action: z.string().max(10000).optional(),
  emotion: z.string().max(200).optional(),
  shot: z.string().max(200).optional(),
  props: z.array(z.string().trim().min(1).max(300)).max(100).optional(),
  imageUrl: z.string().max(2000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.')

export const dialogueCueSchema = z.object({
  id: z.string().uuid().optional(),
  characterId: z.string().uuid().nullable().optional(),
  position: z.number().int().min(0),
  timecode: nonEmptyString(16),
  seconds: z.number().int().min(0),
  speaker: nonEmptyString(120),
  line: z.string().trim().min(1).max(10000),
  delivery: z.string().max(10000).optional(),
  overlapGroupId: z.string().uuid().nullable().optional(),
  overlapStart: z.number().int().min(0).nullable().optional(),
})

export const dialogueCuesSchema = z.array(dialogueCueSchema).max(1000)
  .refine((cues) => {
    const ids = cues.flatMap((cue) => cue.id ? [cue.id] : [])
    return new Set(ids).size === ids.length
  }, 'Dialogue cue IDs must be unique.')
  .superRefine((cues, context) => {
    const groups = new Map<string, number[]>()
    cues.forEach((cue, index) => {
      if (cue.overlapGroupId) {
        groups.set(cue.overlapGroupId, [...(groups.get(cue.overlapGroupId) ?? []), index])
      } else if (cue.overlapStart !== undefined && cue.overlapStart !== null) {
        context.addIssue({
          code: 'custom',
          path: [index, 'overlapStart'],
          message: 'A dialogue overlap point requires an argument group.',
        })
      }
    })

    for (const [groupId, indexes] of groups) {
      if (indexes.length < 2) {
        context.addIssue({
          code: 'custom',
          path: [indexes[0], 'overlapGroupId'],
          message: 'An argument group must contain at least two dialogue cues.',
        })
        continue
      }
      if (indexes[indexes.length - 1] - indexes[0] !== indexes.length - 1) {
        context.addIssue({
          code: 'custom',
          path: [indexes[0], 'overlapGroupId'],
          message: 'Argument group dialogue cues must be adjacent.',
        })
        continue
      }
      const firstCue = cues[indexes[0]]
      if (firstCue.overlapStart !== undefined && firstCue.overlapStart !== null) {
        context.addIssue({
          code: 'custom',
          path: [indexes[0], 'overlapStart'],
          message: 'The first cue in an argument group cannot have an overlap point.',
        })
      }
      for (let groupIndex = 1; groupIndex < indexes.length; groupIndex += 1) {
        const cueIndex = indexes[groupIndex]
        const previousCue = cues[indexes[groupIndex - 1]]
        const cue = cues[cueIndex]
        if (cue.overlapStart === undefined || cue.overlapStart === null || cue.overlapStart > previousCue.line.length) {
          context.addIssue({
            code: 'custom',
            path: [cueIndex, 'overlapStart'],
            message: `Set a valid overlap point for argument group ${groupId}.`,
          })
        }
      }
    }
  })
