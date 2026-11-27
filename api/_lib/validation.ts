import { z } from 'zod'

const nonEmptyString = (max: number) => z.string().trim().min(1).max(max)

export const createScriptSchema = z.object({
  title: nonEmptyString(200),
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
  position: z.number().int().min(0),
  timecode: nonEmptyString(16),
  seconds: z.number().int().min(0),
  speaker: nonEmptyString(120),
  line: z.string().trim().min(1).max(10000),
  delivery: z.string().max(10000).optional(),
})

export const dialogueCuesSchema = z.array(dialogueCueSchema).max(1000)
