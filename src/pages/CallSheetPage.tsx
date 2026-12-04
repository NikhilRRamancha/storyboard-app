import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { callSheetDataSchema, emptyCallSheet, type CallSheetData, type CallSheetRecord } from '../../shared/call-sheet'
import { ApiError, apiRequest } from '../lib/api'
import { projectPath } from '../lib/routes'
import { BoardLayout } from './BoardLayout'
import { useWorkspacePage } from './workspace-context'

type SceneOption = { id: string; title: string; location: string; act: string; episode: string | null }
type Response = { sheet: CallSheetRecord | null; scenes: SceneOption[] }
type Draft = { revision: number | null; data: CallSheetData }

export function CallSheetPage() {
  const { route, script, loadError, canEditCallSheet } = useWorkspacePage()
  const query = new URLSearchParams({ scriptId: route.projectId })
  if (route.episodeId) query.set('episodeId', route.episodeId)
  const url = `/api/call-sheets?${query}`
  const key = ['call-sheet', route.projectId, route.episodeId]
  const sheet = useQuery({ queryKey: key, queryFn: ({ signal }) => apiRequest<Response>(url, { signal }), enabled: Boolean(route.projectId && script && !script.aiVideo), staleTime: 0 })

  if (!script && !loadError) return <div className="workspace-scroll"><p role="status">Opening project…</p></div>
  if (!script) return <div className="workspace-scroll"><p className="projects-error" role="alert">Could not open project: {loadError}</p></div>
  if (script.aiVideo) return <div className="workspace-scroll"><p role="alert">Call sheets are not available for AI video projects. <Link className="breadcrumb-link" to={projectPath(route.projectId, route.episodeId || undefined)}>Return to board</Link></p></div>
  return <BoardLayout>
    {sheet.isPending ? <p role="status">Loading call sheet…</p>
      : sheet.isError ? <div><p className="projects-error" role="alert">Could not load call sheet: {sheet.error.message}</p><button className="button button-outline" onClick={() => void sheet.refetch()}>Retry</button></div>
        : <CallSheetContent key={`${route.projectId}:${route.episodeId}`} url={url} queryKey={key} initial={sheet.data} canEdit={canEditCallSheet} />}
  </BoardLayout>
}

function CallSheetContent({ url, queryKey, initial, canEdit }: { url: string; queryKey: string[]; initial: Response; canEdit: boolean }) {
  const [editing, setEditing] = useState(false)
  const client = useQueryClient()
  const hasDraft = canEdit && Boolean(client.getQueryData<Draft>([...queryKey, 'draft']))
  return <>
    <div className="call-sheet-heading">
      <div><h2>Call sheet</h2><p className="ai-settings-help">{initial.sheet ? 'Shoot details and call times.' : 'No call sheet has been created yet.'}</p></div>
      {canEdit && <button className="button button-primary" type="button" onClick={() => setEditing(true)}>
        {hasDraft ? 'Continue editing' : initial.sheet ? 'Edit call sheet' : 'Create call sheet'}
      </button>}
    </div>
    {hasDraft && <p className="ai-settings-help" role="status">Unsaved call sheet changes</p>}
    {initial.sheet && <CallSheetEditor key={initial.sheet.revision} url={url} queryKey={queryKey} initial={initial} canEdit={false} />}
    {editing && canEdit && <CallSheetEditor url={url} queryKey={queryKey} initial={initial} canEdit onClose={() => setEditing(false)} />}
  </>
}

