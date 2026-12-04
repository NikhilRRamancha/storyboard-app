import { asc, eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { projectMembers, scripts, users, workspaceInvitations, workspaceMembers } from './_lib/schema.js'
import { getWorkspaceMember } from './_lib/workspaces.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  try {
    const workspaceId = z.string().uuid().parse(getStringParam(req, 'workspaceId'))
    const admin = await getWorkspaceMember(userId, workspaceId)
    if (!admin?.isAdmin) return res.status(403).json({ error: 'Workspace administrator access is required.' })
    const db = getDatabase()
    if (req.method === 'GET') {
      const members = await db.select({ id: users.id, name: users.name, email: users.email, role: workspaceMembers.role })
        .from(workspaceMembers).innerJoin(users, eq(users.id, workspaceMembers.userId))
        .where(eq(workspaceMembers.workspaceId, workspaceId)).orderBy(asc(users.name), asc(users.id))
      const projects = await db.select({ id: scripts.id, title: scripts.title, ownerUserId: scripts.ownerUserId })
        .from(scripts).where(eq(scripts.workspaceId, workspaceId)).orderBy(asc(scripts.title), asc(scripts.id))
      const assignments = await db.select({ projectId: projectMembers.scriptId, userId: projectMembers.userId })
        .from(projectMembers).innerJoin(scripts, eq(scripts.id, projectMembers.scriptId))
        .where(eq(scripts.workspaceId, workspaceId))
      const invitations = await db.select({ email: users.email }).from(workspaceInvitations)
        .innerJoin(users, eq(users.id, workspaceInvitations.userId)).where(eq(workspaceInvitations.workspaceId, workspaceId))
      return res.status(200).json({ members, projects, assignments, invitations })
    }
    if (req.method === 'POST') {
      const input = z.object({ email: z.string().trim().email().max(320) }).strict().parse(req.body)
      const [target] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email.toLowerCase())).limit(1)
      if (!target) return res.status(404).json({ error: 'No registered account has that email address.' })
      if (await getWorkspaceMember(target.id, workspaceId)) return res.status(409).json({ error: 'This user is already a workspace member.' })
      const [invitation] = await db.insert(workspaceInvitations).values({ workspaceId, userId: target.id, invitedByUserId: userId })
        .onConflictDoNothing().returning({ userId: workspaceInvitations.userId })
      if (!invitation) return res.status(409).json({ error: 'This user already has a pending invitation.' })
      return res.status(201).json({ message: 'Invitation sent in the app.' })
    }
    return methodNotAllowed(res, ['GET', 'POST'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
