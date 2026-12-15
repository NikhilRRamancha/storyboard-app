import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { sameCrewRole, type AiSkillConfig, type AiSkillRecord } from '../../shared/ai-agents'
import { directingSkillTemplates } from '../../shared/direction-skills'
import { apiRequest } from '../lib/api'

export function CrewSkillLibrary({ role, skills, loading, error, onEditingChange, onSaved }: {
  role: string
  skills: AiSkillRecord[]
  loading: boolean
  error?: string
  onEditingChange: (editing: boolean) => void
  onSaved: () => void
}) {
  const client = useQueryClient()
  const [editor, setEditor] = useState<{ id?: string; draft: AiSkillConfig; isStarter?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [status, setStatus] = useState('')
  const directingStarter = directingSkillTemplates.find((template) => sameCrewRole(template.role, role))

  function edit(skill?: AiSkillRecord) {
    setEditor({ id: skill?.id, draft: skill
      ? { name: skill.name, role: skill.role, description: skill.description, instructions: skill.instructions }
      : { name: '', role, description: '', instructions: '' } })
    setSaveError('')
    setStatus('')
    onEditingChange(true)
  }

  function close() {
    setEditor(null)
    setSaveError('')
    onEditingChange(false)
  }

  function useDirectingStarter() {
    if (!directingStarter) return
    setEditor({ draft: { ...directingStarter }, isStarter: true })
    setSaveError('')
    setStatus('')
    onEditingChange(true)
  }

  async function save() {
    if (!editor) return
    setBusy(true)
    setSaveError('')
    try {
      await apiRequest(editor.id ? `/api/ai-skills?id=${encodeURIComponent(editor.id)}` : '/api/ai-skills', {
        method: editor.id ? 'PUT' : 'POST',
        body: JSON.stringify(editor.draft),
      })
      await client.invalidateQueries({ queryKey: ['ai-skills'] })
      onSaved()
      close()
      setStatus('Skill saved. It is now available to profiles in this crew role.')
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : 'Could not save this skill.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="crew-skill-library" aria-labelledby="crew-skills-heading">
    <div className="ai-settings-header">
      <h3 id="crew-skills-heading" className="ai-settings-subtitle">{role} skills</h3>
      <button type="button" className="button button-outline" disabled={Boolean(editor) || loading || Boolean(error)}
        onClick={() => edit()}>Add skill</button>
      {directingStarter && <button type="button" className="button button-outline"
        disabled={Boolean(editor) || loading || Boolean(error)} onClick={useDirectingStarter}>Use directing starter</button>}
    </div>
    <p className="ai-settings-help">Your reusable skills for this role. Editing a skill updates it for every profile that uses it. Select skills for each profile below.</p>
    {loading && <p role="status">Loading skills...</p>}
    {error && <p className="ai-settings-error" role="alert">Could not load skills: {error}</p>}
    {!loading && !error && (skills.length === 0
      ? <p className="ai-settings-help">No skills yet for this crew role. Add your first skill.</p>
      : <ul className="crew-skill-catalog">{skills.map((skill) => <li key={skill.id}>
        <div><strong>{skill.name}</strong>{skill.description && <p>{skill.description}</p>}
          <details><summary>View instructions</summary><p>{skill.instructions}</p></details></div>
        <button type="button" className="button button-outline" disabled={Boolean(editor)} onClick={() => edit(skill)}
          aria-label={`Edit ${skill.name}`}>Edit</button>
      </li>)}</ul>)}
    {editor && <form className="ai-settings-form crew-skill-editor" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <h4>{editor.id ? 'Edit skill' : 'Create skill'} for {role}</h4>
      <p className="ai-settings-help">{editor.isStarter
        ? 'Review and edit this starter before saving. It will not be saved or assigned to a profile unless you choose Save skill.'
        : 'Save or cancel this skill before switching crew roles.'}</p>
      <fieldset disabled={busy} className="crew-editor-fields">
        <label>Skill name <input className="form-control" required maxLength={100} value={editor.draft.name}
          onChange={(event) => setEditor({ ...editor, draft: { ...editor.draft, name: event.target.value } })} /></label>
        <label>Skill description <textarea className="form-control" rows={2} maxLength={1000} value={editor.draft.description}
          onChange={(event) => setEditor({ ...editor, draft: { ...editor.draft, description: event.target.value } })} /></label>
        <label>Skill instructions <textarea className="form-control" required rows={5} maxLength={6000} value={editor.draft.instructions}
          placeholder="Describe the steps and guidance the AI should follow when using this skill."
          onChange={(event) => setEditor({ ...editor, draft: { ...editor.draft, instructions: event.target.value } })} /></label>
        <div className="ai-settings-actions">
          <button type="submit" className="button button-primary" disabled={!editor.draft.name.trim() || !editor.draft.instructions.trim()}>{busy ? 'Saving...' : 'Save skill'}</button>
          <button type="button" className="button button-outline" onClick={close}>Cancel</button>
        </div>
      </fieldset>
      {saveError && <p className="ai-settings-error" role="alert">{saveError}</p>}
    </form>}
    {status && <p className="ai-settings-ok" role="status">{status}</p>}
  </section>
}
