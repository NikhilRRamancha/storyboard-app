import { and, asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { AiError, chatCompletion, decryptSecret, encryptSecret, validateProviderUrl, type AiConfig } from './_lib/ai-config.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { userAiSettings } from './_lib/schema.js'

const connectionSchema = z.object({
  provider: z.enum(['openai', 'anthropic', 'gemini', 'openrouter', 'groq', 'ollama', 'custom']),
  baseUrl: z.string().trim().min(1).max(300),
  model: z.string().trim().min(1).max(120),
  chatModel: z.string().trim().max(120).default(''),
  apiKey: z.string().trim().max(500).optional(),
})

const reorderSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(50) })

const keyOptional = (provider: string) => provider === 'ollama' || provider === 'custom'

async function listConnections(userId: string) {
  const rows = await getDatabase().select().from(userAiSettings)
    .where(eq(userAiSettings.userId, userId)).orderBy(asc(userAiSettings.priority), asc(userAiSettings.createdAt))
  return {
    connections: rows.map((row) => ({
      id: row.id,
      provider: row.provider,
      baseUrl: row.baseUrl,
      model: row.model,
      chatModel: row.chatModel,
      hasKey: Boolean(row.apiKeyEncrypted),
      keyHint: row.keyHint,
      verified: Boolean(row.verifiedAt),
      updatedAt: row.updatedAt,
    })),
    configured: rows.length > 0,
    verified: rows.some((row) => row.verifiedAt),
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const db = getDatabase()
    const id = getStringParam(req, 'id')
    const action = getStringParam(req, 'action')
    const owned = async (connectionId: string) => (await db.select().from(userAiSettings)
      .where(and(eq(userAiSettings.id, connectionId), eq(userAiSettings.userId, userId))).limit(1))[0]

    if (req.method === 'GET') return res.status(200).json(await listConnections(userId))

    if (req.method === 'POST' && action === 'test') {
      const input = connectionSchema.parse(req.body)
      const problem = validateProviderUrl(input.baseUrl)
      if (problem) return res.status(400).json({ error: problem })
      const saved = id ? await owned(id) : undefined
      if (id && !saved) return res.status(404).json({ error: 'Connection not found.' })
      const apiKey = input.apiKey || (saved?.apiKeyEncrypted ? decryptSecret(saved.apiKeyEncrypted) : '')
      if (!apiKey && !keyOptional(input.provider)) return res.status(400).json({ error: 'Enter an API key.' })
      const config: AiConfig = {
        baseUrl: input.baseUrl.replace(/\/$/, ''),
        apiKey,
        model: input.model,
        chatModel: input.chatModel || input.model,
        provider: input.provider,
        source: 'user',
      }
      try {
        await chatCompletion([config], {
          purpose: 'parse',
          messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
          temperature: 0,
          maxTokens: 5,
          timeoutMs: 20000,
        })
      } catch (error) {
        if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
        throw error
      }
      // A passing test only counts when it exercised exactly what is saved.
      if (saved && !input.apiKey && saved.provider === input.provider && saved.baseUrl === config.baseUrl
        && saved.model === input.model && saved.chatModel === input.chatModel) {
        await db.update(userAiSettings).set({ verifiedAt: new Date() }).where(eq(userAiSettings.id, saved.id))
      }
      return res.status(200).json(await listConnections(userId))
    }

    if (req.method === 'POST' && action === 'reorder') {
      const { ids } = reorderSchema.parse(req.body)
      await Promise.all(ids.map((connectionId, index) => db.update(userAiSettings).set({ priority: index })
        .where(and(eq(userAiSettings.id, connectionId), eq(userAiSettings.userId, userId)))))
      return res.status(200).json(await listConnections(userId))
    }

    if (req.method === 'POST') {
      const input = connectionSchema.parse(req.body)
      const problem = validateProviderUrl(input.baseUrl)
      if (problem) return res.status(400).json({ error: problem })
      if (!input.apiKey && !keyOptional(input.provider)) return res.status(400).json({ error: 'Enter an API key.' })
      const existing = await db.select({ priority: userAiSettings.priority }).from(userAiSettings).where(eq(userAiSettings.userId, userId))
      const [created] = await db.insert(userAiSettings).values({
        userId,
        priority: existing.reduce((max, row) => Math.max(max, row.priority + 1), 0),
        provider: input.provider,
        baseUrl: input.baseUrl.replace(/\/$/, ''),
        model: input.model,
        chatModel: input.chatModel,
        apiKeyEncrypted: input.apiKey ? encryptSecret(input.apiKey) : '',
        keyHint: input.apiKey ? input.apiKey.slice(-4) : '',
      }).returning({ id: userAiSettings.id })
      return res.status(201).json({ id: created.id, ...(await listConnections(userId)) })
    }

    if (req.method === 'PUT') {
      if (!id) return res.status(400).json({ error: 'A connection ID is required.' })
      const existing = await owned(id)
      if (!existing) return res.status(404).json({ error: 'Connection not found.' })
      const input = connectionSchema.parse(req.body)
      const problem = validateProviderUrl(input.baseUrl)
      if (problem) return res.status(400).json({ error: problem })
      if (!input.apiKey && !existing.apiKeyEncrypted && !keyOptional(input.provider)) return res.status(400).json({ error: 'Enter an API key.' })
      await db.update(userAiSettings).set({
        provider: input.provider,
        baseUrl: input.baseUrl.replace(/\/$/, ''),
        model: input.model,
        chatModel: input.chatModel,
        ...(input.apiKey ? { apiKeyEncrypted: encryptSecret(input.apiKey), keyHint: input.apiKey.slice(-4) } : {}),
        verifiedAt: null,
        updatedAt: new Date(),
      }).where(eq(userAiSettings.id, id))
      return res.status(200).json(await listConnections(userId))
    }

    if (req.method === 'DELETE') {
      if (!id) return res.status(400).json({ error: 'A connection ID is required.' })
      await db.delete(userAiSettings).where(and(eq(userAiSettings.id, id), eq(userAiSettings.userId, userId)))
      return res.status(200).json(await listConnections(userId))
    }

    return methodNotAllowed(res, ['GET', 'POST', 'PUT', 'DELETE'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
