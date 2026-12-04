import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { isBuiltinProductionRole, permissionsForRole, permissionsForRoles } from '../../shared/production-permissions.js'
import { getDatabase } from './db.js'
import { acts, projectMemberRoles, projectMembers, scenes, scripts, workspaceMembers, workspaceRolePermissions } from './schema.js'

export const permissionsSchema = z.object({
  viewScript: z.boolean(),
  editScript: z.boolean(),
  viewCharacters: z.boolean(),
  editCharacters: z.boolean(),
  viewWardrobe: z.boolean(),
  editWardrobe: z.boolean(),
  editCallSheet: z.boolean().default(false),
  manageTeam: z.boolean(),
}).strict()

export async function getProjectAccess(userId: string, scriptId: string) {
  const db = getDatabase()
  const [record] = await db.select({
    id: scripts.id,
    title: scripts.title,
    projectType: scripts.projectType,
    workspaceId: scripts.workspaceId,
    ownerUserId: scripts.ownerUserId,
    memberUserId: projectMembers.userId,
    workspaceUserId: workspaceMembers.userId,
    isWorkspaceAdmin: workspaceMembers.isAdmin,
  }).from(scripts)
    .leftJoin(projectMembers, and(eq(projectMembers.scriptId, scripts.id), eq(projectMembers.userId, userId)))
    .leftJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, scripts.workspaceId), eq(workspaceMembers.userId, userId)))
    .where(eq(scripts.id, scriptId)).limit(1)

  if (!record || !record.workspaceUserId || (record.ownerUserId !== userId && !record.memberUserId && !record.isWorkspaceAdmin)) return null
  const roles = record.memberUserId
    ? await db.select({ role: projectMemberRoles.role, permissions: workspaceRolePermissions.permissions })
      .from(projectMemberRoles)
      .leftJoin(workspaceRolePermissions, and(eq(workspaceRolePermissions.workspaceId, record.workspaceId), eq(workspaceRolePermissions.role, projectMemberRoles.role)))
      .where(and(eq(projectMemberRoles.scriptId, scriptId), eq(projectMemberRoles.userId, userId)))
    : []
  const parsedRoles = roles.map(({ role, permissions }) => {
    if (permissions === null && !isBuiltinProductionRole(role)) throw new Error('Project member has an unknown workspace role.')
    return {
      role,
      permissions: permissions === null && isBuiltinProductionRole(role) ? permissionsForRole(role) : permissionsSchema.parse(permissions),
    }
  })
  const permissions = record.ownerUserId === userId
    ? permissionsForRole('project-admin')
    : permissionsForRoles(parsedRoles.map(({ permissions }) => permissions))
  if (record.memberUserId) {
    permissions.viewScript = true
    permissions.viewCharacters = true
    permissions.viewWardrobe = true
  }
  return {
    project: { id: record.id, title: record.title, projectType: record.projectType },
    permissions,
    isOwner: record.ownerUserId === userId,
    canManageProject: record.ownerUserId === userId || Boolean(record.isWorkspaceAdmin) || parsedRoles.some(({ role }) => role === 'project-admin'),
  }
}

export async function getWardrobeScene(userId: string, sceneId: string) {
  const [scene] = await getDatabase().select({ id: scenes.id, scriptId: acts.scriptId })
    .from(scenes).innerJoin(acts, eq(scenes.actId, acts.id))
    .where(eq(scenes.id, sceneId)).limit(1)
  if (!scene || !(await getProjectAccess(userId, scene.scriptId))?.permissions.editWardrobe) return null
  return scene
}
