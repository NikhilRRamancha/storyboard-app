import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createPrevisDocument, loadPrevisDraft, previsColors, previsDocumentSchema, previsMessageSchema,
  previsStorageKey, sampleActor, sampleCamera, savePrevisDraft, upsertFrame,
  type ActorFrame, type CameraFrame, type PrevisActor, type PrevisDocument, type PrevisMessage, type PrevisScene, type SavedPrevisResponse, type Vector3,
} from '../../../shared/previs'
import { World } from './World'
import { requestHost } from './host-request'
import { recordCamera, recordingDimensions } from './record-camera'

const demoScene: PrevisScene = {
  id: 'demo', title: 'A quiet arrival', location: 'INT. STUDIO - DAY',
  action: 'Alex enters the room. Sam turns to greet them.', duration: 240,
  cameraLabel: 'Preview camera', lensLabel: '35mm', focalLength: 35, aspect: 16 / 9,
  cast: [{ id: 'alex', name: 'Alex' }, { id: 'sam', name: 'Sam' }], props: ['Bag'],
  dialogue: [{ id: 'demo-1', speaker: 'Alex', line: 'Is anyone here?', time: 0 }, { id: 'demo-2', speaker: 'Sam', line: 'Come in. We were waiting for you.', time: 5 }],
}

type Source = {
  scene: PrevisScene; scope: string; sessionId?: string; origin?: string; initialDocument?: PrevisDocument;
  notes?: string[]; saved?: SavedPrevisResponse; cloudError?: string
}

function useSceneSource() {
  const embedded = window.parent !== window
  const [source, setSource] = useState<Source | null>(embedded ? null : { scene: demoScene, scope: 'standalone-demo' })
  const [error, setError] = useState('')
  const configuration = useMemo(() => {
    const configuredOrigins = (import.meta.env.VITE_STORYBOARD_ORIGINS as string | undefined)?.split(',').map((origin) => origin.trim()).filter(Boolean) ?? []
    const allowedOrigins = import.meta.env.DEV
      ? [...configuredOrigins, 'http://localhost:3000', 'http://127.0.0.1:3000', `http://${window.location.hostname}:3000`]
      : configuredOrigins
    const hostOrigin = new URLSearchParams(window.location.search).get('hostOrigin')
    return hostOrigin && allowedOrigins.includes(hostOrigin)
      ? { origin: hostOrigin, error: '' }
      : { origin: '', error: 'This host is not allowed. Configure VITE_STORYBOARD_ORIGINS for your Storyboard app.' }
  }, [])
  useEffect(() => {
    if (!embedded || !configuration.origin) return
    const hostOrigin = configuration.origin
    const receive = (event: MessageEvent<unknown>) => {
      if (event.source !== window.parent || event.origin !== hostOrigin) return
      const parsed = previsMessageSchema.safeParse(event.data)
      if (!parsed.success) { setError('The host sent an invalid scene-preview message.'); return }
      if (parsed.data.type !== 'previs:load') return
      window.clearTimeout(timeout)
      setError('')
      setSource({
        scene: parsed.data.scene, scope: parsed.data.storageScope, sessionId: parsed.data.sessionId, origin: hostOrigin,
        initialDocument: parsed.data.initialDocument, notes: parsed.data.notes,
        saved: parsed.data.saved, cloudError: parsed.data.cloudError,
      })
    }
    window.addEventListener('message', receive)
    window.parent.postMessage({ type: 'previs:ready', version: 1 } satisfies PrevisMessage, hostOrigin)
    const timeout = window.setTimeout(() => setError((current) => current || 'Still waiting for a scene. Close and reopen the preview in Storyboard Studio.'), 10000)
    return () => { window.removeEventListener('message', receive); window.clearTimeout(timeout) }
  }, [embedded, configuration.origin])
  return { source, error: embedded ? configuration.error || error : '', embedded }
}

