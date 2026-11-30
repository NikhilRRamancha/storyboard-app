import assert from 'node:assert/strict'
import test from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { characterKeys, hasImportedResult, mergeScriptRefresh, scriptKeys } from '../src/hooks/queries'
import { useWorkspaceStore } from '../src/stores/workspace'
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
