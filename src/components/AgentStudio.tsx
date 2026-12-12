import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest } from '../lib/api'
import { crewRoles, sameCrewRole, type AiAgentConfig, type AiAgentPreferences, type AiSkillRecord } from '../../shared/ai-agents'
import { CrewSkillLibrary } from './CrewSkillLibrary'

type AgentRecord = AiAgentConfig & { id: string; createdAt: string; updatedAt: string }
type PlaygroundResult = { text: string; model: string }

const emptyPreferences: AiAgentPreferences = {
  cameraPosition: '',
  lens: '',
  framing: '',
  cameraMovement: '',
  lighting: '',
  composition: '',
}

function newAgent(role: string = crewRoles[0]): AiAgentConfig {
  return {
    name: '',
    role,
    description: '',
    instructions: '',
    skills: [],
    skillIds: [],
    preferences: { ...emptyPreferences },
  }
}

function asConfig(agent: AgentRecord): AiAgentConfig {
  return {
    name: agent.name,
    role: agent.role,
    description: agent.description,
    instructions: agent.instructions,
    skills: agent.skills,
    skillIds: agent.skillIds ?? [],
    preferences: { ...emptyPreferences, ...agent.preferences },
  }
}

const preferenceFields: { key: keyof AiAgentPreferences; label: string; placeholder: string }[] = [
  { key: 'cameraPosition', label: 'Camera position', placeholder: 'For example: favor close, subject-level perspectives' },
  { key: 'lens', label: 'Lens preferences', placeholder: 'For example: 35mm for environmental coverage' },
  { key: 'framing', label: 'Framing', placeholder: 'For example: balanced negative space, deliberate headroom' },
  { key: 'cameraMovement', label: 'Camera movement', placeholder: 'For example: restrained dolly or motivated handheld' },
  { key: 'lighting', label: 'Lighting', placeholder: 'For example: motivated practicals and soft contrast' },
  { key: 'composition', label: 'Composition', placeholder: 'Describe the visual priorities this agent should consider' },
]

