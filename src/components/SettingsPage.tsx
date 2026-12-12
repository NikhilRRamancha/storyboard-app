import { useEffect, useRef, useState, type FormEvent } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AiSettings } from './AiSettings'
import { AgentStudio } from './AgentStudio'
import { ApiError, apiRequest } from '../lib/api'
import { type PermissionKey, type ProductionPermissions, type ProductionRole } from '../../shared/production-permissions'
import { useWorkspaceSelection } from '../lib/workspace-selection'

export type SettingsTab = 'general' | 'users' | 'roles' | 'ai' | 'agents'
const tabs: { id: SettingsTab; label: string }[] = [
  { id: 'general', label: 'General' }, { id: 'users', label: 'Users' },
  { id: 'roles', label: 'Roles' }, { id: 'ai', label: 'AI' }, { id: 'agents', label: 'Storyboard Playground' },
]
export function isSettingsTab(value: string): value is SettingsTab {
  return tabs.some((tab) => tab.id === value)
}
type Props = { tab: SettingsTab; user: { name: string; email: string } }
type UserPage = {
  items: { id: string; name: string; email: string; isWorkspaceAdmin: boolean }[]
  page: number; total: number; totalPages: number
}
type Team = { invitations: { email: string }[] }
type RoleDefinition = { role: ProductionRole; name: string; permissions: ProductionPermissions }
const editPermissions: { key: PermissionKey; label: string }[] = [
  { key: 'editScript', label: 'Edit script' },
  { key: 'editCharacters', label: 'Edit characters' },
  { key: 'editWardrobe', label: 'Edit wardrobe' },
  { key: 'editCallSheet', label: 'Edit call sheet' },
]

