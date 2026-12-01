import type { ReactElement } from 'react'
import { Route, Routes } from 'react-router-dom'
import WorkspaceLayout from './WorkspaceLayout'
import { workspaceRoutes } from './lib/routes'
import { CharactersPage } from './pages/CharactersPage'
import { DialogsPage } from './pages/DialogsPage'
import { ProfilePage } from './pages/ProfilePage'
import { ProjectPage } from './pages/ProjectPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { SettingsRoutePage } from './pages/SettingsRoutePage'
import { StoryboardPage } from './pages/StoryboardPage'

const pages: Record<(typeof workspaceRoutes)[number]['id'], ReactElement> = {
  home: <ProjectsPage />,
  profile: <ProfilePage />,
  settings: <SettingsRoutePage />,
  'settings-general': <SettingsRoutePage />,
  'settings-users': <SettingsRoutePage />,
  'settings-ai': <SettingsRoutePage />,
  'project-characters': <CharactersPage />,
  'episode-characters': <CharactersPage />,
  'project-dialogs': <DialogsPage />,
  'episode-dialogs': <DialogsPage />,
  episode: <StoryboardPage />,
  project: <ProjectPage />,
}

export default function App({ user }: { user: { name: string; email: string } }) {
  return (
    <Routes>
      <Route element={<WorkspaceLayout user={user} />}>
        {workspaceRoutes.map(({ id, path, caseSensitive }) => (
          <Route key={id} path={path} caseSensitive={caseSensitive} element={pages[id]} />
        ))}
        <Route path="*" element={<ProjectsPage />} />
      </Route>
    </Routes>
  )
}
