import { and, asc, eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { getProjectAccess } from './_lib/production-access.js'
import { listWorkspaceRoles } from './_lib/roles.js'
import { projectMemberRoles, projectMembers, scripts, users, workspaceMembers } from './_lib/schema.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  try {
    const projectId = z.string().uuid().parse(getStringParam(req, 'projectId'))
    const access = await getProjectAccess(userId, projectId)
    if (!access?.canManageProject) return res.status(403).json({ error: 'Project administrator access is required.' })
    const db = getDatabase()
    const [project] = await db.select({ workspaceId: scripts.workspaceId, ownerUserId: scripts.ownerUserId }).from(scripts).where(eq(scripts.id, projectId)).limit(1)
    if (!project) return res.status(404).json({ error: 'Project not found.' })
    if (req.method === 'GET') {
      const members = await db.select({ id: users.id, name: users.name, email: users.email, assigned: projectMembers.userId })
        .from(workspaceMembers).innerJoin(users, eq(users.id, workspaceMembers.userId))
        .leftJoin(projectMembers, and(eq(projectMembers.userId, users.id), eq(projectMembers.scriptId, projectId)))
        .where(eq(workspaceMembers.workspaceId, project.workspaceId)).orderBy(asc(users.name), asc(users.id))
      const roles = await db.select().from(projectMemberRoles).where(eq(projectMemberRoles.scriptId, projectId))
      return res.status(200).json({
        project: access.project,
        roles: (await listWorkspaceRoles(project.workspaceId)).map(({ role, name }) => ({ role, name })),
        members: members.map((member) => ({
          id: member.id, name: member.name, email: member.email,
          isOwner: member.id === project.ownerUserId,
          assigned: Boolean(member.assigned) || member.id === project.ownerUserId,
          roles: roles.filter((role) => role.userId === member.id).map((role) => role.role),
        })),
      })
    }
    if (req.method === 'PUT' || req.method === 'DELETE') {
      const input = z.object({
        userId: z.string().min(1),
        roles: z.array(z.string().min(1).max(40)).min(1).max(100).refine((roles) => new Set(roles).size === roles.length).optional(),
      }).strict().parse(req.body)
      if (req.method === 'PUT' && !input.roles) return res.status(400).json({ error: 'At least one role is required.' })
      if (input.roles) {
        const available = new Set((await listWorkspaceRoles(project.workspaceId)).map(({ role }) => role))
        if (input.roles.some((role) => !available.has(role))) return res.status(400).json({ error: 'A role is not available in this workspace.' })
      }
      if (input.userId === project.ownerUserId) return res.status(400).json({ error: 'The project owner cannot be changed.' })
      const [member] = await db.select({ userId: workspaceMembers.userId }).from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, project.workspaceId), eq(workspaceMembers.userId, input.userId))).limit(1)
      if (!member) return res.status(404).json({ error: 'Workspace member not found.' })
      if (req.method === 'DELETE') {
        await db.delete(projectMembers).where(and(eq(projectMembers.scriptId, projectId), eq(projectMembers.userId, input.userId)))
      } else {
        const roles = input.roles!
        await db.transaction(async (tx) => {
          await tx.insert(projectMembers).values({ scriptId: projectId, userId: input.userId }).onConflictDoNothing()
          await tx.delete(projectMemberRoles).where(and(eq(projectMemberRoles.scriptId, projectId), eq(projectMemberRoles.userId, input.userId)))
          await tx.insert(projectMemberRoles).values(roles.map((role) => ({ scriptId: projectId, userId: input.userId, role })))
        })
      }
      return res.status(204).end()
    }
    return methodNotAllowed(res, ['GET', 'PUT', 'DELETE'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
