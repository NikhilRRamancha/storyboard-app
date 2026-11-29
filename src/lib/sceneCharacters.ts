import type { CharacterRecord, SceneRecord } from '../types/script'

// A character is in a scene when linked directly, attached to a dialogue cue, or named by a speaker.
export function getSceneCharacters(scene: SceneRecord, characters: CharacterRecord[]) {
  const speakers = new Set(
    scene.dialogueCues.map((cue) => cue.speaker.replace(/\(.*?\)/g, '').trim().toLowerCase()),
  )
  const cueCharacterIds = new Set(scene.dialogueCues.map((cue) => cue.characterId))
  return characters.filter(
    (character) =>
      scene.characterIds?.includes(character.id) ||
      cueCharacterIds.has(character.id) ||
      [character.name, ...(character.aliases ?? [])].some((name) => speakers.has(name.trim().toLowerCase())),
  )
}
