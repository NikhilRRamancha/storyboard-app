import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { WardrobePage } from '../src/components/WardrobeViews'
import { TimelineView } from '../src/components/TimelineView'
import { BoardNavigation } from '../src/components/BoardNavigation'
import { CallSheetPage } from '../src/pages/CallSheetPage'
import { StoryboardPage } from '../src/pages/StoryboardPage'
import { DialogsPage } from '../src/pages/DialogsPage'
import { emptyCallSheet } from '../shared/call-sheet'
import type { SceneView, ScriptRecord } from '../src/types/script'

const scene: SceneView = {
  id: 'scene', actId: 'act', act: 'Act', position: 0, startSeconds: 0, durationSeconds: 60,
  title: 'Scene', location: 'Room', locationDescription: '', action: '', emotion: '', shot: '',
  camera: '', props: [], imageUrl: '', characterIds: [],
  actions: [{ afterCueId: null, text: 'A door opens' }],
  dialogueCues: [{
    id: 'cue', sceneId: 'scene', position: 0, timecode: '00:00', seconds: 0,
    speaker: 'Alex', characterId: null, line: 'Hello', delivery: 'quietly', audioUrl: null,
    overlapGroupId: null, overlapStart: null,
  }],
}

const script: ScriptRecord = {
  id: 'project', ownerUserId: 'owner', title: 'Project', logline: '', projectType: 'movie',
  runtimeSeconds: 3600, camera: '', lens: '', pictureFormat: '', episodes: [],
  acts: [{ id: 'act', scriptId: 'project', episodeId: null, title: 'Act', position: 0, scenes: [scene] }],
}

test('scene board renders only the list layout and retains dialogue navigation', () => {
  const context = {
    view: 'list', script, loadError: '', search: '', filteredScenes: [scene], scenes: [scene],
    isDramaEpisodeView: false, selectedScene: undefined, selectedId: '', toggleSelectedId: () => {},
    actRecords: script.acts, openCreateProject: () => {}, addAct: () => {}, openCreateScene: () => {},
    canEditScript: true, canEditCharacters: true, canEditWardrobe: true, currentEpisode: undefined,
    openCharacterBoard: () => {}, updateScript: () => {}, activeAct: 'ALL SCENES', setActiveAct: () => {},
    setStoryboardView: () => {}, wardrobeItemCount: 0, openWardrobePage: () => {},
    characterCount: 0, openCharacterPage: () => {}, isLoading: false, setSearch: () => {},
  }
  const html = renderToStaticMarkup(
    <MemoryRouter><Routes><Route element={<Outlet context={context} />}><Route path="/" element={<StoryboardPage />} /></Route></Routes></MemoryRouter>,
  )
  assert.match(html, /class="scene-board scene-board-list"/)
  assert.match(html, /Conversation timeline/)
  assert.match(html, /Call sheet/)
  assert.doesNotMatch(html, /aria-label="(?:Grid|List) view"/)
})

test('AI video projects omit call sheets from board navigation and direct routes', () => {
  const client = new QueryClient()
  const render = (project: ScriptRecord, component: React.ReactNode, episodeId = '') => renderToStaticMarkup(
    <QueryClientProvider client={client}><MemoryRouter><Routes>
      <Route element={<Outlet context={{ script: project, view: 'list', setStoryboardView: () => {}, route: { projectId: project.id, episodeId }, loadError: '', canEditCallSheet: true }} />}>
        <Route path="/" element={component} />
      </Route>
    </Routes></MemoryRouter></QueryClientProvider>,
  )
  try {
    for (const project of [{ ...script, aiVideo: true }, { ...script, projectType: 'drama' as const, aiVideo: true }]) {
      const navigation = render(project, <BoardNavigation />)
      assert.match(navigation, /Scene board/)
      assert.match(navigation, /Conversation timeline/)
      assert.doesNotMatch(navigation, /Call sheet/)
      for (const episodeId of ['', 'episode']) {
        assert.match(render(project, <CallSheetPage />, episodeId), /Call sheets are not available for AI video projects/)
      }
    }
    assert.match(render(script, <BoardNavigation />), /Call sheet/)
    assert.ok(client.getQueryCache().getAll().every((query) => query.state.fetchStatus === 'idle' && query.state.data === undefined))
  } finally {
    client.clear()
  }
})

test('call sheet board offers creation or editing without exposing an inline editor', () => {
  const client = new QueryClient()
  const key = ['call-sheet', 'project', '']
  const render = (canEditCallSheet: boolean) => renderToStaticMarkup(
    <QueryClientProvider client={client}><MemoryRouter><Routes><Route element={<Outlet context={{
      route: { projectId: 'project', episodeId: '' }, script, loadError: '', canEditCallSheet,
      view: 'call-sheet', isDramaEpisodeView: false, actRecords: script.acts, scenes: [scene],
      activeAct: 'ALL SCENES', wardrobeItemCount: 0, characterCount: 0,
    }} />}><Route path="/" element={<CallSheetPage />} /></Route></Routes></MemoryRouter></QueryClientProvider>,
  )
  try {
    client.setQueryData(key, { sheet: null, scenes: [] })
    assert.match(render(true), />Create call sheet</)
    assert.doesNotMatch(render(true), /Shoot date/)
    assert.doesNotMatch(render(false), />Create call sheet</)
    client.setQueryData(key, { sheet: { revision: 1, data: { ...emptyCallSheet(), location: 'Studio' } }, scenes: [] })
    assert.match(render(true), />Edit call sheet</)
    assert.match(render(false), /value="Studio"/)
    assert.doesNotMatch(render(false), />Edit call sheet</)
    client.setQueryData([...key, 'draft'], { revision: 1, data: { ...emptyCallSheet(), location: 'Draft studio' } })
    assert.match(render(true), />Continue editing</)
    assert.doesNotMatch(render(false), /Draft studio/)
  } finally {
    client.clear()
  }
})

