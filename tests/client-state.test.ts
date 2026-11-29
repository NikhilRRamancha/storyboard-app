import assert from 'node:assert/strict'
import test from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { characterKeys, mergeScriptRefresh, scriptKeys } from '../src/hooks/queries'
import { useWorkspaceStore } from '../src/stores/workspace'
import type { ScriptRecord } from '../src/types/script'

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