export function AgentStudio() {
  const client = useQueryClient()
  const agents = useQuery({
    queryKey: ['ai-agents'],
    queryFn: ({ signal }) => apiRequest<AgentRecord[]>('/api/ai-agents', { signal }),
  })
  const skills = useQuery({
    queryKey: ['ai-skills'],
    queryFn: ({ signal }) => apiRequest<AiSkillRecord[]>('/api/ai-skills', { signal }),
  })
  const [selectedRole, setSelectedRole] = useState<string>(crewRoles[0])
  const [agentId, setAgentId] = useState('')
  const [draft, setDraft] = useState<AiAgentConfig>(() => newAgent())
  const [savedDraft, setSavedDraft] = useState(() => JSON.stringify(newAgent()))
  const [skillEditing, setSkillEditing] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [result, setResult] = useState<PlaygroundResult | null>(null)
  const [busy, setBusy] = useState<'save' | 'test' | ''>('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const roles = [...new Set<string>([
    ...crewRoles,
    ...(agents.data ?? []).map((agent) => agent.role),
    ...(skills.data ?? []).map((skill) => skill.role),
  ])].filter((role, index, all) => all.findIndex((other) => sameCrewRole(other, role)) === index)
  const roleAgents = (agents.data ?? []).filter((agent) => sameCrewRole(agent.role, selectedRole))
  const roleSkills = (skills.data ?? []).filter((skill) => sameCrewRole(skill.role, selectedRole))

  function canDiscard() {
    return JSON.stringify(draft) === savedDraft || window.confirm('Discard unsaved profile changes?')
  }

  function startProfile(role: string) {
    if (!canDiscard()) return
    const next = newAgent(role)
    setSelectedRole(role)
    setAgentId('')
    setDraft(next)
    setSavedDraft(JSON.stringify(next))
    setResult(null)
    setError('')
    setStatus('')
  }

  function chooseAgent(agent: AgentRecord) {
    if (agent.id === agentId || !canDiscard()) return
    const next = asConfig(agent)
    setAgentId(agent.id)
    setDraft(next)
    setSavedDraft(JSON.stringify(next))
    setResult(null)
    setError('')
    setStatus('')
  }

  function updateDraft(patch: Partial<AiAgentConfig>) {
    setDraft((current) => ({ ...current, ...patch }))
    setResult(null)
    setStatus('')
  }

  async function saveAgent() {
    setBusy('save')
    setError('')
    setStatus('')
    try {
      const saved = await apiRequest<AgentRecord>(agentId ? `/api/ai-agents?id=${encodeURIComponent(agentId)}` : '/api/ai-agents', {
        method: agentId ? 'PUT' : 'POST',
        body: JSON.stringify(draft),
      })
      setAgentId(saved.id)
      setDraft(asConfig(saved))
      setSavedDraft(JSON.stringify(asConfig(saved)))
      await Promise.all([
        client.invalidateQueries({ queryKey: ['ai-agents'] }),
        client.invalidateQueries({ queryKey: ['project-agents'] }),
      ])
      setStatus('Crew profile saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this agent.')
    } finally {
      setBusy('')
    }
  }

  async function testAgent() {
    setBusy('test')
    setError('')
    setStatus('')
    setResult(null)
    try {
      const next = await apiRequest<PlaygroundResult>('/api/ai-agent-playground', {
        method: 'POST',
        body: JSON.stringify({ agent: draft, prompt }),
      })
      setResult(next)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not run this agent.')
    } finally {
      setBusy('')
    }
  }

  async function deleteAgent() {
    if (!agentId || !window.confirm('Delete this agent? It must first be unassigned from every project.')) return
    setBusy('save')
    setError('')
    setStatus('')
    try {
      await apiRequest(`/api/ai-agents?id=${encodeURIComponent(agentId)}`, { method: 'DELETE' })
      setAgentId('')
      setDraft(newAgent(selectedRole))
      setSavedDraft(JSON.stringify(newAgent(selectedRole)))
      setResult(null)
      await client.invalidateQueries({ queryKey: ['ai-agents'] })
      setStatus('Agent deleted.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete this agent.')
    } finally {
      setBusy('')
    }
  }

  return (
    <section className="ai-settings agent-studio">
      <div className="ai-settings-header">
        <div>
          <h2>Storyboard Playground</h2>
          <p className="ai-settings-help">Choose a crew role, build reusable skills, and create different creative profiles. These are production crew, not cast or characters.</p>
        </div>
        <button type="button" className="button button-outline" disabled={Boolean(busy)} onClick={() => startProfile(selectedRole)}>New {selectedRole.toLowerCase()} profile</button>
      </div>

      {agents.isError && <p className="ai-settings-error" role="alert">Could not load agents: {agents.error.message}</p>}
      <div className="agent-studio-grid">
        <nav className="agent-studio-list" aria-label="Crew roles">
          <h3 className="ai-settings-subtitle">Crew roles</h3>
          {roles.map((role) => (
            <button key={role} type="button" className={`agent-list-item${sameCrewRole(role, selectedRole) ? ' agent-list-item-active' : ''}`}
              aria-current={sameCrewRole(role, selectedRole) ? 'true' : undefined} disabled={Boolean(busy) || skillEditing}
              onClick={() => { if (!sameCrewRole(role, selectedRole)) startProfile(role) }}>
              <strong>{role}</strong><span>{(skills.data ?? []).filter((skill) => sameCrewRole(skill.role, role)).length} skills</span>
            </button>
          ))}
        </nav>

        <div className="crew-role-content">
          <CrewSkillLibrary key={selectedRole} role={selectedRole} skills={roleSkills} loading={skills.isPending}
            error={skills.isError ? skills.error.message : undefined} onEditingChange={setSkillEditing}
            onSaved={() => setResult(null)} />
          <section aria-label={`${selectedRole} profiles`} className="crew-profiles">
            <h3 className="ai-settings-subtitle">{selectedRole} profiles</h3>
            <p className="ai-settings-help">Create multiple styles for this role, each with its own skills and preferences.</p>
          {agents.isPending ? <p className="ai-settings-help" role="status">Loading profiles...</p>
            : roleAgents.length ? roleAgents.map((agent) => (
              <button key={agent.id} type="button" className={`agent-list-item${agent.id === agentId ? ' agent-list-item-active' : ''}`}
                aria-current={agent.id === agentId ? 'true' : undefined} disabled={Boolean(busy)} onClick={() => chooseAgent(agent)}>
                <strong>{agent.name}</strong><span>{agent.skillIds?.length ?? 0} reusable skills</span>
              </button>
            )) : !agents.isError && <p className="ai-settings-help">No profiles yet for this crew role.</p>}
          </section>

        <div className="agent-studio-editor">
          <form className="ai-settings-form" onSubmit={(event) => { event.preventDefault(); void saveAgent() }}>
            <fieldset disabled={Boolean(busy)} className="crew-editor-fields">
            <legend>{agentId ? 'Edit' : 'Create'} {selectedRole.toLowerCase()} profile</legend>
            <label>Name <input className="form-control" value={draft.name} maxLength={100} required onChange={(event) => updateDraft({ name: event.target.value })} /></label>
            <p className="ai-settings-help">Crew role: {draft.role}</p>
            <label>Description <textarea className="form-control" rows={2} maxLength={1000} value={draft.description} onChange={(event) => updateDraft({ description: event.target.value })} /></label>
            <fieldset className="agent-preferences" disabled={skills.isPending || skills.isError}>
              <legend>Profile skills ({draft.skillIds.length}/20)</legend>
              {roleSkills.map((skill) => <label key={skill.id} className="crew-skill-choice">
                <input type="checkbox" checked={draft.skillIds.includes(skill.id)}
                  disabled={!draft.skillIds.includes(skill.id) && draft.skillIds.length >= 20}
                  onChange={() => updateDraft({ skillIds: draft.skillIds.includes(skill.id)
                    ? draft.skillIds.filter((id) => id !== skill.id) : [...draft.skillIds, skill.id] })} />
                <span>{skill.name}</span>
              </label>)}
              {!skills.isPending && !skills.isError && roleSkills.length === 0 && <p className="ai-settings-help">Add a skill above to make it available here.</p>}
            </fieldset>
            {draft.skills.length > 0 && <div>
              <p className="ai-settings-help">Legacy skill notes (preserved from your existing profile). Create reusable versions above to give them instructions.</p>
              <ul>{draft.skills.map((skill, index) => <li key={`${index}-${skill}`}>{skill}
                {' '}<button type="button" className="button button-outline" aria-label={`Remove legacy skill ${skill}`}
                  onClick={() => updateDraft({ skills: draft.skills.filter((_, itemIndex) => itemIndex !== index) })}>Remove</button>
              </li>)}</ul>
            </div>}
            <label>Profile instructions <textarea className="form-control" rows={5} maxLength={6000} value={draft.instructions} placeholder="Describe how this crew member should approach creative work." onChange={(event) => updateDraft({ instructions: event.target.value })} /></label>

            <fieldset className="agent-preferences">
              <legend>Style preferences</legend>
              {preferenceFields.map(({ key, label, placeholder }) => (
                <label key={key}>{label}
                  <textarea className="form-control" rows={2} value={draft.preferences[key]} maxLength={key === 'lens' ? 500 : 800} placeholder={placeholder}
                    onChange={(event) => updateDraft({ preferences: { ...draft.preferences, [key]: event.target.value } })} />
                </label>
              ))}
            </fieldset>

            <div className="ai-settings-actions">
              <button className="button button-primary" type="submit" disabled={Boolean(busy) || !draft.name.trim() || !draft.role.trim()}>{busy === 'save' ? 'Saving...' : 'Save profile'}</button>
              {agentId && <button className="button button-outline" type="button" disabled={Boolean(busy)} onClick={() => void deleteAgent()}>Delete</button>}
            </div>
            </fieldset>
          </form>

          <section className="agent-playground" aria-labelledby="agent-playground-heading">
            <h3 id="agent-playground-heading" className="ai-settings-subtitle">Test in the playground</h3>
            <p className="ai-settings-help">Tests use your configured AI connection and do not save or change project content.</p>
            <label className="agent-playground-prompt">Test prompt
              <textarea className="form-control" rows={4} maxLength={4000} value={prompt} disabled={Boolean(busy)} placeholder="Ask this crew profile to help with a scene, shot, or creative decision." onChange={(event) => { setPrompt(event.target.value); setResult(null); setStatus('') }} />
            </label>
            <button type="button" className="button button-outline" disabled={Boolean(busy) || skillEditing || skills.isPending || skills.isError || !prompt.trim() || !draft.name.trim() || !draft.role.trim()} onClick={() => void testAgent()}>{busy === 'test' ? 'Running agent...' : 'Run test'}</button>
            {result && <div className="agent-playground-result" aria-live="polite"><div className="agent-result-meta">Response · {result.model}</div><p>{result.text}</p></div>}
            {status && <p className="ai-settings-ok" role="status">{status}</p>}
            {error && <p className="ai-settings-error" role="alert">{error}</p>}
          </section>
        </div>
        </div>
      </div>
    </section>
  )
}
