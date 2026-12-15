import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { aiAgentConfigSchema, sameCrewRole } from '../shared/ai-agents.js'
import { directionActionSchema, directionCrewSchema, directionJobSchema } from '../shared/direction-workflow.js'
import { assertDirectionSourceCoverage, directingRoles, validateDirectionPlan } from '../shared/scene-direction.js'
import { compileDirectionPrevis } from '../shared/direction-previs.js'
import { requireUserId } from './_lib/auth.js'
import { AiError, getAiConfigs, notConfiguredMessage } from './_lib/ai-config.js'
import { resolveAgentSkills } from './_lib/ai-skills.js'
import { getProjectAccess } from './_lib/production-access.js'
import { getDatabase } from './_lib/db.js'
import { abortOnDisconnect, getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { loadDirectionContext } from './_lib/direction-context.js'
import { generateDirectionStage, reviseDirectionBeat } from './_lib/direction-generation.js'
import { aiAgents, projectAiAgentAssignments, sceneDirectionJobs, sceneDirectionStates } from './_lib/schema.js'

type JobRow = typeof sceneDirectionJobs.$inferSelect
function publicJob(row: JobRow) {
  return directionJobSchema.parse({ ...row, updatedAt: row.updatedAt.toISOString() })
}
const active = new Map<string, AbortController>()

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const connection = abortOnDisconnect(req, res)
  try {
    const userId = await requireUserId(req, res)
    if (!userId) return
    if (!['GET', 'POST'].includes(req.method ?? '')) return methodNotAllowed(res, ['GET', 'POST'])
    const scriptId = z.string().uuid().parse(getStringParam(req, 'scriptId'))
    const sceneId = z.string().uuid().parse(getStringParam(req, 'sceneId'))
    const episodeId = z.string().uuid().optional().parse(getStringParam(req, 'episodeId') || undefined)
    const access = await getProjectAccess(userId, scriptId)
    if (!access?.permissions.editScript) throw new AiError('Script-edit permission is required to direct this scene.', 403)
    const context = await loadDirectionContext(scriptId, sceneId, episodeId)
    const db = getDatabase()
    res.setHeader('Cache-Control', 'private, no-store')
    const scope = eq(sceneDirectionJobs.sceneId, sceneId)
    const [state] = await db.select().from(sceneDirectionStates).where(eq(sceneDirectionStates.sceneId, sceneId)).limit(1)
    const assigned = await db.select({ agent: aiAgents }).from(projectAiAgentAssignments)
      .innerJoin(aiAgents, eq(aiAgents.id, projectAiAgentAssignments.agentId))
      .where(eq(projectAiAgentAssignments.scriptId, scriptId))

    if (req.method === 'GET') {
      const recent = await db.select().from(sceneDirectionJobs).where(scope).orderBy(desc(sceneDirectionJobs.updatedAt)).limit(15)
      const [inProgress] = await db.select().from(sceneDirectionJobs).where(and(scope, inArray(sceneDirectionJobs.status, ['pending', 'running']))).orderBy(desc(sceneDirectionJobs.updatedAt)).limit(1)
      if (inProgress && !recent.some((job) => job.id === inProgress.id)) recent.push(inProgress)
      if (state?.approvedId && !recent.some((job) => job.id === state.approvedId)) {
        const [approved] = await db.select().from(sceneDirectionJobs).where(and(scope, eq(sceneDirectionJobs.id, state.approvedId))).limit(1)
        if (approved) recent.push(approved)
      }
      const profiles = await Promise.all(assigned.map(async ({ agent }) => {
        const skills = await resolveAgentSkills(agent.ownerUserId, agent.role, agent.skillIds)
        return { id: agent.id, name: agent.name, role: agent.role, skillCount: skills.length }
      }))
      return res.status(200).json({ ...context, profiles, jobs: recent.map(publicJob), approvedId: state?.approvedId ?? null, revision: state?.revision ?? 0 })
    }

    const input = directionActionSchema.parse(req.body)
    if (input.action === 'start') {
      if (input.fingerprint !== context.fingerprint) throw new AiError('The screenplay changed. Reload and review its latest version before directing.', 409)
      if (input.expectedRevision !== (state?.revision ?? 0)) throw new AiError('Approved direction changed. Reload before starting another run.', 409)
      const crew = await Promise.all(directingRoles.map(async (role) => {
        const options = assigned.filter(({ agent }) => input.profileIds.includes(agent.id) && sameCrewRole(agent.role, role))
        if (options.length !== 1) throw new AiError(`Choose one assigned ${role} profile.`, 422)
        const agent = options[0].agent
        const config = aiAgentConfigSchema.parse({
          name: agent.name, role: agent.role, description: agent.description, instructions: agent.instructions,
          skills: agent.skills, skillIds: agent.skillIds, preferences: agent.preferences,
        })
        const skills = await resolveAgentSkills(agent.ownerUserId, role, config.skillIds)
        if (!skills.length) throw new AiError(`Add and select reusable skills for ${agent.name} before directing.`, 422)
        return directionCrewSchema.parse({
          id: agent.id, name: agent.name, role, instructions: config.instructions, preferences: config.preferences,
          skills: skills.map((skill) => ({ id: skill.id, name: skill.name, instructions: skill.instructions })),
        })
      }))
      if (new Set(input.profileIds).size !== 4) throw new AiError('Choose a distinct profile for each crew role.', 422)
      const [job] = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${sceneId}))`)
        const [currentState] = await tx.select().from(sceneDirectionStates).where(eq(sceneDirectionStates.sceneId, sceneId)).limit(1)
        if ((currentState?.revision ?? 0) !== input.expectedRevision) throw new AiError('Approved direction changed. Reload before starting another run.', 409)
        const fresh = await loadDirectionContext(scriptId, sceneId, episodeId, tx)
        if (fresh.fingerprint !== input.fingerprint) throw new AiError('The screenplay changed before directing started. Reload the scene.', 409)
        const [running] = await tx.select().from(sceneDirectionJobs).where(and(scope, inArray(sceneDirectionJobs.status, ['pending', 'running']))).limit(1)
        if (running) throw new AiError('Resume or cancel the current directing run before starting another.', 409)
        const [latest] = await tx.select().from(sceneDirectionJobs).where(scope).orderBy(desc(sceneDirectionJobs.updatedAt)).limit(1)
        const [approved] = currentState?.approvedId
          ? await tx.select().from(sceneDirectionJobs).where(and(scope, eq(sceneDirectionJobs.id, currentState.approvedId))).limit(1)
          : []
        if ([latest, approved].some((item) => item?.sourceFingerprint === fresh.fingerprint && item.plan
          && (item.plan.beats.some((beat) => beat.locked) || item.plan.shots.some((shot) => shot.locked)))) {
          throw new AiError('This scene has pinned direction. Refine individual beats, or explicitly unlock and approve them before a full rerun.', 409)
        }
        return tx.insert(sceneDirectionJobs).values({
          userId, sceneId, source: context.source, sourceFingerprint: context.fingerprint, crew,
        }).returning()
      })
      return res.status(201).json({ job: publicJob(job) })
    }

    const [job] = await db.select().from(sceneDirectionJobs).where(and(scope, eq(sceneDirectionJobs.id, input.jobId))).limit(1)
    if (!job) throw new AiError('Direction draft not found.', 404)
    if (input.action === 'cancel') {
      const versionMatches = job.version === input.version || (job.status === 'running' && job.version === input.version + 1)
      if (!versionMatches || !['pending', 'running', 'failed'].includes(job.status)) throw new AiError('This run changed. Reload its status before cancelling.', 409)
      const [cancelled] = await db.update(sceneDirectionJobs).set({
        status: 'cancelled', error: 'Directing cancelled. Validated checkpoints were retained.', version: job.version + 1, updatedAt: new Date(),
      }).where(and(scope, eq(sceneDirectionJobs.id, job.id), eq(sceneDirectionJobs.version, job.version))).returning()
      if (!cancelled) throw new AiError('This run changed while cancelling. Reload its status.', 409)
      active.get(job.id)?.abort()
      return res.status(200).json({ job: publicJob(cancelled) })
    }
    if (job.sourceFingerprint !== context.fingerprint) throw new AiError('The screenplay or surrounding scene context changed. Keep this revision for reference and generate a new directed draft.', 409)

    if (input.action === 'fork') {
      if (job.status !== 'approved' || job.version !== input.version || !job.plan) throw new AiError('Choose an approved direction to edit.', 409)
      const [draft] = await db.insert(sceneDirectionJobs).values({
        userId, sceneId, source: job.source, sourceFingerprint: job.sourceFingerprint,
        crew: job.crew, plan: job.plan, work: job.plan, stage: 4, status: 'draft',
      }).returning()
      return res.status(201).json({ job: publicJob(draft) })
    }
    if (input.action === 'compile') {
      if (job.status !== 'approved' || state?.approvedId !== job.id || !job.plan) throw new AiError('Approve this direction revision before opening its Previs.', 409)
      const generation = compileDirectionPrevis(job.plan, context.source)
      return res.status(200).json({
        ...generation,
        document: {
          ...generation.document,
          direction: {
            jobId: job.id, sourceFingerprint: job.sourceFingerprint, revision: job.version,
            diverged: false, lockedShotIds: job.plan.shots.filter((shot) => shot.locked
              || shot.beatIds.some((id) => job.plan!.beats.some((beat) => beat.id === id && beat.locked))).map((shot) => shot.id),
            shotLinks: job.plan.shots.map((shot) => ({ shotId: shot.id, beatIds: shot.beatIds })),
          },
        },
      })
    }
    if (input.action === 'approve' || input.action === 'restore') {
      if (input.action === 'approve' && (job.status !== 'draft' || job.version !== input.version)) throw new AiError('This directed draft changed. Reload before approving.', 409)
      if (input.action === 'restore' && (job.status !== 'approved' || input.fingerprint !== context.fingerprint)) throw new AiError('Choose a previously approved revision compatible with the current script.', 409)
      const plan = input.action === 'approve' ? input.plan : job.plan
      if (!plan) throw new AiError('This run has no complete direction plan.', 422)
      try {
        validateDirectionPlan(plan, context.source, context.sourceIds.map((entry) => entry.id))
        assertDirectionSourceCoverage(plan.beats, context.sourceIds.map((entry) => entry.id))
        compileDirectionPrevis(plan, context.source)
      } catch (error) {
        throw new AiError(`Invalid direction: ${error instanceof Error ? error.message : 'The plan could not be compiled.'}`, 422)
      }
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${sceneId}))`)
        const fresh = await loadDirectionContext(scriptId, sceneId, episodeId, tx)
        if (fresh.fingerprint !== job.sourceFingerprint) throw new AiError('The screenplay changed before approval. Reload the scene.', 409)
        await tx.insert(sceneDirectionStates).values({ sceneId }).onConflictDoNothing()
        const [current] = await tx.select().from(sceneDirectionStates).where(eq(sceneDirectionStates.sceneId, sceneId)).limit(1)
        if (current.revision !== input.expectedRevision) throw new AiError('Another direction revision was approved. Reload before applying.', 409)
        const [approved] = input.action === 'restore'
          ? await tx.insert(sceneDirectionJobs).values({
            userId, sceneId, source: job.source, sourceFingerprint: job.sourceFingerprint, crew: job.crew,
            plan, stage: 4, status: 'approved',
          }).returning()
          : await tx.update(sceneDirectionJobs).set({
            plan, status: 'approved', version: job.version + 1, updatedAt: new Date(),
          }).where(and(scope, eq(sceneDirectionJobs.id, job.id), eq(sceneDirectionJobs.version, job.version), eq(sceneDirectionJobs.status, 'draft'))).returning()
        if (!approved) throw new AiError('This draft changed before approval.', 409)
        const [next] = await tx.update(sceneDirectionStates).set({
          approvedId: approved.id, revision: current.revision + 1, updatedAt: new Date(),
        }).where(and(eq(sceneDirectionStates.sceneId, sceneId), eq(sceneDirectionStates.revision, current.revision))).returning()
        if (!next) throw new AiError('Direction approval conflicted. Reload before applying.', 409)
        return { job: publicJob(approved), approvedId: approved.id, revision: next.revision }
      }, { isolationLevel: 'serializable' })
      return res.status(200).json(result)
    }

    if (input.action === 'revise') {
      if (!job.plan || job.version !== input.version || !['draft', 'approved'].includes(job.status)) throw new AiError('Choose a complete direction draft before revising a beat.', 409)
      const configs = await getAiConfigs(userId)
      if (!configs.length) throw new AiError(notConfiguredMessage, 503)
      const plan = await reviseDirectionBeat(job.plan, input.beatId, input.prompt, job.crew, context.source,
        context.sourceIds.map((entry) => entry.id), configs, connection.signal)
      connection.signal.throwIfAborted()
      const [revised] = await db.insert(sceneDirectionJobs).values({
        userId, sceneId, source: job.source, sourceFingerprint: job.sourceFingerprint, crew: job.crew, plan, stage: 4, status: 'draft',
      }).returning()
      return res.status(200).json({ job: publicJob(revised) })
    }

    if (job.version !== input.version || job.stage >= 4) throw new AiError('This run advanced. Reload its checkpoint before resuming.', 409)
    if (job.status === 'running' && Date.now() - job.updatedAt.getTime() < 120000) throw new AiError('This crew role is still running. Cancel it or wait for its result.', 409)
    if (job.attempts >= 3) throw new AiError('This role reached its retry limit. Cancel this run and start a new one after reviewing the error.', 422)
    if (!['pending', 'failed', 'cancelled', 'running'].includes(job.status)) throw new AiError('This run cannot be resumed.', 409)
    const configs = await getAiConfigs(userId)
    if (!configs.length) throw new AiError(notConfiguredMessage, 503)
    const [claimed] = await db.update(sceneDirectionJobs).set({
      status: 'running', attempts: job.attempts + 1, error: '', version: job.version + 1, updatedAt: new Date(),
    }).where(and(scope, eq(sceneDirectionJobs.id, job.id), eq(sceneDirectionJobs.version, job.version))).returning()
    if (!claimed) throw new AiError('This role was started elsewhere. Reload its checkpoint.', 409)
    const controller = new AbortController()
    active.set(job.id, controller)
    const signal = AbortSignal.any([connection.signal, controller.signal])
    try {
      const work = await generateDirectionStage(job.stage, job.crew, context.source, context.sourceIds, context.surrounding,
        job.work ?? {}, configs, signal)
      signal.throwIfAborted()
      const fresh = await loadDirectionContext(scriptId, sceneId, episodeId)
      if (fresh.fingerprint !== job.sourceFingerprint) throw new AiError('The screenplay changed during generation. Start a new draft using the latest script.', 409)
      const plan = job.stage >= 2 ? directionJobSchema.shape.plan.unwrap().parse(work) : null
      const [updated] = await db.update(sceneDirectionJobs).set({
        work, plan, status: job.stage === 3 ? 'draft' : 'pending', stage: job.stage + 1,
        attempts: 0, version: claimed.version + 1, updatedAt: new Date(),
      }).where(and(scope, eq(sceneDirectionJobs.id, job.id), eq(sceneDirectionJobs.version, claimed.version), eq(sceneDirectionJobs.status, 'running'))).returning()
      if (!updated) throw new AiError('This run was cancelled or changed. Its late result was not applied.', 409)
      return res.status(200).json({ job: publicJob(updated) })
    } catch (error) {
      const message = signal.aborted ? 'Directing cancelled. Validated checkpoints were retained.'
        : error instanceof Error ? error.message.slice(0, 3000) : 'The crew role failed.'
      await db.update(sceneDirectionJobs).set({
        status: signal.aborted ? 'cancelled' : 'failed', error: message, version: claimed.version + 1, updatedAt: new Date(),
      }).where(and(scope, eq(sceneDirectionJobs.id, job.id), eq(sceneDirectionJobs.version, claimed.version), eq(sceneDirectionJobs.status, 'running')))
      throw error
    } finally { if (active.get(job.id) === controller) active.delete(job.id) }
  } catch (error) {
    if (connection.signal.aborted) return
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
    const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : error
    const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined
    if (code === '42P01') {
      return res.status(503).json({ error: 'Scene directing needs database migrations before it can run. Review and test pending migrations on an isolated database branch before applying them.' })
    }
    if (code === '40001') {
      return res.status(409).json({ error: 'The scene changed during this request. Reload direction before retrying.' })
    }
    return handleApiError(error, res)
  } finally { connection.dispose() }
}