function InviteDialog({ workspaceId, onClose }: { workspaceId: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const client = useQueryClient()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = () => { dialog.current?.close(); onClose() }
  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) {
      element.showModal()
      element.querySelector('input')?.focus()
    }
  }, [])
  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await apiRequest(`/api/workspace-team?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'POST', body: JSON.stringify({ email }) })
      await client.invalidateQueries({ queryKey: ['workspace-team', workspaceId] })
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not invite user.')
    } finally { setBusy(false) }
  }
  return <dialog ref={dialog} className="project-modal invite-dialog" aria-labelledby="invite-title" onClose={onClose} onCancel={(event) => { event.preventDefault(); if (!busy) close() }} onKeyDown={(event) => { if (event.key === 'Escape' && !busy) { event.preventDefault(); close() } }}>
    <div className="project-modal-heading"><h2 id="invite-title">Invite an existing account</h2>
      <button type="button" className="project-modal-close" aria-label="Close invitation" disabled={busy} onClick={close}>×</button></div>
    <p className="ai-settings-help">The user must accept the invitation in the app. No email is sent. Account email addresses are not verified; confirm the account with the recipient before assigning projects.</p>
    <form className="ai-settings-form" onSubmit={(event) => void invite(event)}>
      <label>Email <input className="form-control" type="email" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} autoFocus /></label>
      {error && <p className="ai-settings-error" role="alert">{error}</p>}
      <div><button className="button button-primary" disabled={busy} type="submit">{busy ? 'Inviting...' : 'Invite user'}</button></div>
    </form>
  </dialog>
}

function WorkspaceUsers({ workspaceId }: { workspaceId: string }) {
  const [page, setPage] = useState(1)
  const [inviting, setInviting] = useState(false)
  const [savingAdmin, setSavingAdmin] = useState('')
  const [adminError, setAdminError] = useState('')
  const client = useQueryClient()
  const users = useQuery({
    queryKey: ['production-users', workspaceId, page],
    queryFn: ({ signal }) => apiRequest<UserPage>(`/api/production-users?workspaceId=${encodeURIComponent(workspaceId)}&page=${page}&pageSize=20`, { signal }),
    staleTime: 0, gcTime: 0, retry: false, placeholderData: keepPreviousData,
  })
  const team = useQuery({
    queryKey: ['workspace-team', workspaceId],
    queryFn: ({ signal }) => apiRequest<Team>(`/api/workspace-team?workspaceId=${encodeURIComponent(workspaceId)}`, { signal }),
  })
  const forbidden = users.error instanceof ApiError && users.error.status === 403
  async function setAdmin(userId: string, isAdmin: boolean) {
    setSavingAdmin(userId); setAdminError('')
    try {
      await apiRequest(`/api/production-users?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'PATCH', body: JSON.stringify({ userId, isAdmin }) })
      await client.invalidateQueries({ queryKey: ['production-users', workspaceId] })
    } catch (reason) { setAdminError(reason instanceof Error ? reason.message : 'Could not change workspace access.') }
    finally { setSavingAdmin('') }
  }
  return <>
    <div className="ai-settings-header"><h3 className="ai-settings-subtitle">Workspace users</h3>
      <button type="button" className="button button-outline" onClick={() => setInviting(true)}>Invite user</button></div>
    {inviting && <InviteDialog workspaceId={workspaceId} onClose={() => setInviting(false)} />}
    {team.isError && <p className="ai-settings-error" role="alert">Could not load invitations: {team.error.message}</p>}
    {team.data && team.data.invitations.length > 0 && <p className="ai-settings-help">Pending invitations: {team.data.invitations.map((item) => item.email).join(', ')}</p>}
    {users.isError ? forbidden ? <p className="ai-settings-help">Only a workspace administrator can view all users.</p>
      : <div><p className="ai-settings-error" role="alert">Could not load users: {users.error.message}</p><button type="button" className="button button-outline" onClick={() => void users.refetch()}>Retry</button></div>
      : users.isFetching || users.isPending ? <p className="ai-settings-help" role="status">Loading users...</p>
        : users.data.items.length === 0 ? <p className="ai-settings-help">No users found.</p>
          : <><p className="ai-settings-help">Project owners and members in this workspace. Manage project roles in each project's settings.</p>
            <table className="ai-settings-table" tabIndex={0} aria-label="Workspace users">
              <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Workspace access</th></tr></thead>
              <tbody>{users.data.items.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.email}</td><td><select className="form-control" aria-label={`Workspace access for ${item.name}`} value={item.isWorkspaceAdmin ? 'admin' : 'user'} disabled={Boolean(savingAdmin)} onChange={(event) => void setAdmin(item.id, event.target.value === 'admin')}><option value="user">User</option><option value="admin">Admin</option></select></td></tr>)}</tbody>
            </table></>}
    {adminError && <p className="ai-settings-error" role="alert">{adminError}</p>}
    {users.data && users.data.total > 0 && <nav className="settings-users-pagination" aria-label="User pagination">
      <button type="button" className="button button-outline" disabled={users.isFetching || users.data.page <= 1} onClick={() => setPage(users.data.page - 1)}>Previous</button>
      <span aria-live="polite">{users.isFetching ? 'Loading...' : `Page ${users.data.page} of ${users.data.totalPages} · ${users.data.total} users`}</span>
      <button type="button" className="button button-outline" disabled={users.isFetching || users.data.page >= users.data.totalPages} onClick={() => setPage(users.data.page + 1)}>Next</button>
    </nav>}
  </>
}

