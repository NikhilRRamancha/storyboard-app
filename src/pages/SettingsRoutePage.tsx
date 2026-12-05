import { SettingsPage } from '../components/SettingsPage'
import { useWorkspacePage } from './workspace-context'
import { WorkspacePicker } from '../components/WorkspaceSelection'

export function SettingsRoutePage() {
  const { route, user } = useWorkspacePage()
  return <div className="workspace-scroll"><WorkspacePicker /><SettingsPage tab={route.settingsTab ?? 'general'} user={user} /></div>
}
