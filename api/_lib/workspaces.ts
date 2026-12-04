import { and, eq } from 'drizzle-orm'
import { getDatabase } from './db.js'
import { users, workspaceMembers, workspaces } from './schema.js'

export async function ensurePersonalWorkspace(userId: string) {
  const db = getDatabase()
  return db.transaction(async (tx) => {
    const [user] = await tx.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1)
    if (!user) throw new Error('Authenticated user not found.')
    await tx.insert(workspaces).values({
      name: `${user.name.slice(0, 185)}'s workspace`,
      personalOwnerId: userId,
      createdByUserId: userId,
    }).onConflictDoNothing({ target: workspaces.personalOwnerId })
    const [workspace] = await tx.select().from(workspaces).where(eq(workspaces.personalOwnerId, userId)).limit(1)
    if (!workspace) throw new Error('Could not create personal workspace.')
    await tx.insert(workspaceMembers).values({
      workspaceId: workspace.id,
      userId,
      isAdmin: true,
    }).onConflictDoNothing()
    return workspace
  })
}

export async function getWorkspaceMember(userId: string, workspaceId: string) {
  const [member] = await getDatabase().select().from(workspaceMembers)
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.workspaceId, workspaceId))).limit(1)
  return member
}
