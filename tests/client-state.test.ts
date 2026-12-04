import assert from 'node:assert/strict'
import test from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { characterKeys, hasImportedResult, mergeScriptRefresh, scriptKeys } from '../src/hooks/queries'
import { useWorkspaceStore } from '../src/stores/workspace'
import { getConversation, useAiStore, type AiContext } from '../src/stores/ai'
import type { ScriptRecord } from '../src/types/script'
import type { ImportJob } from '../shared/import-jobs'
import { assistantScreenDetails, getAssistantScreen } from '../shared/assistant-context'
import { createSceneSchema, createScriptSchema, updateSceneSchema, updateScriptSchema } from '../api/_lib/validation'
import { cameraOptions, lensOptions, pictureOptions } from '../shared/shooting-options'
import { updateScriptScene } from '../src/lib/script-scenes'
import { characterHasDialogue, resolveSpeakerCharacter } from '../src/lib/sceneCharacters'
import type { CharacterRecord } from '../src/types/script'
import { imageContentTypes, UploadRequestError, validateUploadHeaders } from '../api/_lib/upload'
import { dialogueCharacterIds } from '../shared/dialogue-characters'
import { resolveAssistantCharacters } from '../src/lib/assistant-characters'
import { projectFormatFromValue, projectFormatOptions, projectFormatValue } from '../shared/project-formats'
import { emptyVisualBlueprint, formatVisualBlueprint } from '../shared/visual-blueprint'
import { ApiError, apiRequest } from '../src/lib/api'

test('API errors preserve their HTTP status and message', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Access denied.' }), { status: 403 })
  try {
    await assert.rejects(apiRequest('/api/test'), (error: unknown) =>
      error instanceof ApiError && error.status === 403 && error.message === 'Access denied.')
  } finally {
    globalThis.fetch = originalFetch
  }
})

const script: ScriptRecord = {
  id: 'project', ownerUserId: 'owner', title: 'Saved', logline: '', projectType: 'drama',
  runtimeSeconds: 3600, camera: '', lens: '', pictureFormat: '', episodes: [],
  acts: [{
    id: 'act', scriptId: 'project', episodeId: 'episode', title: 'Act I', position: 0,
    scenes: [{
      id: 'scene', actId: 'act', position: 0, startSeconds: 0, durationSeconds: 60,
      title: 'Scene', location: '', locationDescription: '', action: '', emotion: '', shot: '', camera: '',
      props: [], imageUrl: '', dialogueCues: [{
        id: 'cue', sceneId: 'scene', position: 0, timecode: '00:00', seconds: 0,
        speaker: 'A', characterId: null, line: 'Saved line', delivery: '', audioUrl: 'old-url',
        overlapGroupId: null, overlapStart: null,
      }],
    }],
  }],
}

test('refreshing audio URLs preserves storyboard drafts', () => {
  const draft = structuredClone(script)
  draft.title = 'Draft'
  draft.acts[0].scenes[0].dialogueCues[0].line = 'Draft line'
  const fresh = structuredClone(script)
  fresh.acts[0].scenes[0].dialogueCues[0].audioUrl = 'new-url'
  const merged = mergeScriptRefresh(draft, fresh)
  assert.equal(merged.title, 'Draft')
  assert.equal(merged.acts[0].scenes[0].dialogueCues[0].line, 'Draft line')
  assert.equal(merged.acts[0].scenes[0].dialogueCues[0].audioUrl, 'new-url')
  assert.equal(mergeScriptRefresh(undefined, fresh, { title: 'Pending' }).title, 'Pending')
})

test('scene updates affect only the targeted scene without mutating the draft', () => {
  const second = { ...script.acts[0].scenes[0], id: 'other' }
  const draft = { ...script, acts: [{ ...script.acts[0], scenes: [script.acts[0].scenes[0], second] }] }
  const updated = updateScriptScene(draft, 'scene', (scene) => ({ ...scene, action: 'New action' }))
  assert.equal(updated?.acts[0].scenes[0].action, 'New action')
  assert.equal(draft.acts[0].scenes[0].action, '')
  assert.equal(updated?.acts[0].scenes[1], second)
  assert.equal(updateScriptScene(null, 'scene', (scene) => scene), null)
})

