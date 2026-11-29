import { AiSettings } from './AiSettings'

export type SettingsTab = 'general' | 'users' | 'ai'

const tabs: { id: SettingsTab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'users', label: 'Users' },
  { id: 'ai', label: 'AI' },
]

export function isSettingsTab(value: string): value is SettingsTab {
  return tabs.some((tab) => tab.id === value)
}

type Props = {
  tab: SettingsTab
  user: { name: string; email: string }
  onNavigate: (path: string) => void
}

export function SettingsPage({ tab, user, onNavigate }: Props) {
  return (
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">
        {tabs.map((item) => (
          <a
            key={item.id}
            href={`/settings/${item.id}`}
            className={`settings-nav-item${item.id === tab ? ' settings-nav-item-active' : ''}`}
            aria-current={item.id === tab ? 'page' : undefined}
            onClick={(event) => {
              event.preventDefault()
              onNavigate(`/settings/${item.id}`)
            }}
          >
            {item.label}
          </a>
        ))}
      </nav>
      <div className="settings-content">
        {tab === 'general' && (
          <section className="ai-settings">
            <h2>General</h2>
            <p className="ai-settings-help">Workspace preferences will appear here.</p>
          </section>
        )}
        {tab === 'users' && (
          <section className="ai-settings">
            <h2>Users</h2>
            <p className="ai-settings-help">The account you are signed in with.</p>
            <dl className="settings-account">
              <dt>Name</dt>
              <dd>{user.name}</dd>
              <dt>Email</dt>
              <dd>{user.email}</dd>
            </dl>
          </section>
        )}
        {tab === 'ai' && <AiSettings />}
      </div>
    </div>
  )
}
