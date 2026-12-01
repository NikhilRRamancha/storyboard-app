import { matchRoutes } from 'react-router-dom'
import type { SettingsTab } from '../components/SettingsPage'

export type ProjectRoute = {
  projectId: string
  episodeId: string
  page: 'storyboard' | 'characters' | 'dialogs' | 'profile' | 'settings'
  settingsTab?: SettingsTab
}

export const workspaceRoutes = [
  { path: '/', caseSensitive: true, id: 'home' },
  { path: '/profile', caseSensitive: true, id: 'profile' },
  { path: '/settings', caseSensitive: true, id: 'settings' },
  { path: '/settings/general', caseSensitive: true, id: 'settings-general' },
  { path: '/settings/users', caseSensitive: true, id: 'settings-users' },
  { path: '/settings/ai', caseSensitive: true, id: 'settings-ai' },
  { path: '/:projectId/characters/*', caseSensitive: true, id: 'project-characters' },
  { path: '/:projectId/:episodeId/characters/*', caseSensitive: true, id: 'episode-characters' },
  { path: '/:projectId/dialogs/*', caseSensitive: true, id: 'project-dialogs' },
  { path: '/:projectId/:episodeId/dialogs/*', caseSensitive: true, id: 'episode-dialogs' },
  { path: '/:projectId/:episodeId/*', caseSensitive: true, id: 'episode' },
  { path: '/:projectId', caseSensitive: true, id: 'project' },
] as const

export function resolveProjectRoute(pathname: string): ProjectRoute {
  const match = matchRoutes([...workspaceRoutes], pathname)?.[0]
  const id = match?.route.id
  if (id === 'profile') return { projectId: '', episodeId: '', page: 'profile' }
  if (id === 'settings' || id?.startsWith('settings-')) {
    return { projectId: '', episodeId: '', page: 'settings', settingsTab: (id === 'settings' ? 'general' : id.slice(9)) as SettingsTab }
  }
  return {
    projectId: match?.params.projectId ?? '',
    episodeId: match?.params.episodeId ?? '',
    page: id === 'project-characters' || id === 'episode-characters' ? 'characters'
      : id === 'project-dialogs' || id === 'episode-dialogs' ? 'dialogs' : 'storyboard',
  }
}

export function projectPath(projectId: string, episodeId?: string) {
  return `/${encodeURIComponent(projectId)}${episodeId ? `/${encodeURIComponent(episodeId)}` : ''}`
}

export function characterBoardPath(projectId: string, episodeId?: string) {
  return `${projectPath(projectId, episodeId)}/characters`
}

export function dialogsPath(projectId: string, episodeId?: string) {
  return `${projectPath(projectId, episodeId)}/dialogs`
}
