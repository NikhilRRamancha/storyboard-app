import { and, asc, eq, inArray } from 'drizzle-orm'
import { getDatabase } from './db.js'
import { toDialogueRecord } from './character-storage.js'
import { getProjectAccess } from './production-access.js'
import { acts, characters, dialogueCues, episodes, sceneActions, sceneCharacters, sceneElements, scenes, scripts } from './schema.js'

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

export async function getOwnedEpisode(userId: string, episodeId: string) {
  const db = getDatabase()
  const [episode] = await db
    .select({ episode: episodes })
    .from(episodes)
    .innerJoin(scripts, eq(episodes.scriptId, scripts.id))
    .where(and(eq(episodes.id, episodeId), eq(scripts.ownerUserId, userId)))
    .limit(1)

  return episode?.episode ?? null
}

export async function getOwnedScene(userId: string, sceneId: string) {
  const db = getDatabase()
  const [scene] = await db
    .select({ scene: scenes, scriptId: scripts.id, episodeId: acts.episodeId })
    .from(scenes)
    .innerJoin(acts, eq(scenes.actId, acts.id))
    .innerJoin(scripts, eq(acts.scriptId, scripts.id))
    .where(and(eq(scenes.id, sceneId), eq(scripts.ownerUserId, userId)))
    .limit(1)

  return scene ? { ...scene.scene, scriptId: scene.scriptId, episodeId: scene.episodeId } : null
}

export async function getOwnedDialogueCue(userId: string, cueId: string) {
  const db = getDatabase()
  const [result] = await db
    .select({ cue: dialogueCues, scriptId: scripts.id })
    .from(dialogueCues)
    .innerJoin(scenes, eq(dialogueCues.sceneId, scenes.id))
    .innerJoin(acts, eq(scenes.actId, acts.id))
    .innerJoin(scripts, eq(acts.scriptId, scripts.id))
    .where(and(eq(dialogueCues.id, cueId), eq(scripts.ownerUserId, userId)))
    .limit(1)

  return result ? { ...result.cue, scriptId: result.scriptId } : null
}

export async function getOwnedCharacter(userId: string, characterId: string) {
  const db = getDatabase()
  const [character] = await db
    .select({ character: characters, scriptId: scripts.id })
    .from(characters)
    .innerJoin(scripts, eq(characters.scriptId, scripts.id))
    .where(and(eq(characters.id, characterId), eq(scripts.ownerUserId, userId)))
    .limit(1)

  return character ? { ...character.character, scriptId: character.scriptId } : null
}

export async function getFullScript(userId: string, scriptId: string, episodeId?: string) {
  const script = await getOwnedScript(userId, scriptId)
  if (!script) return null
  return loadFullScript(script, episodeId)
}

export async function getViewableFullScript(userId: string, scriptId: string, episodeId?: string) {
  if (!(await getProjectAccess(userId, scriptId))?.permissions.viewScript) return null
  const [script] = await getDatabase().select().from(scripts).where(eq(scripts.id, scriptId)).limit(1)
  return script ? loadFullScript(script, episodeId) : null
}

async function loadFullScript(script: typeof scripts.$inferSelect, episodeId?: string) {
  const db = getDatabase()
  const scriptEpisodes = script.projectType === 'drama'
    ? await db.select().from(episodes).where(eq(episodes.scriptId, script.id)).orderBy(asc(episodes.position))
    : []

  if (episodeId && (script.projectType !== 'drama' || !scriptEpisodes.some((episode) => episode.id === episodeId))) {
    return null
  }

  const scriptActs = script.projectType === 'drama'
    ? episodeId
      ? await db.select().from(acts)
        .where(and(eq(acts.scriptId, script.id), eq(acts.episodeId, episodeId)))
        .orderBy(asc(acts.position))
      : []
    : await db.select().from(acts).where(eq(acts.scriptId, script.id)).orderBy(asc(acts.position))

  const actIds = scriptActs.map((act) => act.id)
  const scriptScenes = actIds.length
    ? await db.select().from(scenes).where(inArray(scenes.actId, actIds)).orderBy(asc(scenes.position))
    : []
  const sceneIds = scriptScenes.map((scene) => scene.id)
  const cues = sceneIds.length
    ? await db.select().from(dialogueCues).where(inArray(dialogueCues.sceneId, sceneIds)).orderBy(asc(dialogueCues.position))
    : []
  const dialogueRecords = await Promise.all(cues.map(toDialogueRecord))
  const characterLinks = sceneIds.length
    ? await db.select().from(sceneCharacters).where(inArray(sceneCharacters.sceneId, sceneIds))
    : []
  const cuesByScene = new Map<string, Awaited<ReturnType<typeof toDialogueRecord>>[]>()
  for (const cue of dialogueRecords) {
    const sceneCues = cuesByScene.get(cue.sceneId) ?? []
    sceneCues.push(cue)
    cuesByScene.set(cue.sceneId, sceneCues)
  }
  const characterIdsByScene = new Map<string, string[]>()
  const elementRows = sceneIds.length
    ? await db.select().from(sceneElements).where(inArray(sceneElements.sceneId, sceneIds)).orderBy(asc(sceneElements.position))
    : []
  const elementsByScene = new Map<string, { id: string; type: string; text: string }[]>()
  const actionRows = sceneIds.length
    ? await db.select().from(sceneActions).where(inArray(sceneActions.sceneId, sceneIds)).orderBy(asc(sceneActions.position))
    : []
  const actionsByScene = new Map<string, { id: string; afterCueId: string | null; text: string }[]>()
  for (const action of actionRows) {
    const list = actionsByScene.get(action.sceneId) ?? []
    list.push({ id: action.id, afterCueId: action.afterCueId, text: action.text })
    actionsByScene.set(action.sceneId, list)
  }
  for (const element of elementRows) {
    const sceneElementsList = elementsByScene.get(element.sceneId) ?? []
    sceneElementsList.push({ id: element.id, type: element.type, text: element.text })
    elementsByScene.set(element.sceneId, sceneElementsList)
  }
  for (const link of characterLinks) {
    const sceneCharacterIds = characterIdsByScene.get(link.sceneId) ?? []
    sceneCharacterIds.push(link.characterId)
    characterIdsByScene.set(link.sceneId, sceneCharacterIds)
  }

  const scenesByAct = new Map<string, typeof scriptScenes>()
  for (const scene of scriptScenes) {
    const actScenes = scenesByAct.get(scene.actId) ?? []
    actScenes.push(scene)
    scenesByAct.set(scene.actId, actScenes)
  }

  return {
    ...script,
    episodes: scriptEpisodes,
    acts: scriptActs.map((act) => ({
      ...act,
      scenes: (scenesByAct.get(act.id) ?? []).map((scene) => ({
        ...scene,
        characterIds: characterIdsByScene.get(scene.id) ?? [],
        elements: elementsByScene.get(scene.id) ?? [],
        actions: actionsByScene.get(scene.id) ?? [],
        dialogueCues: cuesByScene.get(scene.id) ?? [],
      })),
    })),
  }
}
