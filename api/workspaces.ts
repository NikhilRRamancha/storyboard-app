import { and, asc, eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'
import { workspaceInvitations, workspaceMembers, workspaces } from './_lib/schema.js'
import { ensurePersonalWorkspace } from './_lib/workspaces.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  try {
    const db = getDatabase()
    if (req.method === 'GET') {
      await ensurePersonalWorkspace(userId)
      const memberships = await db.select({
        id: workspaces.id, name: workspaces.name, isAdmin: workspaceMembers.isAdmin,
        isPersonal: workspaces.personalOwnerId,
      }).from(workspaceMembers).innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
        .where(eq(workspaceMembers.userId, userId)).orderBy(asc(workspaces.createdAt), asc(workspaces.id))
      const invitations = await db.select({ id: workspaces.id, name: workspaces.name })
        .from(workspaceInvitations).innerJoin(workspaces, eq(workspaces.id, workspaceInvitations.workspaceId))
        .where(eq(workspaceInvitations.userId, userId)).orderBy(asc(workspaces.name), asc(workspaces.id))
      return res.status(200).json({ workspaces: memberships.map((item) => ({ ...item, isPersonal: item.isPersonal === userId })), invitations })
    }
    if (req.method === 'POST') {
      const input = z.object({ name: z.string().trim().min(1).max(200) }).strict().parse(req.body)
      const workspace = await db.transaction(async (tx) => {
        const [created] = await tx.insert(workspaces).values({ name: input.name, createdByUserId: userId }).returning()
        await tx.insert(workspaceMembers).values({ workspaceId: created.id, userId, isAdmin: true })
        return created
      })
      return res.status(201).json({ id: workspace.id, name: workspace.name, isAdmin: true, isPersonal: false })
    }
    if (req.method === 'PATCH') {
      const input = z.object({ workspaceId: z.string().uuid(), action: z.enum(['accept', 'decline']) }).strict().parse(req.body)
      const accepted = await db.transaction(async (tx) => {
        const [invitation] = await tx.select().from(workspaceInvitations)
          .where(and(eq(workspaceInvitations.workspaceId, input.workspaceId), eq(workspaceInvitations.userId, userId))).for('update')
        if (!invitation) return false
        if (input.action === 'accept') {
          await tx.insert(workspaceMembers).values({ workspaceId: input.workspaceId, userId }).onConflictDoNothing()
        }
        await tx.delete(workspaceInvitations)
          .where(and(eq(workspaceInvitations.workspaceId, input.workspaceId), eq(workspaceInvitations.userId, userId)))
        return true
      })
      if (!accepted) return res.status(404).json({ error: 'Invitation not found.' })
      return res.status(204).end()
    }
    return methodNotAllowed(res, ['GET', 'POST', 'PATCH'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
