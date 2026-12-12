import type { CharacterRecord, DialogueCueRecord, SceneAction, SceneElement, SceneView } from '../types/script'

export type WritingEntryType = 'dialogue' | 'action' | SceneElement['type']
export type WritingDraft = {
  type: WritingEntryType
  characterId: string
  text: string
  delivery: string
  extension: string
}

export const emptyWritingDraft: WritingDraft = {
  type: 'dialogue', characterId: '', text: '', delivery: '', extension: '',
}

export type SceneWritingBlock =
  | { type: 'dialogue'; cue: DialogueCueRecord }
  | { type: 'action'; action: SceneAction }

export function sceneWritingBlocks(scene: SceneView): SceneWritingBlock[] {
  const cues = [...scene.dialogueCues].sort((left, right) => left.position - right.position)
  const cueIds = new Set(cues.map((cue) => cue.id))
  const lastCueId = cues.at(-1)?.id ?? null
  const actions = scene.actions ?? []
  const atAnchor = (anchorId: string | null): SceneWritingBlock[] => actions
    .filter((action) => (action.afterCueId && !cueIds.has(action.afterCueId) ? lastCueId : action.afterCueId) === anchorId)
    .map((action) => ({ type: 'action', action }))
  return [
    ...atAnchor(null),
    ...cues.flatMap((cue): SceneWritingBlock[] => [{ type: 'dialogue', cue }, ...atAnchor(cue.id)]),
  ]
}

export async function saveWritingEntry(
  scene: SceneView,
  draft: WritingDraft,
  characters: CharacterRecord[],
  saves: {
    dialogue: (scene: SceneView, cue: DialogueCueRecord) => Promise<DialogueCueRecord>
    actions: (scene: SceneView, actions: SceneAction[]) => Promise<boolean>
    elements: (sceneId: string, elements: SceneElement[]) => Promise<boolean>
  },
) {
  const text = draft.text.trim()
  if (!text) throw new Error('Enter text before adding it to the scene.')
  const limit = draft.type === 'dialogue' ? 10000 : draft.type === 'action' ? 5000 : 300
  if (text.length > limit) throw new Error(`This entry must be ${limit} characters or fewer.`)
  if (draft.type === 'dialogue') {
    const character = characters.find((item) => item.id === draft.characterId)
    if (!character) throw new Error('Choose a cast member for this dialogue.')
    await saves.dialogue(scene, {
      id: crypto.randomUUID(),
      sceneId: scene.id,
      position: scene.dialogueCues.length,
      timecode: '00:00',
      seconds: scene.startSeconds,
      speaker: character.name,
      characterId: character.id,
      line: text,
      delivery: draft.delivery.trim(),
      extension: draft.extension,
      audioUrl: null,
      overlapGroupId: null,
      overlapStart: null,
    })
  } else if (draft.type === 'action') {
    const lastCue = [...scene.dialogueCues].sort((left, right) => left.position - right.position).at(-1)
    if (!await saves.actions(scene, [...(scene.actions ?? []), { afterCueId: lastCue?.id ?? null, text }])) {
      throw new Error('Action could not be saved. Your text is still here; try again.')
    }
  } else if (!await saves.elements(scene.id, [...(scene.elements ?? []), { type: draft.type, text }])) {
    throw new Error('Script element could not be saved. Your text is still here; try again.')
  }
}
