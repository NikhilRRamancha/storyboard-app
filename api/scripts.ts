import { and, desc, eq, or } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { projectMemberRoles, projectMembers, scripts, workspaceMembers } from './_lib/schema.js'
import { createScriptSchema } from './_lib/validation.js'
import { ensurePersonalWorkspace, getWorkspaceMember } from './_lib/workspaces.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const db = getDatabase()

    if (req.method === 'GET') {
      const workspaceId = z.string().uuid().optional().parse(getStringParam(req, 'workspaceId'))
      if (workspaceId && !(await getWorkspaceMember(userId, workspaceId))) return res.status(403).json({ error: 'Workspace access is required.' })
      const result = await db
        .select({ script: scripts, isAdmin: workspaceMembers.isAdmin, member: projectMembers.userId })
        .from(scripts)
        .innerJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, scripts.workspaceId), eq(workspaceMembers.userId, userId)))
        .leftJoin(projectMembers, and(eq(projectMembers.scriptId, scripts.id), eq(projectMembers.userId, userId)))
        .where(and(or(eq(scripts.ownerUserId, userId), eq(projectMembers.userId, userId), eq(workspaceMembers.isAdmin, true)), workspaceId ? eq(scripts.workspaceId, workspaceId) : undefined))
        .orderBy(desc(scripts.updatedAt))
      const roleRecords = await db.select({ scriptId: projectMemberRoles.scriptId, role: projectMemberRoles.role })
        .from(projectMemberRoles).innerJoin(scripts, eq(scripts.id, projectMemberRoles.scriptId))
        .innerJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, scripts.workspaceId), eq(workspaceMembers.userId, userId)))
        .where(and(eq(projectMemberRoles.userId, userId), workspaceId ? eq(scripts.workspaceId, workspaceId) : undefined))
      return res.status(200).json(result.map(({ script, isAdmin, member }) => {
        if (script.ownerUserId === userId) return { ...script, isOwner: true, canManageProject: true, canViewProject: true }
        const roles = roleRecords.filter((item) => item.scriptId === script.id)
        return {
          id: script.id, workspaceId: script.workspaceId, title: script.title, projectType: script.projectType,
          aiVideo: script.aiVideo, runtimeSeconds: script.runtimeSeconds, logline: member ? script.logline : '',
          isOwner: false, canViewWardrobe: Boolean(member), canViewProject: Boolean(member),
          canManageProject: isAdmin || roles.some((item) => item.role === 'project-admin'),
        }
      }))
    }

    if (req.method === 'POST') {
      const input = createScriptSchema.parse(req.body)
      const workspaceId = input.workspaceId ?? (await ensurePersonalWorkspace(userId)).id
      if (!(await getWorkspaceMember(userId, workspaceId))) return res.status(403).json({ error: 'Workspace access is required.' })
      const runtimeSeconds = {
        movie: 120 * 60,
        reel: 2 * 60,
        drama: 60 * 60,
      }[input.projectType]
      const [created] = await db
        .insert(scripts)
        .values({
          ownerUserId: userId,
          workspaceId,
          title: input.title,
          logline: input.logline ?? '',
          projectType: input.projectType,
          aiVideo: input.aiVideo,
          runtimeSeconds: input.runtimeSeconds ?? runtimeSeconds,
        })
        .returning()
      return res.status(201).json(created)
    }

    return methodNotAllowed(res, ['GET', 'POST'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