function CallSheetEditor({ url, queryKey, initial, canEdit, onClose }: { url: string; queryKey: string[]; initial: Response; canEdit: boolean; onClose?: () => void }) {
  const client = useQueryClient()
  const dialog = useRef<HTMLDialogElement>(null)
  const draftKey = [...queryKey, 'draft']
  const [draft, setDraft] = useState<Draft>(() => (canEdit && client.getQueryData<Draft>(draftKey)) || {
    revision: initial.sheet?.revision ?? null, data: initial.sheet?.data ?? emptyCallSheet(),
  })
  const [dirty, setDirty] = useState(() => canEdit && Boolean(client.getQueryData<Draft>(draftKey)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [message, setMessage] = useState('')
  const [filter, setFilter] = useState('')
  const selectedIds = new Set(draft.data.schedule.map((item) => item.sceneId))
  const scenesById = new Map(initial.scenes.map((scene) => [scene.id, scene]))
  const visibleScenes = initial.scenes.filter((scene) =>
    `${scene.title} ${scene.location} ${scene.act} ${scene.episode ?? ''}`.toLowerCase().includes(filter.toLowerCase()))
  const unselectedVisibleScenes = visibleScenes.filter((scene) => !selectedIds.has(scene.id))

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])

  function change(data: CallSheetData) {
    const next = { ...draft, data }
    setDraft(next)
    client.setQueryData(draftKey, next)
    setDirty(true)
    setMessage('')
  }
  function toggleScene(scene: SceneOption, checked: boolean) {
    change({ ...draft.data, schedule: checked
      ? [...draft.data.schedule, { sceneId: scene.id, startTime: '', endTime: '', description: '', location: scene.location }]
      : draft.data.schedule.filter((item) => item.sceneId !== scene.id) })
  }
  function selectVisibleScenes() {
    change({ ...draft.data, schedule: [...draft.data.schedule, ...unselectedVisibleScenes.map((scene) => ({
      sceneId: scene.id, startTime: '', endTime: '', description: '', location: scene.location,
    }))] })
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const validation = callSheetDataSchema.safeParse(draft.data)
    if (!validation.success) {
      setError(`Check the call sheet: ${validation.error.issues[0]?.message ?? 'invalid data'}.`)
      return
    }
    setBusy(true); setError(''); setMessage(''); setConflict(false)
    try {
      const saved = await apiRequest<{ sheet: CallSheetRecord }>(url, { method: 'PUT', body: JSON.stringify(draft) })
      const next = { revision: saved.sheet.revision, data: saved.sheet.data }
      setDraft(next); setDirty(false)
      client.removeQueries({ queryKey: draftKey, exact: true })
      client.setQueryData<Response>(queryKey, (current) => current && { ...current, sheet: saved.sheet })
      setMessage('Call sheet saved.')
    } catch (reason) {
      setConflict(reason instanceof ApiError && reason.status === 409)
      setError(reason instanceof Error ? reason.message : 'Could not save call sheet.')
    } finally { setBusy(false) }
  }
  async function discardAndReload() {
    setBusy(true); setError('')
    try {
      const latest = await apiRequest<Response>(url)
      client.setQueryData(queryKey, latest)
      client.removeQueries({ queryKey: draftKey, exact: true })
      setDraft({ revision: latest.sheet?.revision ?? null, data: latest.sheet?.data ?? emptyCallSheet() })
      setDirty(false); setConflict(false); setMessage('Latest call sheet loaded.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not reload call sheet.') }
    finally { setBusy(false) }
  }

  const form = <form className="call-sheet" onSubmit={(event) => void save(event)}>
    {canEdit && <div className="call-sheet-heading"><div><h2 id="call-sheet-dialog-title">{initial.sheet ? 'Edit call sheet' : 'Create call sheet'}</h2><p className="ai-settings-help">Select the scenes being shot, then enter their schedule and crew calls.</p></div>
      <button type="button" className="project-modal-close" aria-label="Close call sheet" disabled={busy} onClick={() => dialog.current?.close()}>×</button></div>}
    {error && <p className="projects-error" role="alert">{error}</p>}
    {conflict && <button className="button button-outline" type="button" disabled={busy} onClick={() => void discardAndReload()}>Discard draft and load latest</button>}
    {message && <p className="ai-settings-ok" role="status">{message}</p>}
    {dirty && <p className="ai-settings-help" role="status">Unsaved call sheet changes</p>}
    <fieldset className="call-sheet-fields" disabled={!canEdit || busy}>
      <section className="call-sheet-section"><h3>Shoot details</h3><div className="call-sheet-grid">
        <label>Shoot date<input className="form-control" type="date" value={draft.data.shootDate} onChange={(e) => change({ ...draft.data, shootDate: e.target.value })} /></label>
        <label>General call time<input className="form-control" type="time" value={draft.data.generalCallTime} onChange={(e) => change({ ...draft.data, generalCallTime: e.target.value })} /></label>
        <label>Shoot location<input className="form-control" maxLength={300} value={draft.data.location} onChange={(e) => change({ ...draft.data, location: e.target.value })} /></label>
        <label>Parking<input className="form-control" maxLength={300} value={draft.data.parking} onChange={(e) => change({ ...draft.data, parking: e.target.value })} /></label>
        <label>Nearest hospital<input className="form-control" maxLength={300} value={draft.data.hospital} onChange={(e) => change({ ...draft.data, hospital: e.target.value })} /></label>
      </div></section>
      <section className="call-sheet-section"><h3>Scenes and schedule</h3>
        {canEdit && <><label>Find scenes<input className="form-control" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search title, location, act or episode" /></label>
          <div className="call-sheet-entry-heading"><span className="ai-settings-help">{selectedIds.size} scenes selected · maximum 500</span>
            <button type="button" className="button button-outline" disabled={unselectedVisibleScenes.length === 0 || selectedIds.size + unselectedVisibleScenes.length > 500} onClick={selectVisibleScenes}>Select all matching scenes</button></div>
          <div className="call-sheet-scene-picker" role="group" aria-label="Scenes to shoot">
            {visibleScenes.map((scene) => <label key={scene.id}><input type="checkbox" checked={selectedIds.has(scene.id)} disabled={!selectedIds.has(scene.id) && selectedIds.size >= 500} onChange={(e) => toggleScene(scene, e.target.checked)} /> <span>{scene.episode ? `${scene.episode} · ` : ''}{scene.act} · {scene.title}{scene.location ? ` — ${scene.location}` : ''}</span></label>)}
            {visibleScenes.length === 0 && <p>No matching scenes.</p>}
          </div></>}
        {draft.data.schedule.length === 0 && <p className="ai-settings-help">No scenes scheduled.</p>}
        {draft.data.schedule.map((item, index) => {
          const scene = scenesById.get(item.sceneId)
          const update = (patch: Partial<typeof item>) => change({ ...draft.data, schedule: draft.data.schedule.map((row, i) => i === index ? { ...row, ...patch } : row) })
          return <div className="call-sheet-entry" key={item.sceneId}>
            <div className="call-sheet-entry-heading"><strong>{scene ? `${scene.episode ? `${scene.episode} · ` : ''}${scene.act} · ${scene.title}` : 'Unavailable scene'}</strong>
              {canEdit && <button type="button" className="breadcrumb-link" onClick={() => change({ ...draft.data, schedule: draft.data.schedule.filter((_, i) => i !== index) })}>Remove scene</button>}</div>
            {!scene && <p className="projects-error">This scene no longer exists in this project or episode. Remove it before saving.</p>}
            <div className="call-sheet-grid">
              <label>Start time<input className="form-control" type="time" value={item.startTime} onChange={(e) => update({ startTime: e.target.value })} /></label>
              <label>End time<input className="form-control" type="time" value={item.endTime} onChange={(e) => update({ endTime: e.target.value })} /></label>
              <label>Scene location<input className="form-control" maxLength={300} value={item.location} onChange={(e) => update({ location: e.target.value })} /></label>
              <label>Schedule notes<input className="form-control" maxLength={2000} value={item.description} onChange={(e) => update({ description: e.target.value })} /></label>
            </div>
          </div>
        })}
      </section>
      <section className="call-sheet-section"><div className="call-sheet-entry-heading"><h3>Cast and crew</h3>
        {canEdit && <button className="button button-outline" type="button" disabled={draft.data.people.length >= 500} onClick={() => change({ ...draft.data, people: [...draft.data.people, { name: '', department: '', callTime: '' }] })}>Add person</button>}</div>
        {draft.data.people.length === 0 && <p className="ai-settings-help">No cast or crew added.</p>}
        {draft.data.people.map((person, index) => {
          const update = (patch: Partial<typeof person>) => change({ ...draft.data, people: draft.data.people.map((row, i) => i === index ? { ...row, ...patch } : row) })
          return <div className="call-sheet-entry" key={index}><div className="call-sheet-entry-heading"><strong>Person {index + 1}</strong>
            {canEdit && <button type="button" className="breadcrumb-link" onClick={() => change({ ...draft.data, people: draft.data.people.filter((_, i) => i !== index) })}>Remove person</button>}</div>
            <div className="call-sheet-grid">
              <label>Name<input className="form-control" maxLength={200} value={person.name} onChange={(e) => update({ name: e.target.value })} /></label>
              <label>Role or department<input className="form-control" maxLength={200} value={person.department} onChange={(e) => update({ department: e.target.value })} /></label>
              <label>Individual call time<input className="form-control" type="time" value={person.callTime} onChange={(e) => update({ callTime: e.target.value })} /></label>
            </div></div>
        })}
      </section>
      <section className="call-sheet-section"><h3>Production and emergency information</h3>
        <div className="call-sheet-grid">
          <label>Production notes<textarea className="form-control" rows={4} maxLength={10000} value={draft.data.productionNotes} onChange={(e) => change({ ...draft.data, productionNotes: e.target.value })} /></label>
          <label>Emergency information<textarea className="form-control" rows={4} maxLength={10000} value={draft.data.emergencyNotes} onChange={(e) => change({ ...draft.data, emergencyNotes: e.target.value })} /></label>
        </div>
      </section>
    </fieldset>
    {canEdit && <div><button className="button button-primary" type="submit" disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save call sheet'}</button></div>}
  </form>

  if (!onClose) return form
  return <dialog ref={dialog} className="project-modal call-sheet-dialog" aria-labelledby="call-sheet-dialog-title"
    onCancel={(event) => { if (busy) event.preventDefault() }} onClose={onClose}
    onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); if (!busy) dialog.current?.close() } }}>
    {form}
  </dialog>
}
