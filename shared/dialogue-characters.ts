export function dialogueCharacterIds(
  existingIds: readonly string[],
  ...cueLists: ReadonlyArray<ReadonlyArray<{ characterId?: string | null }>>
) {
  return [...new Set([
    ...existingIds,
    ...cueLists.flatMap((cues) => cues.flatMap((cue) => cue.characterId ? [cue.characterId] : [])),
  ])]
}
