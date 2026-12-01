import assert from 'node:assert/strict'
import test from 'node:test'
import { createMemoryRouter, matchRoutes } from 'react-router-dom'
import { characterBoardPath, dialogsPath, projectPath, resolveProjectRoute, workspaceRoutes } from '../src/lib/routes'

test('route definitions select the intended workspace page', () => {
  const cases = [
    ['/', 'home'],
    ['/profile', 'profile'],
    ['/settings/ai', 'settings-ai'],
    ['/project', 'project'],
    ['/project/characters', 'project-characters'],
    ['/project/dialogs', 'project-dialogs'],
    ['/project/episode', 'episode'],
    ['/project/episode/characters', 'episode-characters'],
    ['/project/episode/dialogs', 'episode-dialogs'],
  ] as const
  for (const [path, id] of cases) assert.equal(matchRoutes([...workspaceRoutes], path)?.[0].route.id, id)
})

test('workspace URLs resolve project, episode, character, dialogs and account pages', () => {
  const cases = [
    ['/', { projectId: '', episodeId: '', page: 'storyboard' }],
    ['/project', { projectId: 'project', episodeId: '', page: 'storyboard' }],
    ['/project/episode', { projectId: 'project', episodeId: 'episode', page: 'storyboard' }],
    ['/project/characters', { projectId: 'project', episodeId: '', page: 'characters' }],
    ['/project/dialogs', { projectId: 'project', episodeId: '', page: 'dialogs' }],
    ['/project/episode/characters', { projectId: 'project', episodeId: 'episode', page: 'characters' }],
    ['/project/episode/dialogs', { projectId: 'project', episodeId: 'episode', page: 'dialogs' }],
    ['/profile', { projectId: '', episodeId: '', page: 'profile' }],
    ['/settings', { projectId: '', episodeId: '', page: 'settings', settingsTab: 'general' }],
    ['/settings/ai', { projectId: '', episodeId: '', page: 'settings', settingsTab: 'ai' }],
    ['/settings/users', { projectId: '', episodeId: '', page: 'settings', settingsTab: 'users' }],
    ['/settings/unknown', { projectId: 'settings', episodeId: 'unknown', page: 'storyboard' }],
  ] as const
  for (const [path, expected] of cases) assert.deepEqual(resolveProjectRoute(path), expected, path)
})

test('path builders round-trip encoded IDs', () => {
  const project = 'project #1'
  const episode = 'episode #2'
  assert.deepEqual(resolveProjectRoute(characterBoardPath(project, episode)), {
    projectId: project, episodeId: episode, page: 'characters',
  })
  assert.deepEqual(resolveProjectRoute(projectPath(project)), {
    projectId: project, episodeId: '', page: 'storyboard',
  })
  assert.deepEqual(resolveProjectRoute(dialogsPath(project, episode)), {
    projectId: project, episodeId: episode, page: 'dialogs',
  })
  assert.deepEqual(resolveProjectRoute(dialogsPath(project)), {
    projectId: project, episodeId: '', page: 'dialogs',
  })
})

test('dialogs routes retain the project or episode across browser history', async () => {
  for (const episodeId of ['', 'episode']) {
    const router = createMemoryRouter([{ path: '*', element: null }], {
      initialEntries: [projectPath('project', episodeId || undefined)],
    })
    try {
      await router.navigate(dialogsPath('project', episodeId || undefined))
      assert.deepEqual(resolveProjectRoute(router.state.location.pathname), {
        projectId: 'project', episodeId, page: 'dialogs',
      })
      await router.navigate(-1)
      assert.equal(resolveProjectRoute(router.state.location.pathname).page, 'storyboard')
      await router.navigate(1)
      assert.equal(resolveProjectRoute(router.state.location.pathname).page, 'dialogs')
    } finally {
      router.dispose()
    }
  }
})

test('router back and forward resolve the original workspace URLs', async () => {
  const router = createMemoryRouter([{ path: '*', element: null }], { initialEntries: ['/project/episode'] })
  try {
    await router.navigate('/project/episode/characters')
    await router.navigate('/settings/ai')
    await router.navigate(-1)
    assert.deepEqual(resolveProjectRoute(router.state.location.pathname), {
      projectId: 'project', episodeId: 'episode', page: 'characters',
    })
    await router.navigate(-1)
    assert.equal(resolveProjectRoute(router.state.location.pathname).episodeId, 'episode')
    await router.navigate(1)
    assert.equal(resolveProjectRoute(router.state.location.pathname).page, 'characters')
    await router.navigate(1)
    assert.equal(resolveProjectRoute(router.state.location.pathname).settingsTab, 'ai')
  } finally {
    router.dispose()
  }
})
