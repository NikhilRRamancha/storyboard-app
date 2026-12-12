import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyWritingDraft, saveWritingEntry, sceneWritingBlocks } from '../src/lib/scene-writing'
import type { CharacterRecord, DialogueCueRecord, SceneAction, SceneElement, SceneView } from '../src/types/script'

const character: CharacterRecord = {
  id: 'cast', scriptId: 'project', episodeId: null, position: 0, name: 'Becky',
  aliases: [], category: 'main', gender: '', age: '', description: '', height: '',
  build: '', mannerisms: '', photoUrl: null, voiceUrl: null,
}
const cue: DialogueCueRecord = {
  id: 'first', sceneId: 'scene', position: 0, timecode: '00:00', seconds: 90,
  speaker: 'Becky', characterId: 'cast', line: 'Hello', delivery: '',
  audioUrl: null, overlapGroupId: null, overlapStart: null,
}
const scene: SceneView = {
  id: 'scene', actId: 'act', act: 'Act I', position: 0, startSeconds: 90,
  durationSeconds: 60, title: 'Arrival', location: 'Room', locationDescription: '',
  action: '', emotion: '', shot: '', camera: '', props: [], imageUrl: '',
  dialogueCues: [{ ...cue, id: 'last', position: 1 }, cue],
  actions: [{ afterCueId: null, text: 'The door opens.' }],
  elements: [{ type: 'shot', text: 'WIDE' }],
}

test('full scene script orders dialogue and keeps anchored and orphaned actions visible', () => {
  const blocks = sceneWritingBlocks({
    ...scene,
    actions: [
      { afterCueId: 'first', text: 'She waves.' },
      { afterCueId: null, text: 'The door opens.' },
      { afterCueId: 'deleted', text: 'The door closes.' },
    ],
  })
  assert.deepEqual(blocks.map((block) => block.type === 'dialogue' ? block.cue.id : block.action.text), [
    'The door opens.', 'first', 'She waves.', 'last', 'The door closes.',
  ])
  assert.equal(sceneWritingBlocks({ ...scene, dialogueCues: [], actions: [{ afterCueId: 'deleted', text: 'Still visible' }] }).length, 1)
})

test('writing dialogue saves cast linkage, delivery, and scene timing without an overlap group', async () => {
  let saved: DialogueCueRecord | undefined
  const saves = {
    dialogue: async (_scene: SceneView, next: DialogueCueRecord) => { saved = next; return next },
    actions: async () => { throw new Error('Unexpected action save') },
    elements: async () => { throw new Error('Unexpected element save') },
  }
  await saveWritingEntry(scene, { ...emptyWritingDraft, characterId: character.id, text: '  Welcome.  ', delivery: ' softly ', extension: 'V.O.' }, [character], saves)
  assert.ok(saved)
  assert.equal(saved.characterId, character.id)
  assert.equal(saved.speaker, character.name)
  assert.equal(saved.line, 'Welcome.')
  assert.equal(saved.delivery, 'softly')
  assert.equal(saved.extension, 'V.O.')
  assert.equal(saved.seconds, scene.startSeconds)
  assert.equal(saved.position, scene.dialogueCues.length)
  assert.equal(saved.overlapGroupId, null)
  await assert.rejects(saveWritingEntry(scene, { ...emptyWritingDraft, text: 'Hello' }, [character], saves), /Choose a cast member/)
})

test('writing actions and script elements retain existing content and use the ordered last dialogue anchor', async () => {
  const savedActions: SceneAction[][] = []
  const savedElements: SceneElement[][] = []
  const saves = {
    dialogue: async (_scene: SceneView, next: DialogueCueRecord) => next,
    actions: async (_scene: SceneView, next: SceneAction[]) => { savedActions.push(next); return true },
    elements: async (_id: string, next: SceneElement[]) => { savedElements.push(next); return true },
  }
  await saveWritingEntry(scene, { ...emptyWritingDraft, type: 'action', text: ' She sits. ' }, [], saves)
  await saveWritingEntry({ ...scene, dialogueCues: [] }, { ...emptyWritingDraft, type: 'action', text: 'She waits.' }, [], saves)
  await saveWritingEntry(scene, { ...emptyWritingDraft, type: 'intercut', text: ' OFFICE / STREET ' }, [], saves)
  assert.deepEqual(savedActions[0], [...scene.actions!, { afterCueId: 'last', text: 'She sits.' }])
  assert.equal(savedActions[1].at(-1)?.afterCueId, null)
  assert.deepEqual(savedElements[0], [...scene.elements!, { type: 'intercut', text: 'OFFICE / STREET' }])
})

test('failed saves reject and validation respects the API text limits', async () => {
  const saves = {
    dialogue: async () => { throw new Error('Network unavailable') },
    actions: async () => false,
    elements: async () => false,
  }
  await assert.rejects(saveWritingEntry(scene, { ...emptyWritingDraft, characterId: 'cast', text: 'Hello' }, [character], saves), /Network unavailable/)
  await assert.rejects(saveWritingEntry(scene, { ...emptyWritingDraft, type: 'action', text: 'Action' }, [], saves), /Your text is still here/)
  await assert.rejects(saveWritingEntry(scene, { ...emptyWritingDraft, type: 'shot', text: 'WIDE' }, [], saves), /Your text is still here/)
  for (const [type, limit] of [['dialogue', 10000], ['action', 5000], ['shot', 300]] as const) {
    await assert.rejects(saveWritingEntry(scene, { ...emptyWritingDraft, type, text: 'x'.repeat(limit + 1) }, [], saves), new RegExp(`${limit} characters`))
  }
  await assert.rejects(saveWritingEntry(scene, { ...emptyWritingDraft, type: 'action', text: '   ' }, [], saves), /Enter text/)
})
