import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'
import {
  getUsageAnalytics,
  getFeatureAdoptionMetrics,
  submitUserFeedback,
} from './_lib/analytics-tracker.js'

const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  feedbackType: z.string().max(50),
  comment: z.string().max(500).optional(),
  eventId: z.string().uuid().optional(),
})

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    if (req.method === 'GET') {
      const action = req.query.action as string | undefined
      const startDate = req.query.startDate ? new Date(req.query.startDate as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) // Last 30 days
      const endDate = req.query.endDate ? new Date(req.query.endDate as string) : new Date()
      const scriptId = req.query.scriptId as string | undefined

      if (action === 'usage') {
        const analytics = await getUsageAnalytics(userId, startDate, endDate, scriptId)
        return res.status(200).json(analytics)
      }

      if (action === 'adoption') {
        const metrics = await getFeatureAdoptionMetrics(userId)
        return res.status(200).json(metrics)
      }

      return res.status(400).json({ error: 'Invalid action parameter. Use "usage" or "adoption".' })
    }

    if (req.method === 'POST') {
      const body = feedbackSchema.parse(req.body)

      await submitUserFeedback(
        userId,
        body.rating,
        body.feedbackType,
        body.eventId,
        body.comment,
      )

      return res.status(201).json({ success: true })
    }

    methodNotAllowed(req, res)
  } catch (error) {
    handleApiError(error, res)
  }
}
