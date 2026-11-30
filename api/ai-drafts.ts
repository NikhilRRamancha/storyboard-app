import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getOwnedScript } from './_lib/access.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { aiDrafts, type AiDraftState } from './_lib/schema.js'
import { assistantScreens } from '../shared/assistant-context.js'

const stageSchema = z.enum(['idea', 'foundation', 'outline', 'scenes'])
const nextStepsSchema = z.array(z.object({
  label: z.string().min(1).max(60),
  prompt: z.string().min(1).max(500),
})).max(4)
const sceneSchema = z.object({
  id: z.string().trim().min(1).max(100),
  title: z.string().trim().max(200).catch(''),
  goal: z.string().trim().max(1000).catch(''),
  action: z.string().trim().max(10000).catch(''),
  durationSeconds: z.number().int().min(1).max(86400).optional(),
})
const stateSchema = z.object({
  stage: stageSchema,
  originalPrompt: z.string().trim().max(4000).catch(''),
  projectType: z.enum(['movie', 'reel', 'drama']),
  genre: z.string().trim().max(120).catch(''),
  tone: z.string().trim().max(300).catch(''),
  loglines: z.array(z.string().trim().min(1).max(10000)).max(20),
  selectedLogline: z.string().trim().max(10000).catch(''),
  titles: z.array(z.string().trim().min(1).max(200)).max(20),
  selectedTitle: z.string().trim().max(200).catch(''),
  awaitingTitleSelection: z.boolean().optional(),
  protagonist: z.string().trim().max(1000).catch(''),
  goal: z.string().trim().max(1000).catch(''),
  opposition: z.string().trim().max(1000).catch(''),
  stakes: z.string().trim().max(1000).catch(''),
  themes: z.array(z.string().trim().min(1).max(200)).max(20),
  acts: z.array(z.object({
    id: z.string().trim().min(1).max(100),
    title: z.string().trim().min(1).max(120),
    scenes: z.array(sceneSchema).max(50),
  })).max(12),
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().max(16000),
  })).max(50),
  nextSteps: nextStepsSchema.default([]),
  chatFollowups: z.object({
    answerId: z.string().uuid(),
    screen: z.enum(assistantScreens),
    episodeId: z.string().uuid().optional(),
    sceneId: z.string().uuid().optional(),
    steps: nextStepsSchema,
  }).nullable().optional(),
})

const createSchema = z.object({ state: stateSchema, scriptId: z.string().uuid().optional() })
const updateSchema = z.object({
  state: stateSchema.optional(),
  scriptId: z.string().uuid().nullable().optional(),
  archived: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one draft field is required.')

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const db = getDatabase()
  const id = getStringParam(req, 'id')
  const scriptId = getStringParam(req, 'scriptId')

  try {
    if (req.method === 'GET') {
      if (id) {
        const [draft] = await db.select().from(aiDrafts)
          .where(and(eq(aiDrafts.id, id), eq(aiDrafts.userId, userId))).limit(1)
        return draft ? res.status(200).json(draft) : res.status(404).json({ error: 'AI draft not found.' })
      }
      const where = scriptId
        ? and(eq(aiDrafts.userId, userId), eq(aiDrafts.scriptId, scriptId), isNull(aiDrafts.archivedAt))
        : and(eq(aiDrafts.userId, userId), isNull(aiDrafts.scriptId), isNull(aiDrafts.archivedAt))
      const drafts = await db.select().from(aiDrafts).where(where).orderBy(desc(aiDrafts.updatedAt)).limit(1)
      return res.status(200).json(drafts[0] ?? null)
    }

    if (req.method === 'POST') {
      const { state, scriptId: newScriptId } = createSchema.parse(req.body)
      if (newScriptId && !(await getOwnedScript(userId, newScriptId))) {
        return res.status(404).json({ error: 'Script not found.' })
      }
      const [created] = await db.insert(aiDrafts).values({ userId, state, scriptId: newScriptId }).returning()
      return res.status(201).json(created)
    }

    if (!id) return res.status(400).json({ error: 'A draft ID is required.' })
    const [owned] = await db.select().from(aiDrafts)
      .where(and(eq(aiDrafts.id, id), eq(aiDrafts.userId, userId))).limit(1)
    if (!owned) return res.status(404).json({ error: 'AI draft not found.' })

    if (req.method === 'PATCH') {
      const input = updateSchema.parse(req.body)
      if (input.scriptId) {
        const script = await getOwnedScript(userId, input.scriptId)
        if (!script) return res.status(404).json({ error: 'Script not found.' })
      }
      const patch: {
        state?: AiDraftState
        scriptId?: string | null
        archivedAt?: Date | null
        updatedAt: Date
      } = { updatedAt: new Date() }
      if (input.state) patch.state = input.state
      if (input.scriptId !== undefined) patch.scriptId = input.scriptId
      if (input.archived !== undefined) patch.archivedAt = input.archived ? new Date() : null
      const [updated] = await db.update(aiDrafts).set(patch).where(eq(aiDrafts.id, id)).returning()
      return res.status(200).json(updated)
    }

    if (req.method === 'DELETE') {
      await db.delete(aiDrafts).where(eq(aiDrafts.id, id))
      return res.status(204).end()
    }
    return methodNotAllowed(res, ['GET', 'POST', 'PATCH', 'DELETE'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
