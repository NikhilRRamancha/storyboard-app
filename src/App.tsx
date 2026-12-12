import type { ReactElement } from 'react'
import { Route, Routes } from 'react-router-dom'
import WorkspaceLayout from './WorkspaceLayout'
import { RouteGuard } from './components/RouteGuard'
import { workspaceRoutes } from './lib/routes'
import { CharactersPage } from './pages/CharactersPage'
import { CallSheetPage } from './pages/CallSheetPage'
import { DialogsPage } from './pages/DialogsPage'
import { ProfilePage } from './pages/ProfilePage'
import { ProjectPage } from './pages/ProjectPage'
import { ProjectSettingsPage } from './pages/ProjectSettingsPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { SettingsRoutePage } from './pages/SettingsRoutePage'
import { StoryboardPage } from './pages/StoryboardPage'
import { WardrobeRoutePage } from './pages/WardrobeRoutePage'

type WorkspaceRoute = (typeof workspaceRoutes)[number]
type LayoutRoute = Exclude<WorkspaceRoute, { id: 'project-wardrobe' | 'project-settings' }>

const pages: Record<LayoutRoute['id'], ReactElement> = {
  home: <ProjectsPage />,
  profile: <ProfilePage />,
  settings: <SettingsRoutePage />,
  'settings-general': <SettingsRoutePage />,
  'settings-users': <SettingsRoutePage />,
  'settings-roles': <SettingsRoutePage />,
  'settings-ai': <SettingsRoutePage />,
  'settings-agents': <SettingsRoutePage />,
  'project-characters': <CharactersPage />,
  'episode-characters': <CharactersPage />,
  'project-dialogs': <DialogsPage />,
  'episode-dialogs': <DialogsPage />,
  'project-call-sheet': <CallSheetPage />,
  'episode-call-sheet': <CallSheetPage />,
  episode: <StoryboardPage />,
  project: <ProjectPage />,
}

export default function App({ user }: { user: { name: string; email: string } }) {
  return (
    <RouteGuard>{(location) => (
      <Routes location={location}>
        <Route element={<WorkspaceLayout user={user} />}>
          {workspaceRoutes.filter((route): route is LayoutRoute => route.id !== 'project-wardrobe' && route.id !== 'project-settings').map(({ id, path, caseSensitive }) => (
            <Route key={id} path={path} caseSensitive={caseSensitive} element={pages[id]} />
          ))}
          <Route path="*" element={<ProjectsPage />} />
        </Route>
        {workspaceRoutes.filter((route) => route.id === 'project-wardrobe').map(({ id, path, caseSensitive }) => (
          <Route key={id} path={path} caseSensitive={caseSensitive} element={<WardrobeRoutePage />} />
        ))}
        {workspaceRoutes.filter((route) => route.id === 'project-settings').map(({ id, path, caseSensitive }) => (
          <Route key={id} path={path} caseSensitive={caseSensitive} element={<ProjectSettingsPage />} />
        ))}
      </Routes>
    )}</RouteGuard>
  )
}
