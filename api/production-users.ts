import { and, asc, count, eq, sql } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { users, workspaceMembers } from './_lib/schema.js'
import { getWorkspaceMember } from './_lib/workspaces.js'

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const workspaceId = z.string().uuid().parse(getStringParam(req, 'workspaceId'))
    const admin = await getWorkspaceMember(userId, workspaceId)
    if (!admin?.isAdmin) return res.status(403).json({ error: 'Workspace administrator access is required.' })
    const db = getDatabase()

    if (req.method === 'GET') {
      const assigned = sql`exists (
        select 1 from scripts s
        where s.workspace_id = ${workspaceId}
          and (s.owner_user_id = ${users.id} or exists (
            select 1 from project_members pm where pm.script_id = s.id and pm.user_id = ${users.id}
          ))
      )`
      const scope = and(eq(workspaceMembers.workspaceId, workspaceId), assigned)
      const pageParam = getStringParam(req, 'page')
      const pageSizeParam = getStringParam(req, 'pageSize')
      let pagination: { page: number; pageSize: number; total: number; totalPages: number } | undefined
      if (pageParam !== undefined || pageSizeParam !== undefined) {
        const input = paginationSchema.parse({ page: pageParam, pageSize: pageSizeParam })
        const [result] = await db.select({ total: count() }).from(users)
          .innerJoin(workspaceMembers, eq(workspaceMembers.userId, users.id)).where(scope)
        const totalPages = Math.max(1, Math.ceil(result.total / input.pageSize))
        pagination = { page: Math.min(input.page, totalPages), pageSize: input.pageSize, total: result.total, totalPages }
      }

      const query = db.select({
        id: users.id,
        name: users.name,
        email: users.email,
        isWorkspaceAdmin: workspaceMembers.isAdmin,
      }).from(users)
        .innerJoin(workspaceMembers, eq(workspaceMembers.userId, users.id))
        .where(scope)
        .orderBy(asc(users.name), asc(users.id))
      const records = pagination
        ? await query.limit(pagination.pageSize).offset((pagination.page - 1) * pagination.pageSize)
        : await query
      return res.status(200).json(pagination ? { items: records, ...pagination } : records)
    }

    if (req.method === 'PATCH') {
      const input = z.object({ userId: z.string().min(1), isAdmin: z.boolean() }).strict().parse(req.body)
      if (input.userId === userId && !input.isAdmin) return res.status(400).json({ error: 'You cannot remove your own workspace administrator access.' })
      const [updated] = await db.update(workspaceMembers).set({ isAdmin: input.isAdmin })
        .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, input.userId)))
        .returning({ id: workspaceMembers.userId })
      if (!updated) return res.status(404).json({ error: 'Workspace member not found.' })
      return res.status(204).end()
    }

    return methodNotAllowed(res, ['GET', 'PATCH'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
