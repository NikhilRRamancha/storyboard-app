import type { CharacterRecord, SceneRecord } from '../types/script'
import { resolveSpeakerCharacter } from './sceneCharacters'

export async function resolveAssistantCharacters(
  names: string[],
  scenes: SceneRecord[],
  getCharacters: () => CharacterRecord[],
  createCharacter: (name: string) => Promise<CharacterRecord>,
) {
  const pool = [...getCharacters()]
  const byName = new Map<string, CharacterRecord>()
  for (const name of names) {
    const key = name.trim().toLowerCase()
    if (byName.has(key)) continue
    let character = resolveSpeakerCharacter(name, scenes, pool)
    if (!character) {
      character = await createCharacter(name.trim())
      pool.push(character)
    }
    byName.set(key, character)
  }
  return byName
}
