import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { permissionsForRole, productionRoles, roleLabel } from '../shared/production-permissions.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { permissionsSchema } from './_lib/production-access.js'
import { listWorkspaceRoles } from './_lib/roles.js'
import { workspaceRolePermissions } from './_lib/schema.js'
import { getWorkspaceMember } from './_lib/workspaces.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  try {
    const workspaceId = z.string().uuid().parse(getStringParam(req, 'workspaceId'))
    if (!(await getWorkspaceMember(userId, workspaceId))?.isAdmin) return res.status(403).json({ error: 'Workspace administrator access is required.' })
    const db = getDatabase()
    if (req.method === 'GET') {
      return res.status(200).json(await listWorkspaceRoles(workspaceId))
    }
    if (req.method === 'POST') {
      const { name } = z.object({ name: z.string().trim().min(1).max(100) }).strict().parse(req.body)
      if (productionRoles.some((role) => roleLabel(role).toLowerCase() === name.toLowerCase())) return res.status(409).json({ error: 'A role with that name already exists.' })
      const role = `custom-${randomUUID().replace(/-/g, '')}`
      const [created] = await db.insert(workspaceRolePermissions)
        .values({ workspaceId, role, name, permissions: permissionsForRole('viewer') })
        .onConflictDoNothing().returning()
      if (!created) return res.status(409).json({ error: 'A role with that name already exists.' })
      return res.status(201).json({ role, name, permissions: created.permissions })
    }
    if (req.method === 'PUT') {
      const input = z.object({ role: z.string().min(1).max(40), permissions: permissionsSchema }).strict().parse(req.body)
      if (!(await listWorkspaceRoles(workspaceId)).some((item) => item.role === input.role)) return res.status(404).json({ error: 'Role not found.' })
      await db.insert(workspaceRolePermissions).values({ workspaceId, ...input })
        .onConflictDoUpdate({ target: [workspaceRolePermissions.workspaceId, workspaceRolePermissions.role], set: { permissions: input.permissions } })
      return res.status(204).end()
    }
    return methodNotAllowed(res, ['GET', 'POST', 'PUT'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
