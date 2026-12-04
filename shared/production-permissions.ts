export const productionRoles = [
  'project-admin',
  'script-writer',
  'wardrobe',
  'director',
  'producer',
  'cinematographer',
  'production-designer',
  'casting',
  'makeup',
  'sound',
  'editor',
  'visual-effects',
  'actor',
  'viewer',
] as const

export type BuiltinProductionRole = typeof productionRoles[number]
export type ProductionRole = string

export function isBuiltinProductionRole(role: string): role is BuiltinProductionRole {
  return productionRoles.some((item) => item === role)
}

export const permissionKeys = [
  'viewScript',
  'editScript',
  'viewCharacters',
  'editCharacters',
  'viewWardrobe',
  'editWardrobe',
  'editCallSheet',
  'manageTeam',
] as const

export type PermissionKey = typeof permissionKeys[number]
export type ProductionPermissions = Record<PermissionKey, boolean>
export type PermissionOverrides = Partial<ProductionPermissions>

export function roleLabel(role: ProductionRole) {
  return role.split('-').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ')
}

const viewOnly: ProductionPermissions = {
  viewScript: true,
  editScript: false,
  viewCharacters: true,
  editCharacters: false,
  viewWardrobe: true,
  editWardrobe: false,
  editCallSheet: false,
  manageTeam: false,
}

export function permissionsForRole(role: BuiltinProductionRole): ProductionPermissions {
  if (role === 'project-admin') {
    return {
      viewScript: true, editScript: true,
      viewCharacters: true, editCharacters: true,
      viewWardrobe: true, editWardrobe: true,
      editCallSheet: true,
      manageTeam: true,
    }
  }
  if (role === 'script-writer') {
    return { ...viewOnly, editScript: true }
  }
  if (role === 'wardrobe') {
    return { ...viewOnly, editWardrobe: true }
  }
  return { ...viewOnly }
}

export function permissionsForRoles(roles: ProductionPermissions[]): ProductionPermissions {
  return Object.fromEntries(permissionKeys.map((key) => [key, roles.some((role) => role[key])])) as ProductionPermissions
}