test('wardrobe viewing keeps navigation while restricting mutations', () => {
  const client = new QueryClient()
  client.setQueryData(['characters', 'project', ''], [])
  client.setQueryData(['wardrobe', 'project'], {
    items: [{ id: 'item', scriptId: 'project', name: 'Hat', description: '', imageUrl: null }],
    assignments: [], sceneItems: [{ sceneId: 'scene', wardrobeId: 'item' }],
    outfits: [{ id: 'outfit', sceneId: 'scene', name: 'Costume', wardrobeIds: ['item'] }],
    sceneReferences: [], characterReferences: [],
  })
  const render = (readOnly: boolean) => renderToStaticMarkup(
    <QueryClientProvider client={client}><MemoryRouter><WardrobePage script={script} readOnly={readOnly} /></MemoryRouter></QueryClientProvider>,
  )
  try {
    const viewer = render(true)
    assert.match(viewer, /Hat/)
    assert.match(viewer, /Open wardrobe workspace/)
    assert.doesNotMatch(viewer, />Add wardrobe</)
    const editor = render(false)
    assert.match(editor, />Add wardrobe</)
  } finally {
    client.clear()
  }
})

test('read-only timeline shows dialogue and actions without edit or drag controls', () => {
  const render = (readOnly: boolean) => renderToStaticMarkup(<TimelineView
    scenes={[{ ...scene, startSeconds: 1234, durationSeconds: 190 }]} allScenes={[scene]}
    speakers={['Alex']} characters={[]} onUpdateSceneVoice={async () => true}
    busyVoiceScenes={[]} sceneVoiceError="" onEditDialogue={() => {}} onDeleteDialogue={() => {}}
    onReorderDialogue={() => {}} onCreateOverlapGroup={() => {}} onEditOverlapGroup={() => {}}
    onUngroupOverlapGroup={() => {}} onSaveActions={() => {}} readOnly={readOnly}
  />)
  const viewer = render(true)
  assert.match(viewer, /Hello/)
  assert.match(viewer, /A door opens/)
  assert.match(viewer, /quietly/)
  assert.match(viewer, /<span>Act<\/span>/)
  assert.doesNotMatch(viewer, /20:34|23:44|timeline-time-rail/)
  assert.doesNotMatch(viewer, />Edit</)
  assert.doesNotMatch(viewer, />Remove</)
  assert.doesNotMatch(viewer, /draggable="true"/)
  const editor = render(false)
  assert.match(editor, />Edit</)
  assert.match(editor, /draggable="true"/)
})

test('dialogs preserves writing mode and restricts 3D previews to AI formats and script editors', () => {
  const render = (canEditScript: boolean, scenes: SceneView[], project = script) => renderToStaticMarkup(
    <MemoryRouter><Routes><Route element={<Outlet context={{
      route: { episodeId: '' }, view: 'timeline', script: project, loadError: '', scenes, filteredScenes: scenes,
      characters: [], speakers: ['Alex'], busyVoiceScenes: [], sceneVoiceError: '', canEditScript,
      canEditCharacters: canEditScript, actRecords: script.acts, activeAct: 'ALL SCENES',
      wardrobeItemCount: 0, characterCount: 0, selectedScene: undefined,
      updateScript: () => {}, setStoryboardView: () => {}, setActiveAct: () => {},
      updateSceneVoice: async () => true,
    }} />}><Route path="/" element={<DialogsPage />} /></Route></Routes></MemoryRouter>,
  )
  assert.match(render(true, [scene]), /aria-haspopup="dialog"/)
  for (const projectType of ['movie', 'reel', 'drama'] as const) {
    for (const aiVideo of [undefined, false, true]) {
      const project = { ...script, projectType, aiVideo }
      const editor = render(true, [scene, { ...scene, id: 'second-scene', title: 'Departure' }], project)
      assert.match(editor, /scene-writing-launcher/)
      if (aiVideo) {
        assert.equal((editor.match(/aria-label="Generate AI 3D preview for /g) ?? []).length, 2)
        assert.match(editor, /aria-label="Generate AI 3D preview for Departure"/)
        assert.equal((editor.match(/aria-label="Open saved 3D preview for /g) ?? []).length, 2)
      } else {
        assert.doesNotMatch(editor, /Generate AI 3D preview|Open saved 3D preview/)
      }
      assert.doesNotMatch(editor, /scene-preview-launcher/)
      assert.doesNotMatch(render(false, [scene], project), /Generate AI 3D preview|Open saved 3D preview/)
    }
  }
  assert.doesNotMatch(render(false, [scene]), /Generate AI 3D preview/)
  assert.doesNotMatch(render(false, [scene]), /Open saved 3D preview/)
  assert.doesNotMatch(render(true, []), /Generate AI 3D preview/)
  assert.doesNotMatch(render(false, [scene]), /scene-writing-launcher|scene-writing-mode/)
  assert.match(render(true, []), /class="button button-primary scene-writing-launcher"[^>]*disabled=""/)
})
