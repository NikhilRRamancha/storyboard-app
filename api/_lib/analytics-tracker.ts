import { v4 as uuidv4 } from 'crypto'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getDatabase } from './db.js'
import { aiUsageEvents, featureAdoption, userFeedback } from './schema.js'

export interface UsageEvent {
  eventType: string
  model: string
  inputTokens?: number
  outputTokens?: number
  duration?: number
  success?: boolean
  contentLength?: number
}

export async function trackAiUsage(
  userId: string,
  scriptId: string | null,
  event: UsageEvent,
) {
  try {
    const db = getDatabase()
    await db.insert(aiUsageEvents).values({
      id: uuidv4(),
      userId,
      scriptId: scriptId ? scriptId : null,
      eventType: event.eventType,
      model: event.model,
      inputTokens: event.inputTokens,
      outputTokens: event.outputTokens,
      duration: event.duration,
      success: event.success ?? true,
      contentLength: event.contentLength,
    })
  } catch (error) {
    // Silently fail to not interrupt user operations
    console.error('Failed to track AI usage:', error)
  }
}

export async function trackFeatureAdoption(
  userId: string,
  feature: string,
  scriptId?: string | null,
) {
  try {
    const db = getDatabase()
    const existing = await db.query.featureAdoption.findFirst({
      where: (table) =>
        table.userId === userId && table.feature === feature && (scriptId ? table.scriptId === scriptId : !table.scriptId),
    })

    if (existing) {
      await db.update(featureAdoption).set({
        usageCount: (existing.usageCount ?? 0) + 1,
        lastUsedAt: new Date(),
      })
    } else {
      await db.insert(featureAdoption).values({
        id: uuidv4(),
        userId,
        scriptId: scriptId ? scriptId : null,
        feature,
        adoptionDate: new Date(),
        usageCount: 1,
        lastUsedAt: new Date(),
      })
    }
  } catch (error) {
    console.error('Failed to track feature adoption:', error)
  }
}

export async function submitUserFeedback(
  userId: string,
  rating: number,
  feedbackType: string,
  eventId?: string,
  comment?: string,
) {
  try {
    const db = getDatabase()
    await db.insert(userFeedback).values({
      id: uuidv4(),
      userId,
      eventId: eventId ? eventId : null,
      rating: Math.max(1, Math.min(5, rating)),
      feedbackType,
      comment: comment ?? '',
    })
  } catch (error) {
    console.error('Failed to submit user feedback:', error)
  }
}

export async function getUsageAnalytics(
  userId: string,
  startDate: Date,
  endDate: Date,
  scriptId?: string | null,
) {
  try {
    const db = getDatabase()
    const events = await db.query.aiUsageEvents.findMany({
      where: (table) => {
        const conditions = [
          table.userId === userId,
          table.createdAt >= startDate,
          table.createdAt <= endDate,
        ]
        if (scriptId) {
          conditions.push(table.scriptId === scriptId)
        }
        return conditions.reduce((a, b) => a && b)
      },
    })

    const feedbackData = await db.query.userFeedback.findMany({
      where: (table) => table.userId === userId,
    })

    return {
      totalEvents: events.length,
      successRate: events.filter((e) => e.success).length / events.length || 0,
      averageInputTokens: events.reduce((sum, e) => sum + (e.inputTokens ?? 0), 0) / events.length || 0,
      averageOutputTokens: events.reduce((sum, e) => sum + (e.outputTokens ?? 0), 0) / events.length || 0,
      averageDuration: events.reduce((sum, e) => sum + (e.duration ?? 0), 0) / events.length || 0,
      eventsByType: groupBy(events, 'eventType'),
      averageRating: feedbackData.length > 0
        ? feedbackData.reduce((sum, f) => sum + f.rating, 0) / feedbackData.length
        : null,
      totalFeedback: feedbackData.length,
    }
  } catch (error) {
    console.error('Failed to get usage analytics:', error)
    return null
  }
}

export async function getFeatureAdoptionMetrics(userId: string) {
  try {
    const db = getDatabase()
    const features = await db.query.featureAdoption.findMany({
      where: (table) => table.userId === userId,
    })

    return features.map((f) => ({
      feature: f.feature,
      adoptedOn: f.adoptionDate,
      usageCount: f.usageCount,
      lastUsedAt: f.lastUsedAt,
    }))
  } catch (error) {
    console.error('Failed to get feature adoption metrics:', error)
    return []
  }
}

function groupBy<T extends Record<string, unknown>>(items: T[], key: keyof T): Record<string, number> {
  return items.reduce(
    (groups, item) => {
      const groupKey = String(item[key])
      groups[groupKey] = (groups[groupKey] ?? 0) + 1
      return groups
    },
    {} as Record<string, number>,
  )
}
