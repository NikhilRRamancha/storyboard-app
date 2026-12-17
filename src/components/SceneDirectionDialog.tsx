import { useCallback, useEffect, useRef, useState } from 'react'
import type { PrevisGeneration } from '../../shared/previs'
import { sameCrewRole } from '../../shared/ai-agents'
import { directingRoles, directionPlanSchema, validateDirectionPlan, type DirectionPlan, type DirectionRole } from '../../shared/scene-direction'
import { directionAction, directionEndpoint, loadDirection, type DirectionJob, type DirectionState } from '../lib/scene-direction-api'
import { projectSettingsPath } from '../lib/routes'

type Props = {
  scriptId: string
  sceneId: string
  episodeId?: string
  onClose: () => void
  onPreview: (generation: PrevisGeneration) => void
}

export function SceneDirectionDialog({ scriptId, sceneId, episodeId, onClose, onPreview }: Props) {
  const url = directionEndpoint(scriptId, sceneId, episodeId)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const requestRef = useRef<AbortController | null>(null)
  const operationRef = useRef<Promise<void> | null>(null)
  const activeStepRef = useRef<{ jobId: string; signal: AbortSignal } | null>(null)
  const [data, setData] = useState<DirectionState | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [plan, setPlan] = useState<DirectionPlan | null>(null)
  const [profiles, setProfiles] = useState<Partial<Record<DirectionRole, string>>>({})
  const [prompt, setPrompt] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState('Loading scene direction…')
  const [stepInFlight, setStepInFlight] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const job = data?.jobs.find((item) => item.id === selectedId)
  const dirty = Boolean(plan && job?.plan && JSON.stringify(plan) !== JSON.stringify(job.plan))
  const stale = Boolean(job && data && job.sourceFingerprint !== data.fingerprint)
  const close = useCallback(() => {
    const warnings = [
      ...(requestRef.current ? ['A request is in progress. Closing stops waiting, but the server or AI provider may still finish or charge for work already started.'] : []),
      ...(dirty ? ['Your unapproved review edits will be discarded.'] : []),
    ]
    if (warnings.length && !window.confirm(warnings.join('\n\n'))) return
    requestRef.current?.abort()
    onClose()
  }, [dirty, onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    const previous = document.activeElement
    dialog?.showModal()
    return () => {
      requestRef.current?.abort()
      dialog?.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    requestRef.current = controller
    loadDirection(url, controller.signal).then((result) => {
      setData(result)
      const initial = result.jobs.find((item) => item.id === result.approvedId) ?? result.jobs[0]
      setSelectedId(initial?.id ?? '')
      setPlan(initial?.plan ?? null)
      setProfiles(Object.fromEntries(directingRoles.map((role) => [role, result.profiles.find((item) => sameCrewRole(item.role, role) && item.skillCount > 0)?.id ?? ''])))
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load scene direction.')
    }).finally(() => {
      if (requestRef.current === controller) { requestRef.current = null; setBusy('') }
    })
    return () => controller.abort()
  }, [url])
  useEffect(() => {
    if (!dirty && !busy) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, busy])

  const updateJob = (next: DirectionJob, approval?: { approvedId: string | null; revision: number }) => {
    setData((current) => current && ({
      ...current, ...approval,
      jobs: [next, ...current.jobs.filter((item) => item.id !== next.id)],
    }))
    setSelectedId(next.id)
    setPlan(next.plan)
  }
  const run = async (label: string, operation: (signal: AbortSignal) => Promise<void>) => {
    if (requestRef.current) return
    const controller = new AbortController()
    requestRef.current = controller
    setBusy(label)
    setError('')
    setNotice('')
    const operationPromise = operation(controller.signal)
    operationRef.current = operationPromise
    try { await operationPromise } catch (cause) {
      if (!controller.signal.aborted) setError(`${cause instanceof Error ? cause.message : 'Request failed.'} Reload the scene direction to reconcile the latest server state before retrying.`)
    } finally {
      if (requestRef.current === controller) { requestRef.current = null; setBusy('') }
      if (operationRef.current === operationPromise) operationRef.current = null
    }
  }
  const reload = () => {
    if (dirty && !window.confirm('Discard unapproved review edits and reload?')) return
    void run('Reloading…', async (signal) => {
      const result = await loadDirection(url, signal)
      const current = result.jobs.find((item) => item.id === selectedId) ?? result.jobs.find((item) => item.id === result.approvedId) ?? result.jobs[0]
      setData(result)
      setSelectedId(current?.id ?? '')
      setPlan(current?.plan ?? null)
    })
  }
  const performStep = async (current: DirectionJob, signal: AbortSignal) => {
    signal.throwIfAborted()
    const activeStep = { jobId: current.id, signal }
    activeStepRef.current = activeStep
    setStepInFlight(true)
    setBusy(`Running ${directingRoles[current.stage]} (${current.stage + 1} of 4)…`)
    try {
      const result = await directionAction(url, { action: 'step', jobId: current.id, version: current.version }, signal)
      signal.throwIfAborted()
      if (result.kind !== 'job') throw new Error('Unexpected step response.')
      return result.job
    } finally {
      if (activeStepRef.current === activeStep) {
        activeStepRef.current = null
        setStepInFlight(false)
      }
    }
  }
  const stepThrough = async (initial: DirectionJob, signal: AbortSignal) => {
    let current = initial
    while (current.stage < 4 && ['pending', 'running'].includes(current.status)) {
      signal.throwIfAborted()
      const previousStage = current.stage
      current = await performStep(current, signal)
      signal.throwIfAborted()
      updateJob(current)
      if (current.stage <= previousStage && ['pending', 'running'].includes(current.status)) {
        throw new Error('The directing step did not advance. Reload before resuming.')
      }
    }
  }
  const start = () => {
    if (!data || directingRoles.some((role) => !data.profiles.some((profile) => profile.id === profiles[role] && sameCrewRole(profile.role, role) && profile.skillCount > 0))) return
    if (dirty && !window.confirm('Discard your unapproved review edits and start a new direction?')) return
    if (!window.confirm('Start directing? Four sequential crew stages will run, with up to two AI calls per stage if correction is needed. Provider charges may apply, even if cancelled.')) return
    void run('Starting…', async (signal) => {
      const result = await directionAction(url, { action: 'start', profileIds: directingRoles.map((role) => profiles[role]!), fingerprint: data.fingerprint, expectedRevision: data.revision }, signal)
      signal.throwIfAborted()
      if (result.kind !== 'job') throw new Error('Unexpected start response.')
      updateJob(result.job)
      await stepThrough(result.job, signal)
    })
  }
  const resume = () => {
    if (!job || stale) return
    if (!window.confirm('Resume sequential AI directing calls? Provider charges may apply.')) return
    void run('Resuming…', async (signal) => {
      // The server accepts a step on resumable failed/cancelled jobs.
      const next = await performStep(job, signal)
      signal.throwIfAborted()
      updateJob(next)
      await stepThrough(next, signal)
    })
  }
  const cancel = () => {
    const oldController = requestRef.current
    const activeStep = activeStepRef.current
    if (oldController && (!activeStep || activeStep.signal !== oldController.signal)) return
    const jobId = activeStep?.jobId ?? job?.id
    if (!jobId) return
    const previousOperation = operationRef.current
    const controller = new AbortController()
    requestRef.current = controller
    oldController?.abort()
    setStepInFlight(false)
    setBusy('Cancelling…')
    setError('')
    setNotice('Cancellation requested. The provider may still charge for work already started.')
    void (async () => {
      try {
        // Wait only for the aborted client request to settle, never for the provider.
        if (previousOperation) await previousOperation.catch(() => {})
        controller.signal.throwIfAborted()
        const latest = await loadDirection(url, controller.signal)
        controller.signal.throwIfAborted()
        const current = latest.jobs.find((item) => item.id === jobId)
        if (!current) throw new Error('The directing job was not found in the latest history.')
        setData(latest)
        setSelectedId(current.id)
        setPlan(current.plan)
        if (['pending', 'running', 'failed'].includes(current.status)) {
          const result = await directionAction(url, { action: 'cancel', jobId: current.id, version: current.version }, controller.signal)
          controller.signal.throwIfAborted()
          if (result.kind !== 'job') throw new Error('Unexpected cancellation response.')
          updateJob(result.job)
          setNotice('Direction cancelled. Completed checkpoints were retained.')
        } else {
          setNotice(current.status === 'cancelled' ? 'Direction cancelled. Completed checkpoints were retained.' : `The job is already ${current.status}; no cancellation was sent.`)
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(`${cause instanceof Error ? cause.message : 'Cancellation failed.'} Reload to check the latest job status.`)
      } finally {
        if (requestRef.current === controller) { requestRef.current = null; setBusy('') }
      }
    })()
  }
  const fork = () => {
    if (!job || job.status !== 'approved' || stale) return
    if (!window.confirm('Create an editable draft from this approved direction? The approved version will remain unchanged.')) return
    void run('Creating editable draft…', async (signal) => {
      const result = await directionAction(url, { action: 'fork', jobId: job.id, version: job.version }, signal)
      signal.throwIfAborted()
      if (result.kind !== 'job') throw new Error('Unexpected edit response.')
      updateJob(result.job)
    })
  }
  const approve = () => {
    if (!data || !job || !plan || stale) return
    try {
      directionPlanSchema.parse(plan)
      validateDirectionPlan(plan, data.source, data.sourceIds.map((entry) => entry.id))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The plan is invalid.')
      return
    }
    if (!window.confirm('Approve this direction? This does not change the script or open preview.')) return
    void run('Approving…', async (signal) => {
      const result = await directionAction(url, { action: 'approve', jobId: job.id, version: job.version, plan, expectedRevision: data.revision }, signal)
      if (result.kind === 'approval') updateJob(result.job, { approvedId: result.approvedId, revision: result.revision })
    })
  }
  const restore = (item: DirectionJob) => {
    if (!data) return
    if (dirty && !window.confirm('Discard unapproved review edits?')) return
    if (!window.confirm('Restore this history version as the approved direction?')) return
    void run('Restoring…', async (signal) => {
      const result = await directionAction(url, { action: 'restore', jobId: item.id, expectedRevision: data.revision, fingerprint: data.fingerprint }, signal)
      if (result.kind === 'approval') updateJob(result.job, { approvedId: result.approvedId, revision: result.revision })
    })
  }
  const revise = (beatId: string) => {
    if (!job || !prompt[beatId]?.trim() || stale) return
    if (dirty && !window.confirm('Revision uses the saved draft and discards your unapproved review edits. Continue?')) return
    if (!window.confirm('Revise this beat and its unlocked shots using AI? Provider charges may apply.')) return
    void run('Revising beat…', async (signal) => {
      const result = await directionAction(url, { action: 'revise', jobId: job.id, version: job.version, beatId, prompt: prompt[beatId].trim() }, signal)
      if (result.kind === 'job') { updateJob(result.job); setPrompt((current) => ({ ...current, [beatId]: '' })) }
    })
  }
  const compile = () => {
    if (!data?.approvedId) return
    if (dirty && !window.confirm('Open the approved version instead of your unapproved review edits?')) return
    if (!window.confirm('Open a 3D preview from the approved direction? An already open preview must be closed first; this does not change the script.')) return
    void run('Preparing approved preview…', async (signal) => {
      const result = await directionAction(url, { action: 'compile', jobId: data.approvedId! }, signal)
      if (result.kind === 'compiled') onPreview(result.generation)
    })
  }
  const selectJob = (item: DirectionJob) => {
    if (item.id === selectedId) return
    if (dirty && !window.confirm('Discard unapproved review edits?')) return
    setSelectedId(item.id); setPlan(item.plan); setError('')
  }
  const updateBeat = (id: string, changes: Partial<DirectionPlan['beats'][number]>) => setPlan((current) => current && ({ ...current, beats: current.beats.map((beat) => beat.id === id ? { ...beat, ...changes } : beat) }))
  const updateShot = (id: string, changes: Partial<DirectionPlan['shots'][number]>) => setPlan((current) => current && ({ ...current, shots: current.shots.map((shot) => shot.id === id ? { ...shot, ...changes } : shot) }))
  const editable = job?.status === 'draft' && !busy
  const renderBeat = (beat: DirectionPlan['beats'][number]) => <article className="direction-beat" key={beat.id}>
    <p className="direction-meta">Beat {beat.id} · Source: {beat.sourceIds.join(', ') || 'unanchored'}</p>
    <label>Beat description<textarea value={beat.description} disabled={!editable} onChange={(event) => updateBeat(beat.id, { description: event.target.value })} /></label>
    <div className="direction-checks">
      <label><input type="checkbox" checked={beat.essential} disabled={!editable} onChange={(event) => updateBeat(beat.id, { essential: event.target.checked })} /> Essential</label>
      <label><input type="checkbox" checked={beat.locked} disabled={!editable} onChange={(event) => updateBeat(beat.id, { locked: event.target.checked })} /> Lock for AI revision</label>
    </div>
    {plan?.shots.filter((shot) => shot.beatIds.includes(beat.id)).map((shot) => <fieldset className="direction-shot" key={shot.id} disabled={!editable}>
      <legend>Shot {shot.id} · {shot.purpose}</legend>
      <label>Description<textarea value={shot.description} onChange={(event) => updateShot(shot.id, { description: event.target.value })} /></label>
      <div className="direction-fields">
        <label>Framing<select value={shot.framing} onChange={(event) => updateShot(shot.id, { framing: event.target.value as typeof shot.framing })}>{['wide', 'medium', 'close-up', 'insert'].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Movement<select value={shot.movement} onChange={(event) => updateShot(shot.id, { movement: event.target.value as typeof shot.movement })}>{['static', 'track', 'push-in', 'pull-out', 'pan', 'orbit-right', 'orbit-left'].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Angle<select value={shot.angle} onChange={(event) => updateShot(shot.id, { angle: event.target.value as typeof shot.angle })}>{['eye', 'low', 'high'].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>View<select value={shot.view ?? 'front'} onChange={(event) => updateShot(shot.id, { view: event.target.value as typeof shot.view })}>{['front', 'rear', 'left', 'right'].map((value) => <option key={value}>{value}</option>)}</select></label>
        {(shot.movement === 'orbit-left' || shot.movement === 'orbit-right') && <label>Orbit (degrees)<input type="number" min="1" max="360" value={shot.orbitDegrees ?? 60} onChange={(event) => updateShot(shot.id, { orbitDegrees: event.target.valueAsNumber })} /></label>}
        <label>Starting focus<select value={shot.focus ?? 'whole'} onChange={(event) => updateShot(shot.id, { focus: event.target.value as typeof shot.focus })}>{['whole', 'feet', 'waist', 'head', 'hand'].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Ending focus<select value={shot.endFocus ?? shot.focus ?? 'whole'} onChange={(event) => updateShot(shot.id, { endFocus: event.target.value as typeof shot.endFocus })}>{['whole', 'feet', 'waist', 'head', 'hand'].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Lens (mm)<input type="number" min="12" max="200" value={shot.lens} onChange={(event) => updateShot(shot.id, { lens: event.target.valueAsNumber })} /></label>
        <label>Duration (seconds)<input type="number" min="1" max="120" value={shot.duration} onChange={(event) => updateShot(shot.id, { duration: event.target.valueAsNumber })} /></label>
      </div>
      <label><input type="checkbox" checked={shot.locked} onChange={(event) => updateShot(shot.id, { locked: event.target.checked })} /> Lock shot for AI revision</label>
    </fieldset>)}
    {editable && <div className="direction-revise">
      <label>Revise this beat<textarea value={prompt[beat.id] ?? ''} disabled={beat.locked} onChange={(event) => setPrompt((current) => ({ ...current, [beat.id]: event.target.value }))} placeholder="Describe the requested change" /></label>
      <button type="button" className="button button-outline" disabled={beat.locked || stale || !prompt[beat.id]?.trim()} onClick={() => revise(beat.id)}>Revise beat with AI</button>
    </div>}
  </article>
  const approved = data?.jobs.find((item) => item.id === data.approvedId)

  return <dialog ref={dialogRef} className="project-modal scene-direction-dialog" aria-labelledby="direction-title" onCancel={(event) => { event.preventDefault(); close() }}>
    <header className="project-modal-heading">
      <div><span className="project-modal-kicker">SCENE DIRECTION · REVIEW</span><h2 id="direction-title">{data?.source.title ?? 'Direct scene'}</h2></div>
      <button type="button" className="project-modal-close" aria-label="Close scene direction" onClick={close}>×</button>
    </header>
    {busy && <p role="status">{busy}</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p className="project-modal-error" role="alert">{error}</p>}
    <button type="button" className="button button-outline" disabled={Boolean(busy)} onClick={reload}>Reload direction</button>
    {data && <>
      <section className="direction-section" aria-labelledby="direction-crew">
        <h3 id="direction-crew">Directing crew</h3>
        <p>Uses the saved screenplay only. Finish saving your scene edits before starting.</p>
        <p>Choose an assigned profile with at least one skill for each role. <a href="/settings/agents">Manage agents and skills</a> · <a href={projectSettingsPath(scriptId)}>Project assignments</a></p>
        <div className="direction-fields">{directingRoles.map((role) => <label key={role}>{role}
          <select value={profiles[role] ?? ''} disabled={Boolean(busy)} onChange={(event) => setProfiles((current) => ({ ...current, [role]: event.target.value }))}>
            <option value="">Select a profile</option>
            {data.profiles.filter((profile) => sameCrewRole(profile.role, role)).map((profile) => <option key={profile.id} value={profile.id} disabled={profile.skillCount < 1}>{profile.name} ({profile.skillCount} skills)</option>)}
          </select>
          {!data.profiles.some((profile) => sameCrewRole(profile.role, role) && profile.skillCount > 0) && <span>No assigned profile with skills.</span>}
        </label>)}</div>
        <button type="button" className="button button-primary" disabled={Boolean(busy) || directingRoles.some((role) => !data.profiles.some((item) => item.id === profiles[role] && sameCrewRole(item.role, role) && item.skillCount > 0))} onClick={start}>Start directing</button>
      </section>
      <section className="direction-section" aria-labelledby="direction-history">
        <h3 id="direction-history">Direction history</h3>
        {data.jobs.length === 0 && <p>No directing jobs yet.</p>}
        <ul className="direction-history">{data.jobs.map((item) => <li key={item.id}>
          <button type="button" className="button button-outline" disabled={Boolean(busy)} aria-pressed={item.id === selectedId} onClick={() => selectJob(item)}>
            {item.status} · v{item.version} · {item.updatedAt}{item.id === data.approvedId ? ' · approved' : ''}
          </button>
          {item.plan && item.status === 'approved' && item.id !== data.approvedId && <button type="button" className="button button-outline" disabled={Boolean(busy) || item.sourceFingerprint !== data.fingerprint} onClick={() => restore(item)}>Restore</button>}
          {item.sourceFingerprint !== data.fingerprint && <span>Source changed</span>}
        </li>)}</ul>
        {job && <>
          <p>Stage {job.stage} of 4 · {job.status}</p>
          <details><summary>Crew and skills used for this run</summary>
            <ul>{job.crew.map((member) => <li key={member.id}>
              <strong>{member.role}: {member.name}</strong> — {member.skills.map((skill) => skill.name).join(', ')}
            </li>)}</ul>
            <p>These are the saved run snapshots; changing your profiles or skills does not reinterpret this draft.</p>
          </details>
          <ol className="direction-progress">{directingRoles.map((role, index) => <li key={role}>{role}: {index < job.stage ? 'Complete' : index === job.stage && job.status === 'running' ? 'In progress' : 'Not complete'}</li>)}</ol>
          {job.error && <p role="alert">{job.error}</p>}
          {stale && <p role="alert">The source has changed since this direction was created. Start a new direction before approving or resuming.</p>}
          {['failed', 'cancelled', 'pending', 'running'].includes(job.status) && job.stage < 4 && <button type="button" className="button button-outline" disabled={Boolean(busy) || stale} onClick={resume}>Resume directing</button>}
          {['pending', 'running', 'failed'].includes(job.status) && <button type="button" className="button button-outline"
            disabled={Boolean(busy) && !stepInFlight}
            onClick={cancel}>Cancel directing</button>}
          {job.status === 'approved' && <button type="button" className="button button-outline" disabled={Boolean(busy) || stale} onClick={fork}>Edit approved direction</button>}
        </>}
      </section>
      {plan && <section className="direction-section" aria-labelledby="direction-review">
        <h3 id="direction-review">Original vs directed</h3>
        <p>Source runtime: {data.source.duration} seconds (unchanged). Proposed preview: {plan.shots.reduce((sum, shot) => sum + shot.duration, 0)} seconds. Locks protect against AI revision, not manual edits.</p>
        {plan.shots.reduce((sum, shot) => sum + shot.duration, 0) > data.source.duration && <p role="status">The proposed preview exceeds the screenplay target runtime. Adjust shot durations before approval if this is not intended.</p>}
        <p><strong>Tone:</strong> {plan.tone} · <strong>Objective:</strong> {plan.objective} · <strong>Viewpoint:</strong> {plan.viewpoint}</p>
        <p><strong>Rationale:</strong> {plan.rationale}</p>
        <h4>Assumptions and notes</h4>
        {plan.notes.length ? <ul>{plan.notes.map((note, index) => <li key={index}>{note}</li>)}</ul> : <p>No notes supplied.</p>}
        {plan.locations.filter((location) => location.inferred).map((location) => <p key={location.id}>Inferred location: {location.name}</p>)}
        <div className="direction-comparison">{data.sourceIds.map((entry) => <div className="direction-source-row" key={entry.id}>
          <div><strong>Original · {entry.type}</strong><p>{entry.text}</p></div>
          <div><strong>Directed</strong>{plan.beats.filter((beat) => beat.sourceIds.includes(entry.id)).map(renderBeat)}
            {!plan.beats.some((beat) => beat.sourceIds.includes(entry.id)) && <p>No directed beat linked.</p>}
          </div>
        </div>)}</div>
        {plan.beats.some((beat) => !beat.sourceIds.some((id) => data.sourceIds.some((entry) => entry.id === id))) && <div><h4>Unanchored direction</h4><p>These beats are not linked to any available source passage.</p>{plan.beats.filter((beat) => !beat.sourceIds.some((id) => data.sourceIds.some((entry) => entry.id === id))).map(renderBeat)}</div>}
        {dirty && <p role="status">Review edits are not saved until approved.</p>}
        {job?.status === 'draft' && <button type="button" className="button button-primary" disabled={Boolean(busy) || stale} onClick={approve}>Approve direction</button>}
      </section>}
      <section className="direction-section">
        <h3>Approved 3D preview</h3>
        {approved?.sourceFingerprint !== data.fingerprint && data.approvedId && <p role="alert">The approved direction is based on an older source. Generate a fresh direction before opening its preview.</p>}
        <button type="button" className="button button-primary" disabled={Boolean(busy) || !approved || approved.sourceFingerprint !== data.fingerprint} onClick={compile}>Generate and open approved preview</button>
      </section>
    </>}
  </dialog>
}