test('scene voices with linked or legacy dialogue cannot be removed', () => {
  const character: CharacterRecord = {
    id: 'alice', scriptId: 'project', episodeId: null, position: 0, name: 'Alice',
    aliases: ['A'], category: 'main', gender: '', age: '', description: '', height: '',
    build: '', mannerisms: '', photoUrl: null, voiceUrl: null,
  }
  const scene = script.acts[0].scenes[0]
  assert.equal(characterHasDialogue(scene, character), true)
  assert.equal(characterHasDialogue({ ...scene, dialogueCues: [{ ...scene.dialogueCues[0], speaker: 'Someone', characterId: 'alice' }] }, character), true)
  assert.equal(characterHasDialogue({ ...scene, dialogueCues: [{ ...scene.dialogueCues[0], speaker: 'A', characterId: 'other' }] }, character), false)
  assert.equal(characterHasDialogue({ ...scene, dialogueCues: [] }, character), false)
})

test('voice resolution uses character IDs, supports legacy aliases, and rejects ambiguity', () => {
  const character: CharacterRecord = {
    id: 'alice', scriptId: 'project', episodeId: null, position: 0, name: 'Alice',
    aliases: ['A'], category: 'main', gender: '', age: '', description: '', height: '',
    build: '', mannerisms: '', photoUrl: null, voiceUrl: null,
  }
  const scene = script.acts[0].scenes[0]
  assert.equal(resolveSpeakerCharacter('A', [scene], [character])?.id, 'alice')
  assert.equal(resolveSpeakerCharacter('A', [scene], []), undefined)
  assert.throws(() => resolveSpeakerCharacter('A', [scene], [character, { ...character, id: 'other' }]), /More than one/)
  const linked = { ...scene, dialogueCues: [{ ...scene.dialogueCues[0], characterId: 'alice' }] }
  assert.equal(resolveSpeakerCharacter('A', [linked], [character, { ...character, id: 'other' }])?.id, 'alice')
  assert.throws(() => resolveSpeakerCharacter('A', [linked], []), /not available/)
})

test('assistant scene voices and dialogue reuse newly created characters across steps', async () => {
  const cache: CharacterRecord[] = []
  let created = 0
  const create = async (name: string): Promise<CharacterRecord> => {
    const character: CharacterRecord = {
      id: `character-${++created}`, scriptId: 'project', episodeId: null, position: 0,
      name, aliases: [], category: 'background', gender: '', age: '', description: '',
      height: '', build: '', mannerisms: '', photoUrl: null, voiceUrl: null,
    }
    cache.push(character)
    return character
  }
  const voices = await resolveAssistantCharacters(['Maya', 'MAYA'], [], () => cache, create)
  const dialogue = await resolveAssistantCharacters(['maya', 'Bob', 'BOB'], [], () => cache, create)
  assert.equal(created, 2)
  assert.equal(voices.get('maya')?.id, dialogue.get('maya')?.id)
  assert.equal(dialogue.get('bob')?.name, 'Bob')
})

test('dialogue saves retain existing and previously speaking scene characters', () => {
  assert.deepEqual(dialogueCharacterIds(['silent'], [{ characterId: 'old' }, { characterId: null }], [
    { characterId: 'new' }, { characterId: 'old' },
  ]), ['silent', 'old', 'new'])
  assert.deepEqual(dialogueCharacterIds([], [{ characterId: 'old' }], []), ['old'])
})

test('upload header validation keeps MIME normalization and distinct errors', () => {
  const rules = { contentTypes: imageContentTypes, limit: 4, unsupportedMessage: 'Unsupported image.', tooLargeMessage: 'Image too large.' }
  assert.equal(validateUploadHeaders({ 'content-type': ' Image/PNG; charset=binary ', 'content-length': '4' }, rules), 'image/png')
  assert.throws(() => validateUploadHeaders({ 'content-type': 'text/plain' }, rules),
    (error) => error instanceof UploadRequestError && error.status === 415 && error.message === 'Unsupported image.')
  assert.throws(() => validateUploadHeaders({ 'content-type': 'image/png', 'content-length': '5' }, rules),
    (error) => error instanceof UploadRequestError && error.status === 413 && error.message === 'Image too large.')
})

test('shooting settings accept catalog choices and preserve inherited scene cameras', () => {
  const projectSettings = { camera: cameraOptions[0], lens: lensOptions[0], pictureFormat: pictureOptions[0] }
  assert.deepEqual(updateScriptSchema.parse(projectSettings), projectSettings)
  assert.deepEqual(updateSceneSchema.parse({ camera: '' }), { camera: '' })
  assert.equal(createSceneSchema.parse({ camera: cameraOptions[1] }).camera, cameraOptions[1])
  assert.equal(updateSceneSchema.safeParse({ camera: 'Unknown camera' }).success, false)
  assert.equal(updateScriptSchema.safeParse({ lens: 'Unknown lens' }).success, false)
  assert.equal(updateScriptSchema.safeParse({ pictureFormat: '100 x 100' }).success, false)
  assert.equal(mergeScriptRefresh(undefined, script, projectSettings).camera, cameraOptions[0])
})