function sendToHost(source: Source, type: 'previs:loaded' | 'previs:close' | 'previs:error', message = '') {
  if (!source.origin || !source.sessionId) return
  const common = { version: 1 as const, sessionId: source.sessionId }
  const event: PrevisMessage = type === 'previs:loaded'
    ? { ...common, type, sceneId: source.scene.id }
    : type === 'previs:error' ? { ...common, type, message } : { ...common, type }
  window.parent.postMessage(event, source.origin)
}

function VectorInputs({ label, value, onChange }: { label: string; value: Vector3; onChange: (value: Vector3) => void }) {
  return <fieldset className="vector-fields"><legend>{label} (meters)</legend>
    {(['X', 'Y', 'Z'] as const).map((axis, index) => <label key={axis}>{axis}<input
      aria-label={`${label} ${axis}`} type="number" step="0.1" min="-100" max="100" value={Number(value[index].toFixed(2))}
      onChange={(event) => {
        if (event.target.value === '' || !event.target.validity.valid) return
        const next: Vector3 = [...value]
        next[index] = Number(event.target.value)
        onChange(next)
      }}
    /></label>)}
  </fieldset>
}

function Editor({ source, embedded }: { source: Source; embedded: boolean }) {
  const [initial] = useState(() => {
    try {
      const saved = loadPrevisDraft(window.localStorage, source.scope)
      return { document: source.initialDocument ?? source.saved?.preview.document ?? saved ?? createPrevisDocument(source.scene), saved: source.saved?.preview.document ?? saved, error: '' }
    } catch (loadError) {
      return {
        document: source.initialDocument ?? source.saved?.preview.document ?? null, saved: source.saved?.preview.document ?? null,
        error: `Could not read the saved preview: ${loadError instanceof Error ? loadError.message : 'Browser storage is unavailable.'}`,
      }
    }
  })
  const [document, setDocument] = useState<PrevisDocument | null>(initial.document)
  const [error, setError] = useState(initial.error)
  const [isAiDraft, setIsAiDraft] = useState(Boolean(source.initialDocument))
  const [cloud, setCloud] = useState(source.saved)
  const [cloudWarning, setCloudWarning] = useState(source.cloudError ?? '')
  const [dirty, setDirty] = useState(Boolean(source.initialDocument) || (embedded && !source.saved))
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportPhase, setExportPhase] = useState('')
  const [cameraView, setCameraView] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  const [recordCanvas, setRecordCanvas] = useState<HTMLCanvasElement | null>(null)
  const pendingRef = useRef<AbortController | null>(null)
  const exportJobRef = useRef<{ controller: AbortController; duration: number; started: boolean; etag: string } | null>(null)
  const [status, setStatus] = useState(source.initialDocument ? 'Unsaved AI draft · Review, then apply and save to R2.' : source.saved ? 'Loaded from Cloudflare R2.' : 'Preview drafts are stored only in this browser.')
  const [selectedId, setSelectedId] = useState('camera')
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [mode, setMode] = useState<'translate' | 'rotate'>('translate')
  const timeRef = useRef(time)
  const duration = document?.duration
  const hasDocument = document !== null

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const observer = new ResizeObserver((entries) => {
      for (const { contentRect: { width, height } } of entries) {
        setStageSize((current) => current.width === width && current.height === height ? current : { width, height })
      }
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [hasDocument])
  useEffect(() => { timeRef.current = time }, [time])
  useEffect(() => () => {
    pendingRef.current?.abort(); pendingRef.current = null
    exportJobRef.current?.controller.abort(); exportJobRef.current = null
  }, [])
  useEffect(() => {
    if (source.origin && source.sessionId) window.parent.postMessage({
      type: 'previs:state', version: 1, sessionId: source.sessionId, dirty: dirty || isAiDraft, busy: busy || exporting,
    } satisfies PrevisMessage, source.origin)
  }, [source.origin, source.sessionId, dirty, isAiDraft, busy, exporting])

  useEffect(() => {
    const job = exportJobRef.current
    if (!exporting || !recordCanvas || !job || job.started) return
    job.started = true
    const run = async () => {
      try {
        const blob = await recordCamera(recordCanvas, {
          signal: job.controller.signal, duration: job.duration, finished: () => timeRef.current >= job.duration,
          onStart: () => { setExportPhase('Recording camera view'); setPlaying(true) },
        })
        setExportPhase('Uploading MP4 to Cloudflare R2')
        const upload = await requestHost(source, { action: 'upload', expectedETag: job.etag, size: blob.size, duration: job.duration }, job.controller.signal)
        if (upload.kind !== 'upload') throw new Error('The host did not provide an MP4 upload URL.')
        const response = await fetch(upload.url, {
          method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'If-None-Match': '*' }, body: blob, signal: job.controller.signal,
        })
        if (!response.ok) throw new Error(`R2 upload failed (${response.status}). Check the bucket CORS policy and retry.`)
        const saved = await requestHost(source, {
          action: 'complete', expectedETag: job.etag, key: upload.key, size: blob.size, duration: job.duration,
        }, job.controller.signal)
        if (saved.kind !== 'saved') throw new Error('The host did not confirm the saved MP4.')
        setCloud(saved); setStatus('MP4 saved to Cloudflare R2 · Download it below.')
        setError(''); setCloudWarning('')
      } catch (exportError) {
        if (exportJobRef.current === job) setError(job.controller.signal.aborted
          ? 'MP4 export cancelled. A completed cloud upload may still finish; reopen the saved preview to check.'
          : exportError instanceof Error ? exportError.message : 'MP4 export failed.')
      } finally {
        if (exportJobRef.current === job) {
          exportJobRef.current = null; setExporting(false); setRecordCanvas(null); setPlaying(false)
        }
      }
    }
    void run()
  }, [exporting, recordCanvas, source])

  useEffect(() => {
    sendToHost(source, hasDocument ? 'previs:loaded' : 'previs:error', initial.error)
  }, [source, initial.error, hasDocument])

  useEffect(() => {
    if (!playing || duration === undefined) return
    const start = performance.now()
    const from = timeRef.current
    let handle = 0
    const tick = (now: number) => {
      const next = Math.min(duration, from + (now - start) / 1000)
      setTime(next)
      if (next >= duration) setPlaying(false)
      else handle = requestAnimationFrame(tick)
    }
    handle = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(handle)
  }, [playing, duration])

  const commit = useCallback((next: PrevisDocument) => {
    const parsed = previsDocumentSchema.safeParse(next)
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Invalid preview change.'); return }
    setPlaying(false)
    setDocument(parsed.data)
    if (embedded) {
      setDirty(true); setError(''); setStatus('Unsaved edits · Save scene to Cloudflare R2.')
      return
    }
    if (isAiDraft) {
      setError('')
      setStatus('Unsaved AI draft · Changes remain in memory until you apply and save.')
      return
    }
    try {
      savePrevisDraft(window.localStorage, source.scope, parsed.data)
      setError('')
      setStatus('Saved in this browser · Not synchronized to the project database.')
    } catch (saveError) {
      setStatus('Unsaved changes')
      setError(`Could not save the preview: ${saveError instanceof Error ? saveError.message : 'Browser storage is unavailable.'} Changes remain in memory; export them before closing.`)
    }
  }, [source.scope, isAiDraft, embedded])

  const applyAiDraft = async () => {
    if (!document || busy || exporting) return
    if (isAiDraft && !window.confirm('Apply this AI draft and save it to Cloudflare R2? It replaces the saved editable preview for this scene.')) return
    if (embedded) {
      const controller = new AbortController()
      pendingRef.current = controller; setBusy(true)
      try {
        const result = await requestHost(source, {
          action: 'save', document, notes: source.notes ?? cloud?.preview.notes ?? [], expectedETag: cloud?.etag ?? null,
        }, controller.signal)
        if (result.kind !== 'saved') throw new Error('The host did not confirm the saved scene.')
        setCloud(result); setDirty(false); setIsAiDraft(false); setCloudWarning('')
        setError(''); setStatus('Saved to Cloudflare R2 · Editable scene JSON is available across devices.')
      } catch (saveError) {
        if (!controller.signal.aborted) setError(saveError instanceof Error ? saveError.message : 'The scene could not be saved to R2.')
      } finally {
        if (pendingRef.current === controller) { pendingRef.current = null; setBusy(false) }
      }
      return
    }
    try {
      savePrevisDraft(window.localStorage, source.scope, document)
      setIsAiDraft(false)
      setError('')
      setStatus('Saved in this browser · Not synchronized to the project database.')
    } catch (saveError) {
      setError(`Could not save the AI draft: ${saveError instanceof Error ? saveError.message : 'Browser storage is unavailable.'} Export it before closing.`)
    }
  }

  const reset = () => {
    const message = isAiDraft
      ? 'Reset this unsaved AI draft to starting positions? Your saved preview will not be changed.'
      : 'Reset this scene preview? Saved object positions and camera keyframes will be removed.'
    if (!window.confirm(message)) return
    if (isAiDraft || embedded) {
      commit(createPrevisDocument(source.scene))
      setTime(0)
      setSelectedId('camera')
      return
    }
    try {
      window.localStorage.removeItem(previsStorageKey(source.scope))
      commit(createPrevisDocument(source.scene))
      setTime(0)
      setSelectedId('camera')
    } catch (resetError) { setError(`Could not reset the preview: ${resetError instanceof Error ? resetError.message : 'Browser storage is unavailable.'}`) }
  }

  if (!document) return <main className="previs-load-error"><h1>Scene preview unavailable</h1><p role="alert">{error}</p><button onClick={reset}>Reset local preview</button></main>

  const frameTime = Math.round(time * 10) / 10
  const actor = document.actors.find((item) => item.id === selectedId)
  const actorFrame = actor ? sampleActor(actor.keyframes, time) : null
  const cameraFrame = sampleCamera(document.camera, time)
  const frames = actor?.keyframes ?? document.camera
  const currentFrame = frames.find((frame) => Math.abs(frame.time - frameTime) < 0.001)
  const activeDialogue = [...source.scene.dialogue].sort((left, right) => left.time - right.time).filter((cue) => cue.time <= time).at(-1)
  const select = (id: string) => { setSelectedId(id); setPlaying(false) }
  const moveActor = (id: string, frame: ActorFrame) => commit({
    ...document, actors: document.actors.map((item) => item.id === id ? { ...item, keyframes: upsertFrame(item.keyframes, { ...frame, time: frameTime }) } : item),
  })
  const moveCamera = (frame: CameraFrame) => commit({ ...document, camera: upsertFrame(document.camera, { ...frame, time: frameTime }) })
  const addObject = (kind: PrevisActor['kind']) => {
    const id = crypto.randomUUID()
    commit({
      ...document, actors: [...document.actors, {
        id, name: kind === 'cast' ? 'New mannequin' : kind[0].toUpperCase() + kind.slice(1), kind,
        color: previsColors[document.actors.length % previsColors.length],
        keyframes: [{ time: 0, position: [0, 0, 0], rotation: 0, pose: 'stand' }],
      }],
    })
    setSelectedId(id)
  }
  const exportDraft = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' }))
    const link = window.document.createElement('a')
    link.href = url; link.download = 'scene-preview.json'; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const startMp4 = () => {
    if (!cloud || dirty || isAiDraft) { setError('Save the current scene to R2 before exporting MP4.'); return }
    if (document === null || exporting || busy) return
    if (window.document.visibilityState !== 'visible') { setError('Keep the preview tab visible while recording an MP4.'); return }
    const job = { controller: new AbortController(), duration: document.duration, started: false, etag: cloud.etag }
    exportJobRef.current = job; setTime(0); timeRef.current = 0; setPlaying(false); setRecordCanvas(null)
    setError(''); setExportPhase('Preparing MP4 camera recording'); setExporting(true)
    window.setTimeout(() => {
      if (exportJobRef.current === job && !job.started) {
        job.controller.abort(); exportJobRef.current = null; setExporting(false)
        setError('The recording viewport could not start. Check WebGL support and keep the preview tab visible.')
      }
    }, 10000)
  }
  const worldProps = { document, time, selectedId, mode, onSelect: select, onMoveActor: moveActor, onMoveCamera: moveCamera }
  const cameraWidth = Math.min(stageSize.width, stageSize.height * document.aspect)

  return <main className="previs-app" onKeyDown={(event) => {
    if (event.key === 'Escape' && embedded) { event.preventDefault(); sendToHost(source, 'previs:close') }
  }}>
    <header className="previs-toolbar">
      <div><span className="eyebrow">STORYBOARD STUDIO · PREVIS</span><h1>{source.scene.title}</h1><p>{source.scene.location || 'Scene blocking workspace'}{!embedded && ' · Standalone demo'}</p></div>
      <div className="toolbar-actions">
        {embedded && <button className="primary" disabled={busy || exporting} onClick={() => void applyAiDraft()}>{busy ? 'Saving...' : 'Save scene to R2'}</button>}
        {embedded && <button disabled={busy || exporting || dirty || isAiDraft || !cloud} onClick={startMp4}>Export MP4</button>}
        <button disabled={exporting} onClick={exportDraft}>Export JSON</button><button disabled={busy || exporting} onClick={reset}>Reset preview</button>
        {embedded && <button onClick={() => sendToHost(source, 'previs:close')}>Close</button>}
      </div>
    </header>
    {error && <p className="previs-error" role="alert">{error}</p>}
    {cloudWarning && <p className="previs-error" role="alert">{cloudWarning} You can still edit and export JSON; cloud saving requires R2 setup.</p>}
    {exporting && <div className="ai-draft-panel"><p role="status">{exportPhase} · {time.toFixed(1)} / {document.duration.toFixed(1)}s · Keep this tab visible.</p><button onClick={() => exportJobRef.current?.controller.abort()}>Cancel MP4 export</button></div>}
    {cloud?.videoUrl && !dirty && !isAiDraft && <div className="ai-draft-panel"><a href={cloud.videoUrl} target="_blank" rel="noreferrer">Download saved camera-view MP4</a><span>Private link expires after one hour; reopen the preview for a fresh link.</span></div>}
    {isAiDraft && <section className="ai-draft-panel" aria-label="Review AI preview draft">
      <div><strong>AI preview draft</strong><p>Your previous saved preview has not been changed. Review before saving; closing discards this draft unless you apply or export it.</p></div>
      <div className="toolbar-actions">
        <button className="primary" disabled={busy || exporting} onClick={() => void applyAiDraft()}>{busy ? 'Saving...' : 'Apply and save AI draft'}</button>
        {initial.saved && <button disabled={busy || exporting} onClick={() => {
          setDocument(initial.saved); setIsAiDraft(false); setPlaying(false); setTime(0); setSelectedId('camera')
          setDirty(!source.saved); setError(''); setStatus(source.saved ? 'Opened the saved R2 preview · AI draft discarded.' : 'Opened the browser-only preview · Save scene to R2 to keep it across devices.')
        }}>Open saved preview instead</button>}
      </div>
      {!!source.notes?.length && <details><summary>AI assumptions & limitations</summary><ul>{source.notes.map((note, index) => <li key={index}>{note}</li>)}</ul></details>}
    </section>}
    <fieldset disabled={busy || exporting} className="previs-workspace">
      <section className="stage-panel" aria-label="3D blocking workspace">
        <div className="panel-heading"><h2>Scene workspace</h2><div>
          <button aria-pressed={mode === 'translate'} onClick={() => setMode('translate')}>Move</button>
          <button aria-pressed={mode === 'rotate'} onClick={() => setMode('rotate')}>Rotate</button>
          <button aria-pressed={cameraView} onClick={() => setCameraView((value) => !value)}>{cameraView ? 'Edit scene' : 'Camera view'}</button>
        </div></div>
        <div ref={stageRef} className={`stage-canvas${cameraView || exporting ? ' camera-stage' : ''}`}>
          {cameraView || exporting ? <div className="camera-stage-frame" style={{ width: cameraWidth, height: cameraWidth / document.aspect }}><World {...worldProps} editing={false} /></div> : <World {...worldProps} editing={!busy} />}
        </div>
        <p className="viewport-hint">Drag colored handles to set a keyframe · Drag empty space to orbit · Scroll/pinch to zoom</p>
      </section>
      <aside className="previs-sidebar">
        <section className="shot-panel">
          <div className="panel-heading"><h2>Camera preview</h2><span>{Math.round(cameraFrame.focalLength)}mm</span></div>
          <div className="shot-canvas" style={{ aspectRatio: document.aspect, width: `min(100%, ${300 * document.aspect}px)` }}><World {...worldProps} editing={false} /></div>
          <p className="shot-description">{source.scene.cameraLabel || 'Preview camera'} · {source.scene.lensLabel || 'Virtual 35mm sensor'}</p>
        </section>
        <section className="object-panel">
          <div className="panel-heading"><h2>Cast & props</h2><span>{document.actors.length}/100</span></div>
          <div className="add-objects">{(['cast', 'box', 'table', 'chair'] as const).map((kind) => <button key={kind} disabled={document.actors.length >= 100} onClick={() => addObject(kind)}>+ {kind === 'cast' ? 'Cast' : kind}</button>)}</div>
          <label className="field-label">Selected object<select aria-label="Selected object" value={selectedId} onChange={(event) => select(event.target.value)}>
            <option value="camera">Camera</option><option value="camera-target">Camera look-at target</option>
            {document.actors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          {actor && actorFrame ? <>
            <label className="field-label">Object name<input maxLength={300} value={actor.name} onChange={(event) => commit({ ...document, actors: document.actors.map((item) => item.id === actor.id ? { ...item, name: event.target.value } : item) })} /></label>
            <VectorInputs label="Position" value={actorFrame.position} onChange={(position) => moveActor(actor.id, { ...actorFrame, position })} />
            <div className="field-row"><label className="field-label">Rotation (degrees)<input type="number" step="5" value={Math.round(actorFrame.rotation * 180 / Math.PI)} onChange={(event) => {
              if (event.target.value !== '' && Number.isFinite(Number(event.target.value))) moveActor(actor.id, { ...actorFrame, rotation: Number(event.target.value) * Math.PI / 180 })
            }} /></label>
              <label className="field-label">Color<input type="color" value={actor.color} onChange={(event) => commit({ ...document, actors: document.actors.map((item) => item.id === actor.id ? { ...item, color: event.target.value } : item) })} /></label></div>
            {actor.kind === 'cast' && <label className="field-label">Pose<select value={actorFrame.pose} onChange={(event) => {
              const pose = event.target.value
              if (pose === 'stand' || pose === 'walk' || pose === 'sit') moveActor(actor.id, { ...actorFrame, pose })
            }}><option value="stand">Stand</option><option value="walk">Walk</option><option value="sit">Sit</option></select></label>}
            <button className="danger" onClick={() => { commit({ ...document, actors: document.actors.filter((item) => item.id !== actor.id) }); setSelectedId('camera') }}>Remove object</button>
          </> : <>
            <VectorInputs label="Camera position" value={cameraFrame.position} onChange={(position) => moveCamera({ ...cameraFrame, position })} />
            <VectorInputs label="Look-at target" value={cameraFrame.target} onChange={(target) => moveCamera({ ...cameraFrame, target })} />
            <label className="field-label">Focal length (mm)<input type="number" min="12" max="200" step="1" value={Number(cameraFrame.focalLength.toFixed(1))} onChange={(event) => {
              if (event.target.value !== '' && event.target.validity.valid) moveCamera({ ...cameraFrame, focalLength: Number(event.target.value) })
            }} /></label>
            <label className="field-label">Frame shape<select aria-label="Frame shape" value={document.aspect} onChange={(event) => commit({ ...document, aspect: Number(event.target.value) })}>
              <option value={16 / 9}>16:9</option><option value={9 / 16}>9:16</option><option value={1}>1:1</option>
              {![16 / 9, 9 / 16, 1].includes(document.aspect) && <option value={document.aspect}>Project aspect ratio</option>}
            </select></label>
          </>}
        </section>
      </aside>
    </fieldset>
    <fieldset disabled={busy || exporting} className="previs-timeline" aria-label="Scene playback timeline">
      <div className="playback-controls">
        <button className="primary" onClick={() => { if (time >= document.duration) setTime(0); setPlaying((value) => !value) }}>{playing ? 'Pause' : 'Play'}</button>
        <button onClick={() => { setPlaying(false); setTime(0) }}>Start</button>
        <span className="time-readout">{time.toFixed(1)} / {document.duration.toFixed(1)}s</span>
        <label>Target duration (seconds)<input aria-label="Target duration (seconds)" type="number" min="1" max="7200" value={document.duration} onChange={(event) => {
          if (!event.target.validity.valid || event.target.value === '') return
          const duration = Number(event.target.value)
          const maxFrame = Math.max(...document.camera.map((frame) => frame.time), ...document.actors.flatMap((item) => item.keyframes.map((frame) => frame.time)))
          if (duration < maxFrame) { setError('Remove later keyframes before shortening the scene.'); return }
          commit({ ...document, duration }); setTime(Math.min(time, duration))
        }} /></label>
      </div>
      <input className="timeline-scrubber" aria-label="Scene playhead" type="range" min="0" max={document.duration} step="0.1" value={time} onChange={(event) => { setPlaying(false); setTime(Number(event.target.value)) }} />
      <div className="keyframe-toolbar">
        <strong>{actor?.name ?? 'Camera'} keyframes</strong>
        <button onClick={() => actor && actorFrame ? moveActor(actor.id, actorFrame) : moveCamera(cameraFrame)}>Set keyframe at {frameTime.toFixed(1)}s</button>
        <button disabled={!currentFrame || frames.length < 2} onClick={() => {
          if (actor) commit({ ...document, actors: document.actors.map((item) => item.id === actor.id ? { ...item, keyframes: item.keyframes.filter((frame) => frame !== currentFrame) } : item) })
          else commit({ ...document, camera: document.camera.filter((frame) => frame !== currentFrame) })
        }}>Remove keyframe</button>
        <div className="keyframe-list">{frames.map((frame) => <button key={frame.time} aria-pressed={Math.abs(frame.time - frameTime) < 0.001} onClick={() => { setPlaying(false); setTime(frame.time) }}>{frame.time.toFixed(1)}s</button>)}</div>
      </div>
      <div className="dialogue-preview" aria-live={playing ? 'off' : 'polite'}>
        <span>DIALOGUE REFERENCE · Timing is approximate when script cues have no offsets</span>
        {activeDialogue ? <p><strong>{activeDialogue.speaker}</strong> {activeDialogue.line}</p> : <p>{source.scene.action || 'No dialogue at this point in the scene.'}</p>}
      </div>
      <p className="save-status" role="status">{status}</p>
      {embedded && (dirty || isAiDraft) && <p className="save-status">Save the editable scene to R2 to enable MP4 export. MP4 contains camera video only, not dialogue audio.</p>}
    </fieldset>
    {exporting && <div className="recording-canvas" aria-hidden="true" style={recordingDimensions(document.aspect)}><World {...worldProps} editing={false} onCanvasReady={setRecordCanvas} /></div>}
  </main>
}

export function App() {
  const { source, error, embedded } = useSceneSource()
  if (!source) return <main className="previs-load-error"><h1>3D scene preview</h1><p role={error ? 'alert' : 'status'}>{error || 'Waiting for Storyboard Studio to send a scene...'}</p></main>
  return <>{error && <p className="previs-error" role="alert">{error}</p>}<Editor key={`${source.scope}:${source.sessionId ?? 'standalone'}`} source={source} embedded={embedded} /></>
}
