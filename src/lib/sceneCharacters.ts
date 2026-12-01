import type { CharacterRecord, DialogueCueRecord, SceneRecord } from '../types/script'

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

function normalizedName(name: string) {
  return name.replace(/\(.*?\)/g, '').trim().toLocaleLowerCase()
}

export function speakerMatchesCharacter(speaker: string, character: CharacterRecord) {
  const name = normalizedName(speaker)
  return [character.name, ...character.aliases].some((item) => normalizedName(item) === name)
}

export function characterMatchesCue(character: CharacterRecord, cue: DialogueCueRecord) {
  return cue.characterId === character.id || (!cue.characterId && speakerMatchesCharacter(cue.speaker, character))
}

export function characterHasDialogue(scene: SceneRecord, character: CharacterRecord) {
  return scene.dialogueCues.some((cue) => characterMatchesCue(character, cue))
}

export function resolveSpeakerCharacter(speaker: string, scenes: SceneRecord[], characters: CharacterRecord[]) {
  const cues = scenes.flatMap((scene) => scene.dialogueCues.filter((cue) => cue.speaker === speaker))
  const ids = new Set(cues.flatMap((cue) => cue.characterId ? [cue.characterId] : []))
  if (ids.size > 1) throw new Error(`More than one character uses the voice "${speaker}". Choose a character on the character board instead.`)
  if (ids.size === 1) {
    const character = characters.find((item) => ids.has(item.id))
    if (!character) throw new Error(`The character for "${speaker}" is not available in this storyboard.`)
    return character
  }
  const matches = characters.filter((character) => speakerMatchesCharacter(speaker, character))
  if (matches.length > 1) throw new Error(`More than one character matches "${speaker}". Choose a character on the character board instead.`)
  return matches[0]
}