test('project creation validates formats and retains the movie default', () => {
  assert.equal(createScriptSchema.parse({ title: 'Project' }).projectType, 'movie')
  assert.equal(createScriptSchema.parse({ title: 'Project', projectType: 'drama' }).projectType, 'drama')
  assert.equal(createScriptSchema.safeParse({ title: 'Project', projectType: 'unknown' }).success, false)
})

test('AI project choices preserve their base format and validate the production mode', () => {
  assert.deepEqual(projectFormatOptions.map(({ label }) => label), ['Movie', 'Movie (AI)', 'Reel', 'Reel (AI)', 'Drama', 'Drama (AI)'])
  for (const option of projectFormatOptions) {
    const parsed = createScriptSchema.parse({ title: 'Project', projectType: option.projectType, aiVideo: option.aiVideo })
    assert.equal(parsed.projectType, option.projectType)
    assert.equal(parsed.aiVideo, option.aiVideo)
  }
  assert.equal(createScriptSchema.parse({ title: 'Project' }).aiVideo, false)
  assert.equal(createScriptSchema.safeParse({ title: 'Project', aiVideo: 'true' }).success, false)
})

test('assistant format values resolve to the requested base format and AI mode', () => {
  for (const [value, projectType, aiVideo] of [
    ['movie', 'movie', false], ['movie-ai', 'movie', true],
    ['reel', 'reel', false], ['reel-ai', 'reel', true],
    ['drama', 'drama', false], ['drama-ai', 'drama', true],
  ] as const) {
    const option = projectFormatFromValue(value)
    assert.ok(option)
    assert.equal(option.projectType, projectType)
    assert.equal(option.aiVideo, aiVideo)
    assert.equal(projectFormatValue(option), value)
  }
  assert.equal(projectFormatFromValue(''), undefined)
  assert.equal(projectFormatFromValue('movie-ai-extra'), undefined)
})

test('visual blueprint validates and preserves character and shot notes', () => {
  const blueprint = { ...emptyVisualBlueprint(), weather: 'Rain', placement: 'Maya left; Bob right', shotBreakdown: '1. Wide shot\n2. Close-up' }
  assert.deepEqual(updateSceneSchema.parse({ visualBlueprint: blueprint }).visualBlueprint, blueprint)
  assert.match(formatVisualBlueprint(blueprint), /Character placement: Maya left; Bob right/)
  assert.match(formatVisualBlueprint(blueprint), /Shot breakdown: 1\. Wide shot/)
  assert.equal(formatVisualBlueprint(emptyVisualBlueprint()), '')
  assert.equal(updateSceneSchema.safeParse({ visualBlueprint: { weather: 'x'.repeat(2001) } }).success, false)
  assert.equal(createSceneSchema.safeParse({ visualBlueprint: { unexpected: 'value' } }).success, false)
})

test('AI chat sends unsaved blueprint and camera only for AI projects', async () => {
  const originalFetch = globalThis.fetch
  let body: { liveContext?: { scene?: { visualBlueprint?: { lighting?: string }; camera?: string } } } = {}
  globalThis.fetch = async (_input, init) => {
    body = JSON.parse(String(init?.body))
    return new Response('[]', { status: 200 })
  }
  try {
    useAiStore.getState().reset()
    const scene = { ...script.acts[0].scenes[0], camera: cameraOptions[0], visualBlueprint: { lighting: 'Unsaved moonlight' } }
    const context: AiContext = { screen: 'scene', projectId: 'project', episodeId: 'episode', project: { ...script, aiVideo: true }, characters: [], scene }
    useAiStore.getState().setContext(context)
    await useAiStore.getState().sendChat(context, useAiStore.getState().generation, 'Describe this scene')
    assert.equal(body.liveContext?.scene?.visualBlueprint?.lighting, 'Unsaved moonlight')
    assert.equal(body.liveContext?.scene?.camera, cameraOptions[0])
    const traditional = { ...context, project: script }
    await useAiStore.getState().sendChat(traditional, useAiStore.getState().generation, 'Describe this scene')
    assert.equal(body.liveContext?.scene?.visualBlueprint, undefined)
    assert.equal(body.liveContext?.scene?.camera, undefined)
  } finally {
    globalThis.fetch = originalFetch
    useAiStore.getState().reset()
  }
})

