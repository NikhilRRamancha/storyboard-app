import assert from 'node:assert/strict'
import test from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { characterKeys, hasImportedResult, mergeScriptRefresh, scriptKeys } from '../src/hooks/queries'
import { useWorkspaceStore } from '../src/stores/workspace'
import { getConversation, useAiStore, type AiContext } from '../src/stores/ai'
import type { ScriptRecord } from '../src/types/script'
import type { ImportJob } from '../shared/import-jobs'
import { assistantScreenDetails, getAssistantScreen } from '../shared/assistant-context'

const script: ScriptRecord = {
  id: 'project', ownerUserId: 'owner', title: 'Saved', logline: '', projectType: 'drama',
  runtimeSeconds: 3600, episodes: [],
  acts: [{
    id: 'act', scriptId: 'project', episodeId: 'episode', title: 'Act I', position: 0,
    scenes: [{
      id: 'scene', actId: 'act', position: 0, startSeconds: 0, durationSeconds: 60,
      title: 'Scene', location: '', locationDescription: '', action: '', emotion: '', shot: '',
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
    id: 'job', targetScriptId: null, projectTitle: 'Saved', projectType: 'drama', episodeSubtitle: 'Pilot',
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
