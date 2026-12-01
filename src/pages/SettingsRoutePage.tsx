import { SettingsPage } from '../components/SettingsPage'
import { useWorkspacePage } from './workspace-context'

export function SettingsRoutePage() {
  const { route, user } = useWorkspacePage()
  return <div className="workspace-scroll"><SettingsPage tab={route.settingsTab ?? 'general'} user={user} /></div>
}
