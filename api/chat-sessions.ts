import { v4 as uuidv4 } from 'crypto'
import { and, eq, desc } from 'drizzle-orm'
import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getOwnedScript } from './_lib/access.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { chatSessions, scripts } from './_lib/schema.js'

const createSessionSchema = z.object({
  scriptId: z.string().uuid(),
}).strict()

const updateSessionSchema = z.object({
  archived: z.boolean().optional(),
}).strict()

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const db = getDatabase()
    const sessionId = getStringParam(req, 'sessionId')
    const scriptId = getStringParam(req, 'scriptId')

    if (req.method === 'GET') {
      if (sessionId) {
        // Get a specific chat session
        const session = await db.query.chatSessions.findFirst({
          where: and(
            eq(chatSessions.id, sessionId),
            eq(chatSessions.userId, userId),
          ),
        })

        return session
          ? res.status(200).json(session)
          : res.status(404).json({ error: 'Session not found' })
      }

      // List sessions for a script
      if (scriptId) {
        const ownedScript = await getOwnedScript(userId, scriptId)
        if (!ownedScript) return res.status(404).json({ error: 'Script not found' })

        const sessions = await db.select().from(chatSessions)
          .where(and(
            eq(chatSessions.userId, userId),
            eq(chatSessions.scriptId, scriptId),
          ))
          .orderBy(desc(chatSessions.updatedAt))

        return res.status(200).json(sessions)
      }

      // List all sessions for user
      const allSessions = await db.select().from(chatSessions)
        .where(eq(chatSessions.userId, userId))
        .orderBy(desc(chatSessions.updatedAt))

      return res.status(200).json(allSessions)
    }

    if (req.method === 'POST') {
      const body = createSessionSchema.parse(req.body)

      // Verify user owns the script
      const ownedScript = await getOwnedScript(userId, body.scriptId)
      if (!ownedScript) return res.status(404).json({ error: 'Script not found' })

      // Create new session
      const id = uuidv4()
      const now = new Date()

      const newSession = {
        id,
        userId,
        scriptId: body.scriptId,
        projectName: ownedScript.title,
        archived: false,
        createdAt: now,
        updatedAt: now,
      }

      await db.insert(chatSessions).values(newSession)

      return res.status(201).json(newSession)
    }

    if (req.method === 'PUT') {
      if (!sessionId) {
        return res.status(400).json({ error: 'Session ID is required' })
      }

      const body = updateSessionSchema.parse(req.body)

      // Verify session belongs to user
      const session = await db.query.chatSessions.findFirst({
        where: and(
          eq(chatSessions.id, sessionId),
          eq(chatSessions.userId, userId),
        ),
      })

      if (!session) {
        return res.status(404).json({ error: 'Session not found' })
      }

      // Update session
      await db.update(chatSessions).set({
        archived: body.archived ?? session.archived,
        updatedAt: new Date(),
      }).where(eq(chatSessions.id, sessionId))

      const updated = await db.query.chatSessions.findFirst({
        where: eq(chatSessions.id, sessionId),
      })

      return res.status(200).json(updated)
    }

    if (req.method === 'DELETE') {
      if (!sessionId) {
        return res.status(400).json({ error: 'Session ID is required' })
      }

      // Verify session belongs to user
      const session = await db.query.chatSessions.findFirst({
        where: and(
          eq(chatSessions.id, sessionId),
          eq(chatSessions.userId, userId),
        ),
      })

      if (!session) {
        return res.status(404).json({ error: 'Session not found' })
      }

      // Delete session (cascade deletes messages)
      await db.delete(chatSessions).where(eq(chatSessions.id, sessionId))

      return res.status(204).end()
    }

    methodNotAllowed(req, res)
  } catch (error) {
    handleApiError(error, res)
  }
}
