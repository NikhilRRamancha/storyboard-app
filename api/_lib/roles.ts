import { eq } from 'drizzle-orm'
import { isBuiltinProductionRole, permissionsForRole, productionRoles, roleLabel } from '../../shared/production-permissions.js'
import { getDatabase } from './db.js'
import { permissionsSchema } from './production-access.js'
import { workspaceRolePermissions } from './schema.js'

export async function listWorkspaceRoles(workspaceId: string) {
  const saved = await getDatabase().select().from(workspaceRolePermissions).where(eq(workspaceRolePermissions.workspaceId, workspaceId))
  const builtins = productionRoles.map((role) => {
    const definition = saved.find((item) => item.role === role)
    return { role, name: roleLabel(role), permissions: definition ? permissionsSchema.parse(definition.permissions) : permissionsForRole(role) }
  })
  const custom = saved.filter((item) => !isBuiltinProductionRole(item.role)).map((item) => {
    if (!item.name) throw new Error('Custom workspace role has no name.')
    return { role: item.role, name: item.name, permissions: permissionsSchema.parse(item.permissions) }
  })
  return [...builtins, ...custom]
}
