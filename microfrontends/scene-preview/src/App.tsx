import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { markDirectionDivergence } from '../../../shared/previs-edit-scope'
import {
  cameraMovementInterval, cameraOptics, cameraRotation, createPrevisDocument, loadPrevisDraft, orientActorFrameAlongPath, previsCameraMovements, previsColors,
  previsDocumentSchema, previsMessageSchema, previsStorageKey, previewDepthOfField, programCameraAtTime, rotatePrevisCamera, sampleActor, sampleCamera, savePrevisDraft, shotAtTime, translatePrevisCamera, upsertFrame,
  type ActorFrame, type CameraFrame, type CameraTrack, type PrevisActor, type PrevisCameraMovement, type PrevisDocument, type PrevisMessage, type PrevisScene, type SavedPrevisResponse, type Vector3,
} from '../../../shared/previs'
import {
  builtInPrevisShapes, type PrevisShapeDefinition, type PrevisShapeKind, type PrevisShapeWrite,
} from '../../../shared/previs-shapes'
import { World, lockedViewAxis, type PrevisLockedView, type PrevisTool } from './World'
import { requestHost } from './host-request'
import { recordCamera, recordingDimensions } from './record-camera'
import { ShapeBuilder } from './ShapeBuilder'
import { keyboardTransform } from './keyboard-transform'
import { ShotTimeline } from './ShotTimeline'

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

type PrevisChatMessage = { id: string; role: 'user' | 'assistant'; content: string; image?: string }
type PendingReference = { name: string; dataUrl: string }

const shapeOptions = [
  { kind: 'box', label: 'Box' },
  { kind: 'sphere', label: 'Sphere' },
  { kind: 'cylinder', label: 'Cylinder' },
  { kind: 'cone', label: 'Cone' },
  { kind: 'table', label: 'Table' },
  { kind: 'chair', label: 'Chair' },
] as const
const shapeCategories: { id: 'tools' | 'shapes' | 'predefined'; label: string }[] = [
  { id: 'tools', label: 'Tools' }, { id: 'shapes', label: 'Shapes' }, { id: 'predefined', label: 'Predefined' },
]

async function encodeEnvironmentReference(file: File): Promise<PendingReference> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPG, PNG, or WebP reference image.')
  }
  if (file.size > 12 * 1024 * 1024) throw new Error('Reference images must be smaller than 12 MB.')
  const bitmap = await createImageBitmap(file)
  try {
    const ratio = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height))
    const canvas = window.document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image processing is unavailable in this browser.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72)
    if (dataUrl.length > 800_000) throw new Error('This image is still too large after compression. Choose a smaller image.')
    return { name: file.name, dataUrl }
  } finally {
    bitmap.close()
  }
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
      if (!event.data || typeof event.data !== 'object' || !('type' in event.data) || event.data.type !== 'previs:load') return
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

