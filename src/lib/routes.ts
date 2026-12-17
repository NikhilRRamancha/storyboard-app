import { matchRoutes } from 'react-router-dom'
import type { SettingsTab } from '../components/SettingsPage'

export type ProjectRoute = {
  projectId: string
  episodeId: string
  page: 'storyboard' | 'characters' | 'dialogs' | 'call-sheet' | 'wardrobe' | 'profile' | 'settings' | 'project-settings'
  settingsTab?: SettingsTab
}

export const workspaceRoutes = [
  { path: '/', caseSensitive: true, id: 'home', permission: null },
  { path: '/profile', caseSensitive: true, id: 'profile', permission: null },
  { path: '/settings', caseSensitive: true, id: 'settings', permission: null },
  { path: '/settings/general', caseSensitive: true, id: 'settings-general', permission: null },
  { path: '/settings/users', caseSensitive: true, id: 'settings-users', permission: null },
  { path: '/settings/roles', caseSensitive: true, id: 'settings-roles', permission: null },
  { path: '/settings/ai', caseSensitive: true, id: 'settings-ai', permission: null },
  { path: '/settings/agents', caseSensitive: true, id: 'settings-agents', permission: null },
  { path: '/:projectId/wardrobe', caseSensitive: true, id: 'project-wardrobe', permission: 'viewWardrobe' },
  { path: '/:projectId/settings', caseSensitive: true, id: 'project-settings', permission: 'canManageProject' },
  { path: '/:projectId/characters/*', caseSensitive: true, id: 'project-characters', permission: 'viewCharacters' },
  { path: '/:projectId/:episodeId/characters/*', caseSensitive: true, id: 'episode-characters', permission: 'viewCharacters' },
  { path: '/:projectId/dialogs/*', caseSensitive: true, id: 'project-dialogs', permission: 'viewScript' },
  { path: '/:projectId/:episodeId/dialogs/*', caseSensitive: true, id: 'episode-dialogs', permission: 'viewScript' },
  { path: '/:projectId/call-sheet', caseSensitive: true, id: 'project-call-sheet', permission: 'viewScript' },
  { path: '/:projectId/:episodeId/call-sheet', caseSensitive: true, id: 'episode-call-sheet', permission: 'viewScript' },
  { path: '/:projectId/:episodeId/*', caseSensitive: true, id: 'episode', permission: 'viewScript' },
  { path: '/:projectId', caseSensitive: true, id: 'project', permission: 'viewScript' },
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
    page: id === 'project-settings' ? 'project-settings' : id === 'project-wardrobe' ? 'wardrobe'
      : id === 'project-characters' || id === 'episode-characters' ? 'characters'
      : id === 'project-call-sheet' || id === 'episode-call-sheet' ? 'call-sheet'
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

export function callSheetPath(projectId: string, episodeId?: string) {
  return `${projectPath(projectId, episodeId)}/call-sheet`
}

export function wardrobePath(projectId: string) {
  return `${projectPath(projectId)}/wardrobe`
}

export function projectSettingsPath(projectId: string) {
  return `${projectPath(projectId)}/settings`
}
