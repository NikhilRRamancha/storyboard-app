import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest } from '../lib/api'
import { WorkspaceContext, useWorkspaceSelection, type Workspace, type WorkspaceList } from '../lib/workspace-selection'

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [selectedId, setSelectedId] = useState('')
  const query = useQuery({
    queryKey: ['workspaces'],
    queryFn: ({ signal }) => apiRequest<WorkspaceList>('/api/workspaces', { signal }),
    staleTime: 0,
    refetchInterval: 30_000,
  })
  const selected = query.data?.workspaces.find((item) => item.id === selectedId)
    ?? query.data?.workspaces.find((item) => item.isPersonal)
    ?? query.data?.workspaces[0]
  return <WorkspaceContext.Provider value={{ selected, setSelectedId, data: query.data, error: query.error, loading: query.isPending }}>{children}</WorkspaceContext.Provider>
}

export function WorkspacePicker() {
  const { selected, setSelectedId, data, error, loading } = useWorkspaceSelection()
  const client = useQueryClient()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setActionError('')
    try {
      const workspace = await apiRequest<Workspace>('/api/workspaces', { method: 'POST', body: JSON.stringify({ name }) })
      await client.invalidateQueries({ queryKey: ['workspaces'] })
      setSelectedId(workspace.id)
      setName('')
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Could not create workspace.')
    } finally {
      setBusy(false)
    }
  }
  const respond = async (workspaceId: string, action: 'accept' | 'decline') => {
    setBusy(true)
    setActionError('')
    try {
      await apiRequest('/api/workspaces', { method: 'PATCH', body: JSON.stringify({ workspaceId, action }) })
      await client.invalidateQueries({ queryKey: ['workspaces'] })
      if (action === 'accept') setSelectedId(workspaceId)
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Could not respond to invitation.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="workspace-picker" aria-label="Workspace selection">
      {loading ? <p role="status">Loading workspaces...</p> : error ? <div><p className="ai-settings-error" role="alert">Could not load workspaces: {error.message}</p><button className="button button-outline" type="button" onClick={() => void client.invalidateQueries({ queryKey: ['workspaces'] })}>Retry</button></div> : (
        <>
          <label>Workspace <select className="form-control" value={selected?.id ?? ''} onChange={(event) => setSelectedId(event.target.value)} disabled={busy}>
            {data?.workspaces.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <form onSubmit={(event) => void create(event)} className="workspace-picker-create">
            <label>New workspace name <input className="form-control" value={name} onChange={(event) => setName(event.target.value)} maxLength={200} required /></label>
            <button type="submit" className="button button-outline" disabled={busy}>Create workspace</button>
          </form>
          {data?.invitations.map((invitation) => (
            <div className="workspace-invitation" key={invitation.id}>
              <span>Invitation to {invitation.name}</span>
              <button type="button" className="button button-outline" disabled={busy} onClick={() => void respond(invitation.id, 'accept')}>Accept</button>
              <button type="button" className="button button-outline" disabled={busy} onClick={() => void respond(invitation.id, 'decline')}>Decline</button>
            </div>
          ))}
        </>
      )}
      {actionError && <p className="ai-settings-error" role="alert">{actionError}</p>}
    </section>
  )
}
