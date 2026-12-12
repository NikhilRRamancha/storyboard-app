import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { apiRequest } from '../lib/api'

type AgentSummary = { id: string; name: string; role: string; description: string }
type ProjectAgents = { agents: AgentSummary[]; assignedIds: string[] }

export function ProjectAgentAssignments({ projectId }: { projectId: string }) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['project-agents', projectId],
    queryFn: ({ signal }) => apiRequest<ProjectAgents>(`/api/project-agents?scriptId=${encodeURIComponent(projectId)}`, { signal }),
  })
  const [editedIds, setEditedIds] = useState<string[] | null>(null)
  const assignedIds = editedIds ?? query.data?.assignedIds ?? []
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  async function save() {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      await apiRequest(`/api/project-agents?scriptId=${encodeURIComponent(projectId)}`, {
        method: 'PUT',
        body: JSON.stringify({ agentIds: assignedIds }),
      })
      await client.invalidateQueries({ queryKey: ['project-agents', projectId] })
      setEditedIds(null)
      setStatus('Project agents saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update project agents.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="project-agent-assignments" aria-labelledby="project-agents-heading">
    <div className="project-users-heading">
      <div>
        <h2 id="project-agents-heading">Storyboard Playground crew</h2>
        <p className="ai-settings-help">Choose agents from your library to associate with this project. This first version saves assignments; screenplay and shot-plan generation will be added separately.</p>
      </div>
    </div>
    {query.isPending && <p className="ai-settings-help" role="status">Loading agents...</p>}
    {query.isError && <p className="ai-settings-error" role="alert">Could not load project agents: {query.error.message}</p>}
    {query.data && query.data.agents.length === 0 && <p className="ai-settings-help">You have no agents yet. <Link to="/settings/agents">Create one in Storyboard Playground</Link>.</p>}
    {query.data && query.data.agents.length > 0 && <>
      <fieldset className="project-agent-list" disabled={busy}>
        <legend>Assigned agents</legend>
        {query.data.agents.map((agent) => (
          <label key={agent.id} className="project-agent-option">
            <input type="checkbox" checked={assignedIds.includes(agent.id)} onChange={() => setEditedIds((current) => {
              const previous = current ?? query.data?.assignedIds ?? []
              return previous.includes(agent.id) ? previous.filter((id) => id !== agent.id) : [...previous, agent.id]
            })} />
            <span><strong>{agent.name}</strong><small>{agent.role}{agent.description ? ` · ${agent.description}` : ''}</small></span>
          </label>
        ))}
      </fieldset>
      <button type="button" className="button button-primary" disabled={busy || query.isPending} onClick={() => void save()}>{busy ? 'Saving...' : 'Save crew'}</button>
    </>}
    {status && <p className="ai-settings-ok" role="status">{status}</p>}
    {error && <p className="ai-settings-error" role="alert">{error}</p>}
  </section>
}