test('refreshing a drama picks up imported episodes without overwriting scene drafts', () => {
  const draft = structuredClone(script)
  draft.acts[0].scenes[0].dialogueCues[0].line = 'Draft line'
  const fresh = structuredClone(script)
  fresh.episodes = [{ id: 'episode', scriptId: 'project', title: 'Episode 1', subtitle: 'Pilot', position: 0 }]
  const merged = mergeScriptRefresh(draft, fresh)
  assert.equal(merged.episodes[0].subtitle, 'Pilot')
  assert.equal(merged.acts[0].scenes[0].dialogueCues[0].line, 'Draft line')
})

test('completed import cards clear only after their exact project or episode appears', () => {
  const projectJob: ImportJob = {
    id: 'job', workspaceId: 'workspace', targetScriptId: null, projectTitle: 'Saved', projectType: 'drama', episodeSubtitle: 'Pilot',
    status: 'completed', totalScenes: 1, completedScenes: 1, error: '', resultScriptId: 'project', resultEpisodeId: 'episode',
  }
  assert.equal(hasImportedResult(projectJob, [], null), false)
  assert.equal(hasImportedResult(projectJob, [{ ...script, id: 'other' }], null), false)
  assert.equal(hasImportedResult(projectJob, [script], null), true)
  assert.equal(hasImportedResult({ ...projectJob, status: 'failed' }, [script], null), false)
  const episodeJob = { ...projectJob, targetScriptId: 'project' }
  assert.equal(hasImportedResult(episodeJob, [script], script), false)
  const drama = { ...script, episodes: [{ id: 'episode', scriptId: 'project', title: 'Episode 1', subtitle: 'Pilot', position: 0 }] }
  assert.equal(hasImportedResult(episodeJob, [script], drama), true)
  assert.equal(hasImportedResult({ ...episodeJob, resultEpisodeId: null }, [script], drama), false)
  assert.equal(hasImportedResult({ ...episodeJob, targetScriptId: 'other' }, [script], drama), false)
})

test('episode caches and character invalidation stay project scoped', async () => {
  const client = new QueryClient()
  client.setQueryData(scriptKeys.detail('project', 'one'), { title: 'Episode one' })
  client.setQueryData(scriptKeys.detail('project', 'two'), { title: 'Episode two' })
  client.setQueryData(characterKeys.list('project', 'one'), [])
  client.setQueryData(characterKeys.list('other', 'one'), [])
  await client.invalidateQueries({ queryKey: characterKeys.project('project') })
  assert.equal(client.getQueryState(characterKeys.list('project', 'one'))?.isInvalidated, true)
  assert.equal(client.getQueryState(characterKeys.list('other', 'one'))?.isInvalidated, false)
  assert.deepEqual(client.getQueryData(scriptKeys.detail('project', 'two')), { title: 'Episode two' })
  client.clear()
})

test('shared selection resets between workspaces', () => {
  useWorkspaceStore.getState().setSelectedId('scene')
  useWorkspaceStore.getState().setActiveSpeaker('A')
  useWorkspaceStore.getState().reset()
  assert.equal(useWorkspaceStore.getState().selectedId, '')
  assert.equal(useWorkspaceStore.getState().activeSpeaker, 'ALL')
})

test('scene selection toggles off and can switch between scenes', () => {
  useWorkspaceStore.getState().reset()
  useWorkspaceStore.getState().toggleSelectedId('one')
  assert.equal(useWorkspaceStore.getState().selectedId, 'one')
  useWorkspaceStore.getState().toggleSelectedId('two')
  assert.equal(useWorkspaceStore.getState().selectedId, 'two')
  useWorkspaceStore.getState().toggleSelectedId('two')
  assert.equal(useWorkspaceStore.getState().selectedId, '')
  useWorkspaceStore.getState().reset()
})

test('assistant suggestions follow the active page and selected scene', () => {
  const base = { hasProject: true, isDramaBoard: false, view: 'grid' as const, hasScene: false }
  assert.equal(getAssistantScreen({ ...base, hasProject: false }), 'projects')
  assert.equal(getAssistantScreen({ ...base, isDramaBoard: true }), 'drama')
  assert.equal(getAssistantScreen(base), 'storyboard')
  assert.equal(getAssistantScreen({ ...base, hasScene: true }), 'scene')
  assert.equal(getAssistantScreen({ ...base, view: 'timeline' }), 'timeline')
  assert.equal(getAssistantScreen({ ...base, view: 'characters', isDramaBoard: true }), 'characters')
  assert.equal(getAssistantScreen({ ...base, view: 'wardrobe' }), 'wardrobe')
  assert.notDeepEqual(assistantScreenDetails.scene.starters, assistantScreenDetails.characters.starters)
  assert.match(assistantScreenDetails.wardrobe.instruction, /not included/)
})