function RolesEditor({ workspaceId }: { workspaceId: string }) {
  const client = useQueryClient()
  const roles = useQuery({ queryKey: ['workspace-roles', workspaceId], queryFn: ({ signal }) => apiRequest<RoleDefinition[]>(`/api/workspace-roles?workspaceId=${encodeURIComponent(workspaceId)}`, { signal }) })
  const [selected, setSelected] = useState<ProductionRole>('project-admin')
  const [drafts, setDrafts] = useState<Partial<Record<ProductionRole, ProductionPermissions>>>({})
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const current = drafts[selected] ?? roles.data?.find((item) => item.role === selected)?.permissions
  const selectedName = roles.data?.find((item) => item.role === selected)?.name
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError(''); setMessage('')
    try {
      const created = await apiRequest<RoleDefinition>(`/api/workspace-roles?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'POST', body: JSON.stringify({ name }) })
      await client.invalidateQueries({ queryKey: ['workspace-roles', workspaceId] })
      setName(''); setSelected(created.role); setMessage('Role created.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create role.') }
    finally { setBusy(false) }
  }
  async function save() {
    if (!current) return
    setBusy(true); setError(''); setMessage('')
    try {
      await apiRequest(`/api/workspace-roles?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'PUT', body: JSON.stringify({ role: selected, permissions: current }) })
      await Promise.all([client.invalidateQueries({ queryKey: ['workspace-roles', workspaceId] }), client.invalidateQueries({ queryKey: ['project-access'] }), client.invalidateQueries({ queryKey: ['scripts'] })])
      setMessage('Role permissions saved.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save permissions.') }
    finally { setBusy(false) }
  }
  if (roles.isPending) return <p role="status">Loading roles...</p>
  if (roles.isError) return <p className="ai-settings-error" role="alert">Could not load roles: {roles.error.message}</p>
  return <>
    <form className="ai-settings-form role-create" onSubmit={(event) => void create(event)}>
      <label>New role name <input className="form-control" value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} /></label>
      <button className="button button-outline" type="submit" disabled={busy || !name.trim()}>Create role</button>
    </form>
  <div className="roles-layout">
    <nav className="roles-nav" aria-label="Production roles">
      {roles.data.map(({ role, name: roleName }) => <button key={role} type="button" disabled={busy} className={`settings-nav-item${selected === role ? ' settings-nav-item-active' : ''}`} aria-current={selected === role ? 'true' : undefined} onClick={() => { setSelected(role); setMessage(''); setError('') }}>{roleName}</button>)}
    </nav>
    {current && <section><h3>{selectedName}</h3>
      <p className="ai-settings-help">All project members can view the script, characters, wardrobe and call sheet. Role changes apply across this workspace. Shared script and character editing is not yet available.</p>
      <fieldset className="role-permissions" disabled={busy}><legend>Permissions</legend>
        {editPermissions.map(({ key, label }) => <label key={key}><input type="checkbox" checked={current[key]} onChange={(event) => setDrafts((value) => ({ ...value, [selected]: { ...current, [key]: event.target.checked } }))} /> {label}</label>)}
      </fieldset>
      <button className="button button-primary" type="button" disabled={busy} onClick={() => void save()}>{busy ? 'Saving...' : 'Save permissions'}</button>
      {message && <p className="ai-settings-ok" role="status">{message}</p>}
      {error && <p className="ai-settings-error" role="alert">{error}</p>}
    </section>}
  </div></>
}

function WorkspaceSettings({ tab, user }: Props) {
  const { selected, loading, error } = useWorkspaceSelection()
  return <section className="ai-settings">
    <h2>{tab === 'users' ? 'Users' : 'Roles'}</h2>
    {tab === 'users' && <><p className="ai-settings-help">The account you are signed in with.</p><dl className="settings-account"><dt>Name</dt><dd>{user.name}</dd><dt>Email</dt><dd>{user.email}</dd></dl></>}
    {loading ? <p className="ai-settings-help" role="status">Loading workspace...</p>
      : error ? <p className="ai-settings-error" role="alert">Could not load workspace: {error.message}</p>
        : selected?.isAdmin ? tab === 'users' ? <WorkspaceUsers key={selected.id} workspaceId={selected.id} /> : <RolesEditor key={selected.id} workspaceId={selected.id} />
          : <p className="ai-settings-help">Only a workspace administrator can manage {tab}.</p>}
  </section>
}

export function SettingsPage({ tab, user }: Props) {
  return <div className="settings-layout">
    <nav className="settings-nav" aria-label="Settings sections">{tabs.map((item) => <Link key={item.id} className={`settings-nav-item${item.id === tab ? ' settings-nav-item-active' : ''}`} aria-current={item.id === tab ? 'page' : undefined} to={`/settings/${item.id}`}>{item.label}</Link>)}</nav>
    <div className="settings-content">
      {tab === 'general' && <section className="ai-settings"><h2>General</h2><p className="ai-settings-help">Workspace preferences will appear here.</p></section>}
      {(tab === 'users' || tab === 'roles') && <WorkspaceSettings tab={tab} user={user} />}
      {tab === 'ai' && <AiSettings />}
      {tab === 'agents' && <AgentStudio />}
    </div>
  </div>
}