function VectorInputs({
  label, value, onChange, min = -100, max = 100, unit = 'meters', axes = ['X', 'Y', 'Z'],
}: {
  label: string; value: Vector3; onChange: (value: Vector3) => void; min?: number | Vector3; max?: number | Vector3; unit?: string
  axes?: readonly [string, string, string]
}) {
  return <fieldset className="vector-fields"><legend>{label}{unit ? ` (${unit})` : ''}</legend>
    {axes.map((axis, index) => <label key={axis}>{axis}<input
      aria-label={`${label} ${axis}`} type="number" step="0.1" min={typeof min === 'number' ? min : min[index]} max={typeof max === 'number' ? max : max[index]} value={Number(value[index].toFixed(2))}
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
  const [chatMessages, setChatMessages] = useState<PrevisChatMessage[]>([])
  const [chatInput, setChatInput] = useState('')
  const [chatInterval, setChatInterval] = useState(false)
  const [editStart, setEditStart] = useState(0)
  const [editEnd, setEditEnd] = useState(1)
  const [pendingReference, setPendingReference] = useState<PendingReference | null>(null)
  const [imageProcessing, setImageProcessing] = useState(false)
  const [userShapes, setUserShapes] = useState<PrevisShapeDefinition[]>([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [libraryLoaded, setLibraryLoaded] = useState(false)
  const [libraryError, setLibraryError] = useState('')
  const [shapeBuilderShape, setShapeBuilderShape] = useState<PrevisShapeDefinition | null | undefined>(undefined)
  const [toolCategory, setToolCategory] = useState<'tools' | 'shapes' | 'predefined'>('tools')
  const [tool, setTool] = useState<PrevisTool>('select')
  const chatFileInputRef = useRef<HTMLInputElement>(null)
  const [dirty, setDirty] = useState(Boolean(source.initialDocument) || (embedded && !source.saved))
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportPhase, setExportPhase] = useState('')
  const [cameraView, setCameraView] = useState(false)
  const [lockedView, setLockedView] = useState<PrevisLockedView | null>(null)
  const [previewTab, setPreviewTab] = useState<'camera' | 'shots'>('camera')
  const stageRef = useRef<HTMLDivElement>(null)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  const [recordCanvas, setRecordCanvas] = useState<HTMLCanvasElement | null>(null)
  const pendingRef = useRef<AbortController | null>(null)
  const exportJobRef = useRef<{ controller: AbortController; duration: number; started: boolean; etag: string } | null>(null)
  const libraryRequestRef = useRef<AbortController | null>(null)
  const [status, setStatus] = useState(source.initialDocument ? 'Unsaved AI draft · Review, then apply and save to R2.' : source.saved ? 'Loaded from Cloudflare R2.' : 'Preview drafts are stored only in this browser.')
  const [selectedId, setSelectedId] = useState(() => `camera:${initial.document?.activeCameraId ?? 'camera-1'}`)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [followShots, setFollowShots] = useState(true)
  const [movementEnd, setMovementEnd] = useState<number | null>(null)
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
    libraryRequestRef.current?.abort(); libraryRequestRef.current = null
  }, [])
  useEffect(() => {
    if (source.origin && source.sessionId) window.parent.postMessage({
      type: 'previs:state', version: 1, sessionId: source.sessionId, dirty: dirty || isAiDraft || shapeBuilderShape !== undefined, busy: busy || exporting,
    } satisfies PrevisMessage, source.origin)
  }, [source.origin, source.sessionId, dirty, isAiDraft, busy, exporting, shapeBuilderShape])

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
    const parsed = previsDocumentSchema.safeParse(markDirectionDivergence(document, next))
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
  }, [source.scope, isAiDraft, embedded, document])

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
    const resetDocument = createPrevisDocument(source.scene)
    if (isAiDraft || embedded) {
      commit(resetDocument)
      setTime(0)
      setSelectedId(`camera:${resetDocument.activeCameraId}`)
      return
    }
    try {
      window.localStorage.removeItem(previsStorageKey(source.scope))
      commit(resetDocument)
      setTime(0)
      setSelectedId(`camera:${resetDocument.activeCameraId}`)
    } catch (resetError) { setError(`Could not reset the preview: ${resetError instanceof Error ? resetError.message : 'Browser storage is unavailable.'}`) }
  }

  if (!document) return <main className="previs-load-error"><h1>Scene preview unavailable</h1><p role="alert">{error}</p><button onClick={reset}>Reset local preview</button></main>

  const frameTime = Math.round(time * 10) / 10
  const actor = document.actors.find((item) => item.id === selectedId)
  const actorFrame = actor ? sampleActor(actor.keyframes, time) : null
  const activeCamera = document.cameras.find((item) => item.id === document.activeCameraId) ?? document.cameras[0]
  const cameraFrame = sampleCamera(activeCamera.keyframes, time)
  const previewCamera = followShots || exporting ? programCameraAtTime(document, time) : activeCamera
  const previewFrame = sampleCamera(previewCamera.keyframes, time)
  const optics = cameraOptics(cameraFrame)
  const previewOptics = cameraOptics(previewFrame)
  const depthOfField = previewDepthOfField(previewFrame)
  const cameraAngles = cameraRotation(cameraFrame)
  const currentShot = shotAtTime(document, time)
  const movementEndTime = Math.min(movementEnd ?? document.duration, document.duration)
  const frames = actor?.keyframes ?? activeCamera.keyframes
  const currentFrame = frames.find((frame) => Math.abs(frame.time - frameTime) < 0.001)
  const activeDialogue = [...source.scene.dialogue].sort((left, right) => left.time - right.time).filter((cue) => cue.time <= time).at(-1)
  const select = (id: string) => {
    const cameraId = id.startsWith('camera:') ? id.slice('camera:'.length) : ''
    if (cameraId && cameraId !== document.activeCameraId) commit({ ...document, activeCameraId: cameraId })
    if (cameraId) setFollowShots(false)
    setSelectedId(id); setPlaying(false)
  }
  const moveActor = (id: string, frame: ActorFrame, faceTravel = true) => {
    setSelectedId(id)
    commit({
      ...document, actors: document.actors.map((item) => {
        if (item.id !== id) return item
        const next = { ...frame, time: frameTime }
        const positionChanged = sampleActor(item.keyframes, frameTime).position.some((value, axis) => Math.abs(value - next.position[axis]) > 0.001)
        return { ...item, keyframes: upsertFrame(item.keyframes, faceTravel && item.kind === 'cast' && positionChanged ? orientActorFrameAlongPath(item.keyframes, next) : next) }
      }),
    })
  }
  const moveCamera = (cameraId: string, frame: CameraFrame) => {
    setSelectedId(`camera:${cameraId}`)
    setFollowShots(false)
    commit({
      ...document, activeCameraId: cameraId, cameras: document.cameras.map((item) => item.id === cameraId
        ? { ...item, keyframes: upsertFrame(item.keyframes, { ...frame, time: frameTime }) } : item),
    })
  }
  const loadReferenceImage = async (file?: File) => {
    if (!file) return
    setImageProcessing(true)
    setError('')
    try { setPendingReference(await encodeEnvironmentReference(file)) }
    catch (imageError) { setError(imageError instanceof Error ? imageError.message : 'The reference image could not be processed.') }
    finally { setImageProcessing(false) }
  }
  const removeEnvironmentReference = () => {
    setPendingReference(null)
    if (!document.environmentReference) return
    const next = { ...document }
    delete next.environmentReference
    commit(next)
  }
  const sendAiEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || exporting || imageProcessing || !embedded) return
    if (pendingReference && (chatInterval || document.shots.some((shot) => document.direction?.lockedShotIds.includes(shot.id)))) {
      setError('Remove the pending environment image, or use a whole-scene edit with no pinned shots.')
      return
    }
    const prompt = chatInput.trim() || (pendingReference
      ? 'Build an editable environment inspired by the uploaded reference image.'
      : document.environmentReference ? 'Add set dressing that fits the saved environment reference.' : '')
    if (!prompt) return
    const userMessage: PrevisChatMessage = {
      id: crypto.randomUUID(), role: 'user', content: prompt, ...(pendingReference ? { image: pendingReference.dataUrl } : {}),
    }
    const controller = new AbortController()
    pendingRef.current = controller
    setChatMessages((messages) => [...messages, userMessage])
    setChatInput('')
    setBusy(true)
    setError('')
    try {
      const result = await requestHost(source, {
        action: 'ai-edit',
        document,
        prompt,
        history: chatMessages.slice(-12).map(({ role, content }) => ({ role, content })),
        playheadTime: time,
        ...(chatInterval ? { interval: { start: editStart, end: editEnd } } : {}),
        ...(pendingReference ? { referenceImage: pendingReference.dataUrl } : {}),
      }, controller.signal)
      if (result.kind !== 'ai-edit') throw new Error('The host returned an invalid AI scene edit.')
      const next = previsDocumentSchema.parse(result.document)
      commit(next)
      setPlaying(false)
      setTime(Math.min(time, next.duration))
      setChatMessages((messages) => [...messages, { id: crypto.randomUUID(), role: 'assistant', content: result.reply }])
      setPendingReference(null)
    } catch (editError) {
      if (!controller.signal.aborted) {
        setChatInput(prompt)
        setError(editError instanceof Error ? editError.message : 'The AI could not edit this scene.')
      }
    } finally {
      if (pendingRef.current === controller) { pendingRef.current = null; setBusy(false) }
    }
  }
  const proposeDirection = async () => {
    const direction = document.direction
    const beatIds = direction?.shotLinks.find((link) => link.shotId === currentShot.id)?.beatIds
    if (!direction || !beatIds || beatIds.length !== 1 || busy || exporting) return
    if (!window.confirm('Propose a new directed-script draft using this shot and your note? This calls AI and may incur provider charges. It does not change the approved direction, screenplay or this preview.')) return
    const controller = new AbortController()
    pendingRef.current = controller
    setBusy(true); setError('')
    try {
      const camera = document.cameras.find((item) => item.id === currentShot.cameraId)!
      const prompt = `Propose direction matching my edited Previs shot. Writer note: ${chatInput.slice(0, 1000)}\nShot: ${JSON.stringify(currentShot)}\nCamera at start and end: ${JSON.stringify([sampleCamera(camera.keyframes, currentShot.start), sampleCamera(camera.keyframes, currentShot.end)])}`.slice(0, 3000)
      const result = await requestHost(source, { action: 'propose-direction', jobId: direction.jobId, version: direction.revision, beatId: beatIds[0], prompt }, controller.signal)
      if (result.kind !== 'direction-proposed') throw new Error('The directing service did not return a draft.')
      setChatMessages((messages) => [...messages, { id: crypto.randomUUID(), role: 'assistant', content: 'Proposed a separate directed-script draft. Close this preview when ready, then open Direct scene and choose the newest draft in Direction history to review and approve it. This preview and the approved direction are unchanged.' }])
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not propose a direction revision.')
    } finally {
      if (pendingRef.current === controller) { pendingRef.current = null; setBusy(false) }
    }
  }
  const addObject = (kind: PrevisShapeKind | 'cast') => {
    const id = crypto.randomUUID()
    const name: Record<PrevisShapeKind | 'cast', string> = {
      cast: 'New character', box: 'New prop', table: 'Table', chair: 'Chair', sphere: 'Sphere', cylinder: 'Cylinder', cone: 'Cone',
    }
    commit({
      ...document, actors: [...document.actors, {
        id, name: name[kind], kind,
        color: previsColors[document.actors.length % previsColors.length],
        scale: [1, 1, 1],
        keyframes: [{ time: 0, position: [((document.actors.length % 5) - 2) * 1.8, 0, -Math.floor(document.actors.length / 5) * 2], rotation: 0, pose: 'stand' }],
      }],
    })
    setSelectedId(id)
  }
  const loadUserShapes = async (force = false) => {
    if (!embedded || libraryLoading || (!force && libraryLoaded)) return
    const controller = new AbortController()
    libraryRequestRef.current?.abort()
    libraryRequestRef.current = controller
    setLibraryLoading(true)
    setLibraryError('')
    try {
      const result = await requestHost(source, { action: 'list-shapes' }, controller.signal)
      if (result.kind !== 'shape-library') throw new Error('The host returned an invalid shape library.')
      setUserShapes(result.shapes.filter((shape) => !shape.id.startsWith('builtin-')))
      setLibraryLoaded(true)
    } catch (loadError) {
      if (!controller.signal.aborted) setLibraryError(loadError instanceof Error ? loadError.message : 'The shape library could not be loaded.')
    } finally {
      if (libraryRequestRef.current === controller) {
        libraryRequestRef.current = null
        setLibraryLoading(false)
      }
    }
  }
  const chooseToolCategory = (category: 'tools' | 'shapes' | 'predefined') => {
    setToolCategory(category)
    if (category === 'predefined') void loadUserShapes()
  }
  const addPredefinedShape = (shape: PrevisShapeDefinition) => {
    if (document.actors.length >= 100) { setError('A scene can contain at most 100 objects.'); return }
    const id = crypto.randomUUID()
    const index = document.actors.length
    const actor: PrevisActor = {
      id, name: shape.name, kind: 'custom', customShape: shape, scale: [1, 1, 1],
      color: shape.parts[0]?.color ?? previsColors[index % previsColors.length],
      keyframes: [{
        time: 0, position: [((index % 5) - 2) * 1.8, 1, -Math.floor(index / 5) * 2],
        rotation: 0, pose: 'stand',
      }],
    }
    commit({ ...document, actors: [...document.actors, actor] })
    setSelectedId(id)
    setToolCategory('tools')
    setTool('select')
  }
  const persistUserShape = async (shape: PrevisShapeWrite) => {
    const controller = new AbortController()
    const result = await requestHost(source, { action: 'save-shape', shape }, controller.signal)
    if (result.kind !== 'shape-saved') throw new Error('The host returned an invalid saved shape.')
    setUserShapes((current) => [result.shape, ...current.filter((item) => item.id !== result.shape.id)])
    setLibraryLoaded(true)
    return result.shape
  }
  const deleteUserShape = async (id: string) => {
    if (!window.confirm('Delete this shape from your library? Shapes already placed in scenes will remain.')) return
    const controller = new AbortController()
    try {
      const result = await requestHost(source, { action: 'delete-shape', id }, controller.signal)
      if (result.kind !== 'shape-deleted' || result.id !== id) throw new Error('The host returned an invalid shape deletion response.')
      setUserShapes((current) => current.filter((shape) => shape.id !== id))
      setLibraryError('')
    } catch (deleteError) {
      setLibraryError(deleteError instanceof Error ? deleteError.message : 'The shape could not be deleted.')
    }
  }
  const addCamera = () => {
    if (document.cameras.length >= 20) return
    const id = crypto.randomUUID()
    const base = document.cameras.find((item) => item.id === document.activeCameraId) ?? document.cameras[0]
    const firstFrame = sampleCamera(base.keyframes, 0)
    let cameraNumber = document.cameras.length + 1
    while (document.cameras.some((camera) => camera.name.toLowerCase() === `camera ${cameraNumber}`)) cameraNumber += 1
    const camera: CameraTrack = {
      id,
      name: `Camera ${cameraNumber}`,
      keyframes: [{
        ...firstFrame,
        position: [firstFrame.position[0] <= 97 ? firstFrame.position[0] + 3 : firstFrame.position[0] - 3, ...firstFrame.position.slice(1)] as Vector3,
      }],
    }
    commit({ ...document, cameras: [...document.cameras, camera], activeCameraId: id })
    setFollowShots(false)
    setSelectedId(`camera:${id}`)
  }
  const removeCamera = () => {
    if (document.cameras.length <= 1) return
    const cameras = document.cameras.filter((item) => item.id !== activeCamera.id)
    const referenced = document.shots.filter((shot) => shot.cameraId === activeCamera.id).length
    if (referenced && !window.confirm(`This camera is used in ${referenced} shot(s). Remove it and use ${cameras[0].name} for those shots?`)) return
    commit({
      ...document, cameras, activeCameraId: cameras[0].id,
      shots: document.shots.map((shot) => shot.cameraId === activeCamera.id ? { ...shot, cameraId: cameras[0].id } : shot),
    })
    setSelectedId(`camera:${cameras[0].id}`)
  }
  const removeSelectedObject = () => {
    if (!actor) return
    commit({ ...document, actors: document.actors.filter((item) => item.id !== actor.id) })
    setSelectedId(`camera:${activeCamera.id}`)
  }
  const renameCamera = (name: string) => commit({
    ...document, cameras: document.cameras.map((item) => item.id === activeCamera.id ? { ...item, name } : item),
  })
  const applyCameraMovement = (movement: PrevisCameraMovement) => {
    if (frameTime >= movementEndTime) { setError('Movement end must be after the playhead.'); return }
    const camera = cameraMovementInterval(activeCamera, movement, frameTime, movementEndTime)
    commit({ ...document, cameras: document.cameras.map((item) => item.id === activeCamera.id ? camera : item) })
    setFollowShots(false)
  }
  const addWaypoint = () => {
    if (!actor || !actorFrame || currentFrame) return
    moveActor(actor.id, orientActorFrameAlongPath(actor.keyframes, { ...actorFrame, time: frameTime, pose: 'walk' }))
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
    exportJobRef.current = job; setTime(0); timeRef.current = 0; setPlaying(false); setFollowShots(true); setRecordCanvas(null)
    setError(''); setExportPhase('Preparing MP4 camera recording'); setExporting(true)
    window.setTimeout(() => {
      if (exportJobRef.current === job && !job.started) {
        job.controller.abort(); exportJobRef.current = null; setExporting(false)
        setError('The recording viewport could not start. Check WebGL support and keep the preview tab visible.')
      }
    }, 10000)
  }
  const worldProps = { document, time, selectedId, activeCameraId: activeCamera.id, previewCameraId: previewCamera.id, tool, lockedView, onSelect: select, onMoveActor: moveActor, onMoveCamera: moveCamera }
  const cameraWidth = Math.min(stageSize.width, stageSize.height * document.aspect)

  if (shapeBuilderShape !== undefined) return <ShapeBuilder
    initialShape={shapeBuilderShape ?? undefined}
    embedded={embedded}
    onCancel={() => setShapeBuilderShape(undefined)}
    onBusyChange={setBusy}
    onAiEdit={async (operation, signal) => {
      const result = await requestHost(source, operation, signal)
      if (result.kind !== 'ai-shape-edit') throw new Error('The host returned an invalid AI shape edit.')
      return result
    }}
    onSave={async (shape) => {
      const savedShape = await persistUserShape(shape)
      setShapeBuilderShape(undefined)
      setToolCategory('predefined')
      return savedShape
    }}
  />

  return <main className="previs-app" onKeyDown={(event) => {
    if (event.key === 'Escape' && embedded) { event.preventDefault(); sendToHost(source, 'previs:close') }
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing
      || busy || exporting || playing || cameraView) return
    const target = event.target
    if (target instanceof HTMLElement && (target.isContentEditable
      || target.closest('input, textarea, select, [role="textbox"], [role="slider"], [role="spinbutton"]'))) return
    if (event.key === 'Delete' && actor) {
      event.preventDefault()
      if (!event.repeat) removeSelectedObject()
      return
    }
    if (actor && actorFrame) {
      const next = keyboardTransform(actorFrame, tool, event.key, lockedViewAxis(lockedView))
      if (!next) return
      event.preventDefault()
      moveActor(actor.id, next, false)
    } else if (selectedId === `camera:${activeCamera.id}`) {
      const next = keyboardTransform({ position: cameraFrame.position, rotation: cameraAngles[1] }, tool, event.key, lockedViewAxis(lockedView))
      if (!next) return
      event.preventDefault()
      moveCamera(activeCamera.id, tool === 'drag'
        ? translatePrevisCamera(cameraFrame, next.position)
        : rotatePrevisCamera(cameraFrame, [cameraAngles[0], next.rotation, cameraAngles[2]]))
    }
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
          setDocument(initial.saved); setIsAiDraft(false); setPlaying(false); setTime(0); setSelectedId(`camera:${initial.saved?.activeCameraId ?? activeCamera.id}`)
          setDirty(!source.saved); setError(''); setStatus(source.saved ? 'Opened the saved R2 preview · AI draft discarded.' : 'Opened the browser-only preview · Save scene to R2 to keep it across devices.')
        }}>Open saved preview instead</button>}
      </div>
      {!!source.notes?.length && <details><summary>AI assumptions & limitations</summary><ul>{source.notes.map((note, index) => <li key={index}>{note}</li>)}</ul></details>}
    </section>}
    <fieldset disabled={busy || exporting} className="previs-workspace">
      <section className="stage-panel" aria-label="3D blocking workspace">
        <div className="panel-heading"><h2>Scene workspace</h2><div>
          <button aria-pressed={cameraView} onClick={() => setCameraView((value) => !value)}>{cameraView ? 'Edit scene' : 'Camera view'}</button>
        </div></div>
        <div ref={stageRef} tabIndex={0} aria-label="Scene keyboard controls" onPointerDown={(event) => {
          if (event.target instanceof HTMLCanvasElement) event.currentTarget.focus({ preventScroll: true })
        }} className={`stage-canvas${cameraView || exporting ? ' camera-stage' : ''}${cameraView || exporting ? '' : ` ${tool}-tool`}`}>
          {cameraView || exporting ? <div className="camera-stage-frame" style={{ width: cameraWidth, height: cameraWidth / document.aspect }}><World {...worldProps} editing={false} /></div> : <World {...worldProps} editing={!busy} />}
          {!cameraView && !exporting && <div className="view-cube" role="group" aria-label="Locked camera cube">
            <div className="view-cube-object">
              {([
                ['top', 'Top'], ['front', 'Front'], ['right', 'Right'],
                ['back', 'Back'], ['left', 'Left'], ['bottom', 'Bottom'],
              ] as const).map(([view, label]) => <button
                type="button"
                key={view}
                className={`view-cube-face view-cube-${view}${lockedView === view ? ' active' : ''}`}
                aria-label={`${label} view`}
                aria-pressed={lockedView === view}
                onClick={(event) => {
                  event.stopPropagation()
                  setLockedView(view)
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation()
                  if (lockedView === view) setLockedView(null)
                }}
              >{label}</button>)}
            </div>
          </div>}
          <div className="previs-tool-dock">
            <div className="previs-tool-categories" role="group" aria-label="Previs tool categories">
              {shapeCategories.map(({ id, label }) => <button
                type="button"
                key={id}
                aria-pressed={toolCategory === id}
                onClick={() => chooseToolCategory(id)}
              >{label}</button>)}
            </div>
            <div className="previs-tool-panel" aria-label={`${shapeCategories.find(({ id }) => id === toolCategory)?.label ?? 'Previs'} tools`}>
              {toolCategory === 'tools' && <>
                <span className="tool-panel-title">Tool selection</span>
                <div className="tool-options">
                  <button type="button" aria-pressed={tool === 'select'} onClick={() => setTool('select')}>Select</button>
                  <button type="button" aria-pressed={tool === 'drag'} onClick={() => setTool('drag')}>Drag</button>
                </div>
                {tool === 'select' && actor && actor.kind !== 'cast' && <p className="tool-hint">Drag the green Y ring to turn the selected object.</p>}
              </>}
              {toolCategory === 'shapes' && <>
                <span className="tool-panel-title">Sample shapes</span>
                <div className="tool-options">{shapeOptions.map(({ kind, label }) => <button
                  type="button"
                  key={kind}
                  disabled={document.actors.length >= 100}
                  onClick={() => addObject(kind)}
                ><span className={`shape-swatch shape-swatch-${kind}`} aria-hidden="true" />{label}</button>)}</div>
              </>}
              {toolCategory === 'predefined' && <>
                <span className="tool-panel-title">Starter shapes</span>
                <div className="tool-options">{builtInPrevisShapes.map((shape) => <button
                  type="button"
                  key={shape.id}
                  disabled={document.actors.length >= 100}
                  onClick={() => addPredefinedShape(shape)}
                ><strong>{shape.name}</strong><small>{shape.category}</small></button>)}</div>
                <span className="tool-panel-title">My library</span>
                {!embedded ? <p className="tool-hint">Open this preview from Storyboard Studio to sync your library.</p>
                  : libraryLoading ? <p className="tool-hint" role="status">Loading your shapes…</p>
                    : libraryError ? <><p className="tool-library-error" role="alert">{libraryError}</p><button type="button" onClick={() => void loadUserShapes(true)}>Retry</button></>
                      : userShapes.length ? <div className="tool-options">{userShapes.map((shape) => <div className="user-shape-row" key={shape.id}>
                        <button type="button" disabled={document.actors.length >= 100} onClick={() => addPredefinedShape(shape)}>
                          <strong>{shape.name}</strong><small>{shape.category}</small>
                        </button>
                        <button type="button" aria-label={`Edit ${shape.name}`} onClick={() => setShapeBuilderShape(shape)}>Edit</button>
                        <button type="button" aria-label={`Delete ${shape.name}`} onClick={() => void deleteUserShape(shape.id)}>×</button>
                      </div>)}</div> : <p className="tool-hint">Your saved shapes will appear here.</p>}
                {embedded && <button className="build-shape-button" type="button" onClick={() => setShapeBuilderShape(null)}>+ Build a shape</button>}
              </>}
            </div>
          </div>
        </div>
        <p className="viewport-hint">Select: arrow keys turn objects around the green Y axis by 10 degrees; props have a Y rotation ring, and cameras have pitch/yaw/roll rings. Drag: arrows move X/Y by 0.1 m; W moves +Z, S moves -Z. Moving a camera preserves its rotation and focus distance. Delete removes the selected object. Click the scene to use shortcuts. Drag empty space to orbit.</p>
      </section>
      <aside className="previs-sidebar">
        <div className="previs-preview-tabs">
          <div className="preview-tab-list" role="tablist" aria-label="Camera and shot planning">
            {([{ id: 'camera', label: 'Camera preview' }, { id: 'shots', label: 'Shot timeline' }] as const).map((tab) => <button
              key={tab.id}
              id={`previs-${tab.id}-tab`}
              role="tab"
              aria-selected={previewTab === tab.id}
              aria-controls={`previs-${tab.id}-panel`}
              tabIndex={previewTab === tab.id ? 0 : -1}
              onClick={() => setPreviewTab(tab.id)}
              onKeyDown={(event) => {
                const next = event.key === 'Home' ? 'camera' : event.key === 'End' ? 'shots'
                  : event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? tab.id === 'camera' ? 'shots' : 'camera' : null
                if (!next) return
                event.preventDefault()
                event.stopPropagation()
                setPreviewTab(next)
                event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`#previs-${next}-tab`)?.focus()
              }}
            >{tab.label}</button>)}
          </div>
        <section className="shot-panel" id="previs-camera-panel" role="tabpanel" aria-labelledby="previs-camera-tab" hidden={previewTab !== 'camera'}>
          {previewTab === 'camera' && <>
          <div className="panel-heading"><h2>Camera preview</h2><span>{Math.round(previewFrame.focalLength)}mm</span></div>
          <div className="shot-canvas" style={{ aspectRatio: document.aspect, width: `min(100%, ${300 * document.aspect}px)` }}><World {...worldProps} editing={false} /></div>
          <p className="shot-description" aria-label="Preview camera status">{previewCamera.name} · {Number(previewFrame.focalLength.toFixed(1))}mm · f/{Number(previewOptics.aperture.toFixed(1))} · {previewOptics.focusDistance.toFixed(2)} m focus · {followShots ? `Shot ${document.shots.indexOf(currentShot) + 1}` : 'Selected camera'}</p>
          <div className="camera-controls">
            <button aria-pressed={followShots} onClick={() => { setPlaying(false); setFollowShots((value) => !value) }}>Follow shot timeline</button>
            <label className="field-label">Selected camera<select aria-label="Active camera" value={activeCamera.id} onChange={(event) => select(`camera:${event.target.value}`)}>
              {document.cameras.map((camera) => <option key={camera.id} value={camera.id}>{camera.name}</option>)}
            </select></label>
            <div className="toolbar-actions">
              <button disabled={document.cameras.length >= 20} onClick={addCamera}>+ Add camera</button>
              <button className="danger" disabled={document.cameras.length <= 1} onClick={removeCamera}>Remove camera</button>
            </div>
            <label className="field-label">Camera name<input maxLength={300} value={activeCamera.name} onChange={(event) => renameCamera(event.target.value)} /></label>
            <label className="field-label">Focal length (mm)<input type="number" min="12" max="200" step="1" value={Number(cameraFrame.focalLength.toFixed(1))} onChange={(event) => {
              if (event.target.value !== '' && event.target.validity.valid) moveCamera(activeCamera.id, { ...cameraFrame, focalLength: Number(event.target.value) })
            }} /></label>
            <label className="field-label">Aperture (f-number)<input type="number" min="0.7" max="64" step="0.1" value={Number(optics.aperture.toFixed(2))}
              onChange={(event) => {
                if (event.target.value !== '' && event.target.validity.valid) moveCamera(activeCamera.id, { ...cameraFrame, aperture: event.currentTarget.valueAsNumber })
              }} /></label>
            <label className="field-label">Focus distance (m)<input type="number" min="0.21" max="500" step="0.01" value={Number(optics.focusDistance.toFixed(2))}
              onChange={(event) => {
                if (event.target.value !== '' && event.target.validity.valid) moveCamera(activeCamera.id, { ...cameraFrame, focusDistance: event.currentTarget.valueAsNumber })
              }} /></label>
            <VectorInputs label="Camera rotation" axes={['Pitch', 'Yaw', 'Roll']} min={[-89.9, -180, -180]} max={[89.9, 180, 180]} unit="degrees"
              value={[cameraAngles[0] * 180 / Math.PI, cameraAngles[1] * 180 / Math.PI, cameraAngles[2] * 180 / Math.PI]}
              onChange={(angles) => moveCamera(activeCamera.id, rotatePrevisCamera(cameraFrame,
                [angles[0] * Math.PI / 180, angles[1] * Math.PI / 180, angles[2] * Math.PI / 180]))} />
            <p className="tool-hint" aria-label="Camera framing guide">Gold: viewing pyramid. Blue: focus at {previewOptics.focusDistance.toFixed(2)} m. Green: near limit {depthOfField.near.toFixed(2)} m. Purple: far limit {depthOfField.far === null ? 'Infinity' : `${depthOfField.far.toFixed(2)} m`}. Limits use a 36mm-wide sensor and 0.03mm circle of confusion; infinite far limits and finite far planes beyond 100 m are not drawn. Camera preview, Camera view, and MP4s simulate lens blur; the editing viewport stays sharp. This is a real-time approximation, not a photorealistic lens or exposure simulation.</p>
            <label className="field-label">Movement end (seconds)<input aria-label="Camera movement end" type="number"
              min={0} max={document.duration} step="0.1" value={movementEndTime} onChange={(event) => {
                if (event.target.value !== '' && event.target.validity.valid) setMovementEnd(event.currentTarget.valueAsNumber)
              }} /></label>
            <p className="tool-hint">Movement starts at the playhead ({frameTime.toFixed(1)}s). Keyframes after its end are kept.</p>
            <label className="field-label">Movement preset<select aria-label="Camera movement preset" value="" disabled={frameTime >= document.duration} onChange={(event) => {
              const movement = event.target.value
              if (previsCameraMovements.some((preset) => preset.id === movement)) applyCameraMovement(movement as PrevisCameraMovement)
            }}>
              <option value="" disabled>Apply from playhead to movement end</option>
              {previsCameraMovements.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
            </select></label>
          </div>
          </>}
        </section>
        <div id="previs-shots-panel" role="tabpanel" aria-labelledby="previs-shots-tab" hidden={previewTab !== 'shots'}>
          <ShotTimeline document={document} time={time} onChange={commit} onError={setError}
            onSeek={(next) => { setPlaying(false); setFollowShots(true); setTime(next) }} />
        </div>
        </div>
        <section className="object-panel">
          <div className="panel-heading"><h2>Cast & props</h2><span>{document.actors.length}/100</span></div>
          <div className="add-objects">{(['cast', 'box', 'table', 'chair'] as const).map((kind) => <button key={kind} disabled={document.actors.length >= 100} onClick={() => addObject(kind)}>+ {kind === 'cast' ? 'Character' : kind === 'box' ? 'Prop' : kind}</button>)}</div>
          <label className="field-label">Selected object<select aria-label="Selected object" value={selectedId} onChange={(event) => select(event.target.value)}>
            <option value={`camera:${activeCamera.id}`}>{activeCamera.name}</option>
            {document.actors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          {actor && actorFrame ? <>
            <label className="field-label">Object name<input maxLength={300} value={actor.name} onChange={(event) => commit({ ...document, actors: document.actors.map((item) => item.id === actor.id ? { ...item, name: event.target.value } : item) })} /></label>
            <VectorInputs label="Position" value={actorFrame.position} onChange={(position) => moveActor(actor.id, { ...actorFrame, position })} />
            <label className="field-label">Scale<input type="number" min={0.1} max={100} step="0.1"
              value={actor.scale.every((value) => value === actor.scale[0]) ? actor.scale[0] : ''}
              placeholder="Mixed"
              title="1 is original size. Sets X, Y, and Z to the same scale."
              onChange={(event) => {
                if (event.target.value === '' || !event.target.validity.valid) return
                const value = event.currentTarget.valueAsNumber
                const scale: Vector3 = [value, value, value]
                commit({ ...document, actors: document.actors.map((item) => item.id === actor.id ? { ...item, scale } : item) })
              }} /></label>
            {actor.kind !== 'cast' && <VectorInputs
              label="Scale" unit="" min={0.1} max={100} value={actor.scale}
              onChange={(scale) => commit({ ...document, actors: document.actors.map((item) => item.id === actor.id ? { ...item, scale } : item) })}
            />}
            <div className="field-row"><label className="field-label">Rotation (degrees)<input type="number" step="5" value={Math.round(actorFrame.rotation * 180 / Math.PI)} onChange={(event) => {
              if (event.target.value !== '' && Number.isFinite(Number(event.target.value))) moveActor(actor.id, { ...actorFrame, rotation: Number(event.target.value) * Math.PI / 180 })
            }} /></label>
              <label className="field-label">Color<input type="color" value={actor.color} onChange={(event) => commit({ ...document, actors: document.actors.map((item) => item.id === actor.id ? { ...item, color: event.target.value } : item) })} /></label></div>
            {actor.kind === 'cast' && <label className="field-label">Pose<select value={actorFrame.pose} onChange={(event) => {
              const pose = event.target.value
              if (pose === 'stand' || pose === 'walk' || pose === 'run' || pose === 'sit') moveActor(actor.id, { ...actorFrame, pose })
            }}><option value="stand">Stand</option><option value="walk">Walk</option><option value="run">Run</option><option value="sit">Sit</option></select></label>}
            <button className="danger" onClick={removeSelectedObject}>Remove object</button>
          </> : <>
            <VectorInputs label="Camera position" value={cameraFrame.position} onChange={(position) => moveCamera(activeCamera.id, translatePrevisCamera(cameraFrame, position))} />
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
        <button className="primary" onClick={() => { if (time >= document.duration) { setTime(0); timeRef.current = 0 } setFollowShots(true); setPlaying((value) => !value) }}>{playing ? 'Pause' : 'Play'}</button>
        <button onClick={() => { setPlaying(false); setFollowShots(true); setTime(0) }}>Start</button>
        <span className="time-readout">{time.toFixed(1)} / {document.duration.toFixed(1)}s</span>
        <label>Target duration (seconds)<input aria-label="Target duration (seconds)" type="number" min="1" max="7200" value={document.duration} onChange={(event) => {
          if (!event.target.validity.valid || event.target.value === '') return
          const duration = Number(event.target.value)
          const maxFrame = Math.max(...document.cameras.flatMap((camera) => camera.keyframes.map((frame) => frame.time)), ...document.actors.flatMap((item) => item.keyframes.map((frame) => frame.time)))
          if (duration < maxFrame) { setError('Remove later keyframes before shortening the scene.'); return }
          if (duration <= document.shots[document.shots.length - 1].start) { setError('Remove later shots before shortening the scene.'); return }
          commit({ ...document, duration, shots: document.shots.map((shot, index) => index === document.shots.length - 1 ? { ...shot, end: duration } : shot) }); setTime(Math.min(time, duration))
        }} /></label>
      </div>
      <input className="timeline-scrubber" aria-label="Scene playhead" type="range" min="0" max={document.duration} step="0.1" value={time} onChange={(event) => { setPlaying(false); setFollowShots(true); setTime(Number(event.target.value)) }} />
      <div className="keyframe-toolbar">
        <strong>{actor?.name ?? activeCamera.name} {actor?.kind === 'cast' ? 'waypoints' : 'keyframes'}</strong>
        {actor?.kind === 'cast' && <button disabled={Boolean(currentFrame)} onClick={addWaypoint}>Add waypoint</button>}
        <button onClick={() => actor && actorFrame ? moveActor(actor.id, actorFrame) : moveCamera(activeCamera.id, cameraFrame)}>Set keyframe at {frameTime.toFixed(1)}s</button>
        <button disabled={!currentFrame || frames.length < 2} onClick={() => {
          if (actor) commit({ ...document, actors: document.actors.map((item) => item.id === actor.id ? { ...item, keyframes: item.keyframes.filter((frame) => frame !== currentFrame) } : item) })
          else commit({ ...document, cameras: document.cameras.map((item) => item.id === activeCamera.id
            ? { ...item, keyframes: item.keyframes.filter((frame) => frame !== currentFrame) } : item) })
        }}>Remove keyframe</button>
        <div className="keyframe-list">{frames.map((frame) => <button key={frame.time} aria-pressed={Math.abs(frame.time - frameTime) < 0.001} onClick={() => { setPlaying(false); setTime(frame.time) }}>{frame.time.toFixed(1)}s</button>)}</div>
      </div>
      <div className="dialogue-preview" aria-live={playing ? 'off' : 'polite'}>
        <span>DIALOGUE REFERENCE · Timing is approximate when script cues have no offsets</span>
        {activeDialogue ? <p><strong>{activeDialogue.speaker}</strong> {activeDialogue.line}</p> : <p>{source.scene.action || 'No dialogue at this point in the scene.'}</p>}
      </div>
      <p className="save-status" role="status">{status}</p>
      {document.direction && <p className="save-status">
        {document.direction.diverged ? 'This Previs differs from its approved direction. The screenplay and approved direction are unchanged.' : 'Based on approved scene direction.'}
      </p>}
      {document.direction && <label className="field-label"><input type="checkbox"
        checked={document.direction.lockedShotIds.includes(currentShot.id)}
        onChange={(event) => commit({ ...document, direction: { ...document.direction!, lockedShotIds: event.target.checked
          ? [...document.direction!.lockedShotIds, currentShot.id] : document.direction!.lockedShotIds.filter((id) => id !== currentShot.id) } })}
      /> Pin current shot against AI edits (manual edits remain available)</label>}
      {embedded && (dirty || isAiDraft) && <p className="save-status">Save the editable scene to R2 to enable MP4 export. MP4 contains camera video only, not dialogue audio.</p>}
    </fieldset>
    <section className="ai-assistant" aria-label="AI scene assistant">
      <div className="panel-heading"><h2>AI scene assistant</h2><span>{busy ? 'Working…' : 'Add to Previs'}</span></div>
      <p className="ai-assistant-help">Describe objects, character movement, or camera action, such as running up placed stairs with a low rear-follow camera. Upload a photo for editable proxy set pieces. The image is sent to your configured AI provider and saved with the scene.</p>
      <div className="ai-chat-log" role="log" aria-live="polite" aria-relevant="additions text">
        {chatMessages.length === 0 && <p className="ai-chat-empty">Try “Build a cozy bar around the actors” or attach a location photo.</p>}
        {chatMessages.map((message) => <article className={`ai-chat-message ai-chat-message-${message.role}`} key={message.id}>
          <strong>{message.role === 'user' ? 'You' : 'Previs AI'}</strong>
          <p>{message.content}</p>
          {message.image && <img src={message.image} alt="Uploaded environment reference" />}
        </article>)}
      </div>
      {(pendingReference || document.environmentReference) && <div className="environment-reference">
        <img
          src={pendingReference?.dataUrl ?? document.environmentReference}
          alt={pendingReference ? `Selected environment reference: ${pendingReference.name}` : 'Saved environment reference'}
        />
        <div><span>{pendingReference ? pendingReference.name : 'Saved environment reference'}</span>
          <button type="button" disabled={busy || exporting} aria-label="Remove environment reference" onClick={() => {
            if (pendingReference) setPendingReference(null)
            else removeEnvironmentReference()
          }}>Remove</button>
        </div>
      </div>}
      <form className="ai-chat-form" onSubmit={(event) => void sendAiEdit(event)}>
        <label><input type="checkbox" checked={chatInterval} disabled={busy || exporting}
          onChange={(event) => { setChatInterval(event.target.checked); setEditStart(currentShot.start); setEditEnd(currentShot.end) }} /> Limit AI edit to an interval</label>
        {chatInterval && <div className="ai-chat-actions">
          <label>From (seconds)<input aria-label="AI edit interval start" type="number" min="0" max={document.duration} step="0.1" value={editStart} disabled={busy || exporting} onChange={(event) => setEditStart(event.target.valueAsNumber)} /></label>
          <label>To (seconds)<input aria-label="AI edit interval end" type="number" min="0" max={document.duration} step="0.1" value={editEnd} disabled={busy || exporting} onChange={(event) => setEditEnd(event.target.valueAsNumber)} /></label>
        </div>}
        {chatInterval && <p className="ai-chat-note">Outside motion and cuts are protected. Boundary poses must match. Object additions, appearance changes and environment replacement require a whole-scene edit with no pinned shots.</p>}
        <textarea
          aria-label="Message the Previs AI assistant"
          maxLength={3000}
          value={chatInput}
          disabled={!embedded || busy || exporting || imageProcessing}
          onChange={(event) => setChatInput(event.target.value)}
          placeholder={embedded ? 'e.g. Add a long wooden bar counter and stools' : 'Open this preview from Storyboard Studio to use AI'}
        />
        <div className="ai-chat-actions">
          <input
            ref={chatFileInputRef}
            className="visually-hidden"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Upload an environment reference image"
            disabled={!embedded || busy || exporting || imageProcessing}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              void loadReferenceImage(file)
            }}
          />
          <button type="button" disabled={!embedded || busy || exporting || imageProcessing} onClick={() => chatFileInputRef.current?.click()}>
            {imageProcessing ? 'Preparing image…' : 'Add image'}
          </button>
          <button
            className="primary"
            type="submit"
            disabled={!embedded || busy || exporting || imageProcessing || (!chatInput.trim() && !pendingReference && !document.environmentReference)}
          >{busy ? 'Adding…' : 'Add to scene'}</button>
          {document.direction?.diverged && <button type="button" disabled={!embedded || busy || exporting
            || document.direction.shotLinks.find((link) => link.shotId === currentShot.id)?.beatIds.length !== 1}
            onClick={() => void proposeDirection()}>Propose direction revision</button>}
        </div>
        {!embedded && <p className="ai-chat-note">AI editing is available when this scene is opened from Storyboard Studio.</p>}
      </form>
    </section>
    {exporting && <div className="recording-canvas" aria-hidden="true" style={recordingDimensions(document.aspect)}><World {...worldProps} editing={false} onCanvasReady={setRecordCanvas} /></div>}
  </main>
}

export function App() {
  const { source, error, embedded } = useSceneSource()
  if (!source) return <main className="previs-load-error"><h1>3D scene preview</h1><p role={error ? 'alert' : 'status'}>{error || 'Waiting for Storyboard Studio to send a scene...'}</p></main>
  return <>{error && <p className="previs-error" role="alert">{error}</p>}<Editor key={`${source.scope}:${source.sessionId ?? 'standalone'}`} source={source} embedded={embedded} /></>
}