test('AI context follows navigation and conversations remain project scoped', () => {
  const context: AiContext = {
    screen: 'scene', projectId: 'project', episodeId: 'episode',
    project: script, characters: [], scene: script.acts[0].scenes[0],
  }
  useAiStore.getState().reset()
  useAiStore.getState().setContext(context)
  const generation = useAiStore.getState().generation
  useAiStore.getState().setInput('project', generation, 'A draft question')
  useAiStore.getState().setContext({ ...context, screen: 'characters', scene: null })
  assert.equal(useAiStore.getState().context?.screen, 'characters')
  assert.equal(useAiStore.getState().context?.scene, null)
  assert.equal(getConversation(useAiStore.getState(), 'project').input, 'A draft question')
  useAiStore.getState().setContext({ ...context, projectId: 'other', project: null, scene: null })
  assert.equal(getConversation(useAiStore.getState(), 'other').input, '')
  useAiStore.getState().reset()
  useAiStore.getState().setContext({ ...context, projectId: 'other', project: null, scene: null })
  useAiStore.getState().setInput('other', generation, 'stale')
  assert.equal(getConversation(useAiStore.getState(), 'other').input, '')
  useAiStore.getState().reset()
})

test('chat requests capture current editable context and do not leak late replies across resets', async () => {
  const originalFetch = globalThis.fetch
  let resolveResponse: ((response: Response) => void) | undefined
  let body: Record<string, unknown> | undefined
  globalThis.fetch = async (_input, init) => {
    body = JSON.parse(String(init?.body)) as Record<string, unknown>
    return new Promise<Response>((resolve) => { resolveResponse = resolve })
  }
  try {
    const project = structuredClone(script)
    project.title = 'Unsaved title'
    project.acts[0].scenes[0].action = 'Unsaved action'
    const context: AiContext = {
      screen: 'scene', projectId: 'project', episodeId: 'episode',
      project, characters: [], scene: project.acts[0].scenes[0],
    }
    useAiStore.getState().reset()
    useAiStore.getState().setContext(context)
    const generation = useAiStore.getState().generation
    const pending = useAiStore.getState().sendChat(context, generation, 'What next?')
    assert.equal(body?.screen, 'scene')
    assert.equal(body?.episodeId, 'episode')
    assert.deepEqual(body?.liveContext, {
      title: 'Unsaved title', logline: '',
      scene: {
        id: 'scene', title: 'Scene', location: '', locationDescription: '', action: 'Unsaved action',
        emotion: '', shot: '', props: [],
        dialogue: [{ speaker: 'A', line: 'Saved line', delivery: '', extension: '' }],
      },
    })

    useAiStore.getState().reset()
    useAiStore.getState().setContext(context)
    assert.ok(resolveResponse)
    resolveResponse(new Response(JSON.stringify([{ id: 'reply', role: 'assistant', content: 'Hello' }]), { status: 200 }))
    await assert.rejects(pending, /workspace is no longer available/)
    assert.deepEqual(getConversation(useAiStore.getState(), 'project').messages, [])
  } finally {
    globalThis.fetch = originalFetch
    useAiStore.getState().reset()
  }
})

test('chat requests use the latest page and append to the matching conversation', async () => {
  const originalFetch = globalThis.fetch
  let body: Record<string, unknown> | undefined
  globalThis.fetch = async (_input, init) => {
    body = JSON.parse(String(init?.body)) as Record<string, unknown>
    return new Response(JSON.stringify([
      { id: 'question', role: 'user', content: 'Ideas?' },
      { id: 'answer', role: 'assistant', content: 'Try a rivalry.' },
    ]), { status: 200 })
  }
  try {
    useAiStore.getState().reset()
    const context: AiContext = {
      screen: 'characters', projectId: 'project', episodeId: 'episode',
      project: script, characters: [], scene: null,
    }
    useAiStore.getState().setContext(context)
    await useAiStore.getState().sendChat(context, useAiStore.getState().generation, 'Ideas?')
    assert.equal(body?.screen, 'characters')
    assert.equal(body?.sceneId, undefined)
    assert.equal(getConversation(useAiStore.getState(), 'project').messages.at(-1)?.content, 'Try a rivalry.')
    assert.deepEqual(getConversation(useAiStore.getState(), 'other').messages, [])
  } finally {
    globalThis.fetch = originalFetch
    useAiStore.getState().reset()
  }
})
