import { and, asc, eq, inArray } from 'drizzle-orm'
import { getDatabase } from './db.js'
import { acts, dialogueCues, scenes, scripts } from './schema.js'

export async function getOwnedScript(userId: string, scriptId: string) {
  const db = getDatabase()
  const [script] = await db
    .select()
    .from(scripts)
    .where(and(eq(scripts.id, scriptId), eq(scripts.ownerUserId, userId)))
    .limit(1)

  return script ?? null
}

export async function getOwnedAct(userId: string, actId: string) {
  const db = getDatabase()
  const [act] = await db
    .select({ act: acts })
    .from(acts)
    .innerJoin(scripts, eq(acts.scriptId, scripts.id))
    .where(and(eq(acts.id, actId), eq(scripts.ownerUserId, userId)))
    .limit(1)

  return act?.act ?? null
}

export async function getOwnedScene(userId: string, sceneId: string) {
  const db = getDatabase()
  const [scene] = await db
    .select({ scene: scenes, scriptId: scripts.id })
    .from(scenes)
    .innerJoin(acts, eq(scenes.actId, acts.id))
    .innerJoin(scripts, eq(acts.scriptId, scripts.id))
    .where(and(eq(scenes.id, sceneId), eq(scripts.ownerUserId, userId)))
    .limit(1)

  return scene ? { ...scene.scene, scriptId: scene.scriptId } : null
}

export async function getFullScript(userId: string, scriptId: string) {
  const script = await getOwnedScript(userId, scriptId)
  if (!script) return null

  const db = getDatabase()
  const scriptActs = await db
    .select()
    .from(acts)
    .where(eq(acts.scriptId, script.id))
    .orderBy(asc(acts.position))

  const actIds = scriptActs.map((act) => act.id)
  const scriptScenes = actIds.length
    ? await db.select().from(scenes).where(inArray(scenes.actId, actIds)).orderBy(asc(scenes.position))
    : []
  const sceneIds = scriptScenes.map((scene) => scene.id)
  const cues = sceneIds.length
    ? await db.select().from(dialogueCues).where(inArray(dialogueCues.sceneId, sceneIds)).orderBy(asc(dialogueCues.seconds), asc(dialogueCues.position))
    : []
  const cuesByScene = new Map<string, typeof cues>()
  for (const cue of cues) {
    const sceneCues = cuesByScene.get(cue.sceneId) ?? []
    sceneCues.push(cue)
    cuesByScene.set(cue.sceneId, sceneCues)
  }

  const scenesByAct = new Map<string, typeof scriptScenes>()
  for (const scene of scriptScenes) {
    const actScenes = scenesByAct.get(scene.actId) ?? []
    actScenes.push(scene)
    scenesByAct.set(scene.actId, actScenes)
  }

  return {
    ...script,
    acts: scriptActs.map((act) => ({
      ...act,
      scenes: (scenesByAct.get(act.id) ?? []).map((scene) => ({
        ...scene,
        dialogueCues: cuesByScene.get(scene.id) ?? [],
      })),
    })),
  }
}
