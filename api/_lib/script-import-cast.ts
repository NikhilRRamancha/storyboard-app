export async function resolveSceneCast(
  scene: { cues: { speaker: string }[]; characters: string[] },
  resolveCharacter: (name: string) => Promise<string>,
) {
  const cueCharacterIds: string[] = []
  const characterIds = new Set<string>()
  for (const cue of scene.cues) {
    const id = await resolveCharacter(cue.speaker)
    cueCharacterIds.push(id)
    characterIds.add(id)
  }
  for (const name of scene.characters) {
    characterIds.add(await resolveCharacter(name))
  }
  return { cueCharacterIds, characterIds: [...characterIds] }
}
