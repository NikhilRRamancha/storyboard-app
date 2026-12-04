import { config } from 'dotenv'
import { and, eq } from 'drizzle-orm'
import { acts as starterActs, filmLogline, starterScenes } from '../src/data/scenes.js'
import { dialogueCues as starterDialogue, sceneWindows } from '../src/data/timeline.js'
import { getDatabase } from '../api/_lib/db.js'
import { acts, dialogueCues, scenes, scripts, users } from '../api/_lib/schema.js'
import { ensurePersonalWorkspace } from '../api/_lib/workspaces.js'

config({ path: '.env.local' })
config()

const ownerEmail = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase()
if (!ownerEmail) {
  throw new Error('Set SEED_OWNER_EMAIL to the email address of your registered app account before seeding.')
}

const db = getDatabase()
const [owner] = await db.select({ id: users.id })
  .from(users)
  .where(eq(users.email, ownerEmail))
  .limit(1)

if (!owner) {
  await db.$client.end()
  throw new Error('No matching app account exists. Create an account in the app before seeding the starter script.')
}

const existing = await db.select({ id: scripts.id })
  .from(scripts)
  .where(and(eq(scripts.ownerUserId, owner.id), eq(scripts.title, 'The Perfect Prison')))
  .limit(1)

if (existing.length) {
  console.log('The Perfect Prison is already seeded for this app user; no data was changed.')
  await db.$client.end()
  process.exit(0)
}

const dialogueByScene = new Map<number, typeof starterDialogue>()
const scenePositionsByAct = new Map<string, number>()
for (const cue of starterDialogue) {
  const sceneCues = dialogueByScene.get(cue.sceneId) ?? []
  sceneCues.push(cue)
  dialogueByScene.set(cue.sceneId, sceneCues)
}

const workspace = await ensurePersonalWorkspace(owner.id)
await db.transaction(async (tx) => {
  const [script] = await tx.insert(scripts).values({
    ownerUserId: owner.id,
    workspaceId: workspace.id,
    title: 'The Perfect Prison',
    logline: filmLogline,
    runtimeSeconds: 7200,
  }).returning()

  const createdActs = new Map<string, string>()
  for (const [position, title] of starterActs.entries()) {
    const [act] = await tx.insert(acts).values({
      scriptId: script.id,
      title,
      position,
    }).returning()
    createdActs.set(title, act.id)
  }

  for (const scene of starterScenes) {
    const actId = createdActs.get(scene.act)
    if (!actId) throw new Error(`Missing act for starter scene ${scene.id}: ${scene.act}`)
    const window = sceneWindows[scene.id]
    const scenePosition = scenePositionsByAct.get(scene.act) ?? 0
    scenePositionsByAct.set(scene.act, scenePosition + 1)
    const [createdScene] = await tx.insert(scenes).values({
      actId,
      position: scenePosition,
      startSeconds: window.start,
      durationSeconds: window.end - window.start,
      title: scene.title,
      location: scene.location,
      locationDescription: scene.locationDescription,
      action: scene.action,
      emotion: scene.emotion,
      shot: scene.shot,
      props: scene.props,
      imageUrl: scene.imageUrl,
    }).returning()

    const cues = (dialogueByScene.get(scene.id) ?? []).map((cue, cuePosition) => ({
      sceneId: createdScene.id,
      position: cuePosition,
      timecode: cue.timecode,
      seconds: cue.seconds,
      speaker: cue.speaker,
      line: cue.line,
      delivery: '',
    }))
    if (cues.length) await tx.insert(dialogueCues).values(cues)
  }

  await tx.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, script.id))
})

console.log(`Seeded The Perfect Prison with ${starterActs.length} acts, ${starterScenes.length} scenes, and ${starterDialogue.length} dialogue cues.`)
await db.$client.end()
