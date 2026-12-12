import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { type ProductionRole } from '../../shared/production-permissions'
import { Icon } from '../components/StoryboardPrimitives'
import { apiRequest } from '../lib/api'
import { ProjectAgentAssignments } from '../components/ProjectAgentAssignments'

type Member = { id: string; name: string; email: string; assigned: boolean; isOwner: boolean; roles: ProductionRole[] }
type Role = { role: ProductionRole; name: string }
type ProjectTeam = { project: { id: string; title: string }; members: Member[]; roles: Role[] }

function MemberDialog({ member, members, available, busy, save, close }: {
  member: Member | null
  members: Member[]
  available: Role[]
  busy: boolean
  save: (userId: string, roles: ProductionRole[] | null) => Promise<void>
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const errorMessage = useRef<HTMLParagraphElement>(null)
  const [memberId, setMemberId] = useState(member?.id ?? '')
  const [roles, setRoles] = useState<ProductionRole[]>(member?.roles ?? ['viewer'])
  const [error, setError] = useState('')
  const selectedNames = available.filter(({ role }) => roles.includes(role)).map(({ name }) => name)

  useEffect(() => {
    dialog.current?.showModal()
    dialog.current?.querySelector<HTMLElement>(member ? 'summary' : 'select')?.focus()
  }, [member])
  useEffect(() => {
    if (error) errorMessage.current?.focus()
  }, [error])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    try {
      await save(memberId, roles)
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update project membership.')
    }
  }

  async function remove() {
    if (!member || !window.confirm(`Remove ${member.name} from this project?`)) return
    setError('')
    try {
      await save(member.id, null)
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not remove project member.')
    }
  }

  return <dialog ref={dialog} className="project-modal project-member-dialog" aria-labelledby="project-member-title"
    onCancel={(event) => { if (busy) event.preventDefault() }} onClose={close}
    onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); if (!busy) close() } }}>
    <div className="project-modal-heading">
      <h2 id="project-member-title">{member ? 'Edit project member' : 'Add workspace member'}</h2>
      <button type="button" className="project-modal-close" aria-label="Close" disabled={busy} onClick={close}>×</button>
    </div>
    <form className="auth-form project-member-form" onSubmit={(event) => void submit(event)}>
      {member ? <p className="project-member-identity"><strong>{member.name}</strong><br />{member.email}</p>
        : <label>Member
          <select required value={memberId} disabled={busy} onChange={(event) => setMemberId(event.target.value)}>
            <option value="">Select a member</option>
            {members.map((item) => <option value={item.id} key={item.id}>{item.name} ({item.email})</option>)}
          </select>
        </label>}
      {!member && members.length === 0 && <p className="auth-description">All workspace members are already assigned to this project.</p>}
      <div className="project-role-select">
        <span id="project-role-label">Roles</span>
        <details>
          <summary aria-labelledby="project-role-label project-role-selection" aria-disabled={busy}>
            <span id="project-role-selection">{selectedNames.length ? selectedNames.join(', ') : 'Select roles'}</span>
          </summary>
          <fieldset disabled={busy} aria-label="Select roles">
            {available.map(({ role, name }) => <label key={role}>
              <input type="checkbox" checked={roles.includes(role)} onChange={() => setRoles(
                roles.includes(role) ? roles.filter((item) => item !== role) : [...roles, role],
              )} /> {name}
            </label>)}
          </fieldset>
        </details>
      </div>
      {error && <p ref={errorMessage} className="auth-error" role="alert" tabIndex={-1}>{error}</p>}
      <div className="project-modal-actions">
        {member && <button type="button" className="button button-outline" disabled={busy} onClick={() => void remove()}>Remove from project</button>}
        <button type="button" className="button button-outline" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="button project-member-save" disabled={busy || !memberId || roles.length === 0}>{busy ? 'Saving...' : member ? 'Save roles' : 'Add to project'}</button>
      </div>
    </form>
  </dialog>
}

export function ProjectSettingsPage() {
  const { projectId = '' } = useParams()
  const client = useQueryClient()
  const team = useQuery({
    queryKey: ['project-team', projectId],
    queryFn: ({ signal }) => apiRequest<ProjectTeam>(`/api/project-team?projectId=${encodeURIComponent(projectId)}`, { signal }),
  })
  const [dialog, setDialog] = useState<{ member: Member | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function save(userId: string, selectedRoles: ProductionRole[] | null) {
    setBusy(true); setMessage('')
    try {
      await apiRequest(`/api/project-team?projectId=${encodeURIComponent(projectId)}`, {
        method: selectedRoles ? 'PUT' : 'DELETE', body: JSON.stringify(selectedRoles ? { userId, roles: selectedRoles } : { userId }),
      })
      await Promise.all([
        client.invalidateQueries({ queryKey: ['project-team', projectId] }),
        client.invalidateQueries({ queryKey: ['project-access', projectId] }),
        client.invalidateQueries({ queryKey: ['production-users'] }),
        client.invalidateQueries({ queryKey: ['scripts'] }),
      ])
      setMessage('Project membership updated.')
    } finally { setBusy(false) }
  }
  return <main className="auth-page wardrobe-route project-settings-page">
    <section className="auth-card wardrobe-route-card">
      <Link className="breadcrumb-link" to="/">All projects</Link>
      <h1>Project settings</h1>
      {team.isPending && <p role="status">Loading project users...</p>}
      {team.isError && <p className="auth-error" role="alert">Could not load project users: {team.error.message}</p>}
      {team.data && <>
        <p className="auth-description">{team.data.project.title}</p>
        <div className="project-users-heading">
          <h2>Project users</h2>
          <button type="button" className="button button-outline" onClick={() => { setMessage(''); setDialog({ member: null }) }}>Add workspace member</button>
        </div>
        <div className="project-users-table-wrap" tabIndex={0} role="region" aria-label="Project users table">
          <table className="project-users-table">
            <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Roles</th><th scope="col">Actions</th></tr></thead>
            <tbody>{team.data.members.filter((member) => member.assigned).map((member) => <tr key={member.id}>
              <td>{member.name}</td><td>{member.email}</td>
              <td>{member.isOwner ? 'Project owner' : member.roles.map((role) => team.data.roles.find((item) => item.role === role)?.name ?? role).join(', ')}</td>
              <td>{!member.isOwner && <button type="button" className="button button-outline project-user-edit"
                aria-label={`Edit ${member.name}`} title={`Edit ${member.name}`} onClick={() => { setMessage(''); setDialog({ member }) }}>
                <Icon name="edit" size={16} />
              </button>}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {dialog && <MemberDialog member={dialog.member} members={team.data.members.filter((member) => !member.assigned)}
          available={team.data.roles} busy={busy} save={save} close={() => setDialog(null)} />}
        <ProjectAgentAssignments projectId={projectId} />
      </>}
      {message && <p className="ai-settings-ok" role="status">{message}</p>}
    </section>
  </main>
}
