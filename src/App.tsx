import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import './App.css'
import { formatTime } from './data/timeline'
import { apiRequest } from './lib/api'
import { authClient } from './lib/auth-client'
import type { ActRecord, DialogueCueRecord, SceneRecord, SceneView, ScriptRecord, ScriptSummary } from './types/script'

type IconName =
  | 'search'
  | 'film'
  | 'plus'
  | 'download'
  | 'image'
  | 'pin'
  | 'close'
  | 'grid'
  | 'list'
  | 'check'
  | 'arrow'
  | 'spark'
  | 'timeline'
  | 'trash'

const EMPTY_ACTS: ActRecord[] = []

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    film: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5M12 15V3" /></>,
    image: <><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></>,
    pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    list: <><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></>,
    check: <><path d="m5 12 4 4L19 6" /></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
    spark: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z" /></>,
    timeline: <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="8" cy="6" r="2" fill="currentColor" /><circle cx="15" cy="12" r="2" fill="currentColor" /><circle cx="10" cy="18" r="2" fill="currentColor" /></>,
    trash: <><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3" /></>,
  }

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  )
}

function Photo({
  src,
  alt,
  className = '',
}: {
  src: string
  alt: string
  className?: string
}) {
  const [failedSource, setFailedSource] = useState('')
  const failed = failedSource === src

  if (failed || !src.trim()) {
    return (
      <div className={`photo-fallback ${className}`}>
        <Icon name="image" size={24} />
        <span>Reference image</span>
      </div>
    )
  }

  return (
    <img
      className={className}
      src={src}
      alt={alt}
      onError={() => setFailedSource(src)}
    />
  )
}

function downloadText(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const href = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
}

function createSceneSheet(scenes: SceneView[], title: string, logline: string) {
  const rows = scenes
    .map((scene) => {
      const props = scene.props.length ? scene.props.join(', ') : 'Add props'
      return `| ${String(scene.position + 1).padStart(2, '0')} | ${scene.title} | ${scene.location} | ${scene.action} | ${props} |`
    })
    .join('\n')

  return [
    `# ${title} — One-Page Scene & Location Sheet`,
    '',
    `**Logline:** ${logline}`,
    '',
    '| # | Scene | Location | Beat | Props / business to build |',
    '|---|---|---|---|---|',
    rows,
    '',
    '**Working fields:** Add props beside any row; note movement, handling, sounds, and continuity.',
    '',
  ].join('\n')
}

function actorClass(speaker: string) {
  const slug = speaker.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `actor-${slug}`
}

function scrollToTimelineScene(sceneId: string) {
  document.getElementById(`timeline-scene-${sceneId}`)?.scrollIntoView({
    behavior: 'smooth',
    block: 'center',
  })
}

function TimelineView({
  scenes,
  allScenes,
  runtimeSeconds,
  speakers,
  selectedId,
  onSelect,
  activeSpeaker,
  onSpeakerChange,
  onEditDialogue,
  onDeleteDialogue,
}: {
  scenes: SceneView[]
  allScenes: SceneView[]
  runtimeSeconds: number
  speakers: string[]
  selectedId: string
  onSelect: (id: string) => void
  activeSpeaker: string
  onSpeakerChange: (speaker: string) => void
  onEditDialogue: (scene: SceneView, cue?: DialogueCueRecord) => void
  onDeleteDialogue: (scene: SceneView, cue: DialogueCueRecord) => void
}) {
  const visibleScenes = scenes.filter(
    (scene) =>
      activeSpeaker === 'ALL' ||
      scene.dialogueCues.some((cue) => cue.speaker === activeSpeaker),
  )
  const totalSeconds = Math.max(
    runtimeSeconds,
    ...allScenes.map((scene) => scene.startSeconds + scene.durationSeconds),
  )
  const rulerMarks = Array.from(
    { length: Math.floor(totalSeconds / 1200) + 1 },
    (_, index) => index * 1200,
  )

  return (
    <div className="conversation-timeline">
      <section className="timeline-overview">
        <div className="timeline-overview-heading">
          <div>
            <span className="timeline-eyebrow">FEATURE RUNTIME</span>
            <strong>{formatTime(totalSeconds)}</strong>
          </div>
          <span className="timeline-cue-total">
            {allScenes.reduce((count, scene) => count + scene.dialogueCues.length, 0)} dialogue cues · {allScenes.length} scenes
          </span>
        </div>
        <div className="timeline-ruler-scroll">
          <div className="timeline-ruler" style={{ minWidth: `${Math.max(760, rulerMarks.length * 82)}px` }}>
            <div className="timeline-ruler-labels">
              {rulerMarks.map((mark) => (
                <span key={mark} style={{ left: `${(mark / totalSeconds) * 100}%` }}>{formatTime(mark)}</span>
              ))}
            </div>
            <div className="timeline-segments">
              {allScenes.map((scene) => {
                const range = { start: scene.startSeconds, end: scene.startSeconds + scene.durationSeconds }
                const duration = scene.durationSeconds
                return (
                  <button
                    className={`timeline-segment ${scene.act.toLowerCase().replace(/[^a-z]+/g, '-')}`}
                    key={scene.id}
                    style={{
                      left: `${(range.start / totalSeconds) * 100}%`,
                      width: `${(duration / totalSeconds) * 100}%`,
                    }}
                    title={`Scene ${scene.id}: ${scene.title} · ${formatTime(range.start)}–${formatTime(range.end)}`}
                    aria-label={`Jump to scene ${scene.id}, ${scene.title}`}
                    onClick={() => {
                      onSelect(scene.id)
                      scrollToTimelineScene(scene.id)
                    }}
                  >
                    {duration >= 240 ? String(scene.position + 1).padStart(2, '0') : ''}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
        <div className="timeline-scale-note"><span>00:00</span><span>SCENE RANGE OVERVIEW</span><span>{formatTime(totalSeconds)}</span></div>
      </section>

      <section className="speaker-tracks" aria-label="Filter dialogue by speaker">
        <div className="speaker-tracks-heading">
          <div>
            <span className="timeline-eyebrow">CONVERSATION TRACKS</span>
            <h3>Voices in the story</h3>
          </div>
          <button
            className={`speaker-filter ${activeSpeaker === 'ALL' ? 'speaker-filter-active' : ''}`}
            aria-pressed={activeSpeaker === 'ALL'}
            onClick={() => onSpeakerChange('ALL')}
          >
            All voices
          </button>
        </div>
        <div className="speaker-legend">
          {speakers.map((speaker) => (
            <button
              className={`speaker-filter ${activeSpeaker === speaker ? 'speaker-filter-active' : ''}`}
              key={speaker}
              aria-pressed={activeSpeaker === speaker}
              onClick={() => onSpeakerChange(activeSpeaker === speaker ? 'ALL' : speaker)}
            >
              <span className={`speaker-dot ${actorClass(speaker)}`} />
              {speaker}
            </button>
          ))}
        </div>
      </section>

      <section className="timeline-list" aria-label="Chronological scene dialogue">
        {visibleScenes.map((scene) => {
          const range = { start: scene.startSeconds, end: scene.startSeconds + scene.durationSeconds }
          const cues = scene.dialogueCues.filter(
            (cue) => activeSpeaker === 'ALL' || cue.speaker === activeSpeaker,
          )

          return (
            <article
              className={`timeline-scene ${scene.id === selectedId ? 'timeline-scene-selected' : ''}`}
              id={`timeline-scene-${scene.id}`}
              key={scene.id}
            >
              <div className="timeline-time-rail">
                <span>{formatTime(range.start)}</span>
                <i />
                <span>{formatTime(range.end)}</span>
              </div>
              <button className="timeline-scene-image" onClick={() => onSelect(scene.id)} aria-label={`Select ${scene.title}`}>
                <Photo src={scene.imageUrl} alt={`Visual reference for ${scene.title}`} />
                <span>{String(scene.position + 1).padStart(2, '0')}</span>
              </button>
              <div className="timeline-scene-body">
                <button className="timeline-scene-title" onClick={() => onSelect(scene.id)}>
                  <span>{scene.act} · {formatTime(range.start)}</span>
                  <strong>{scene.title}</strong>
                  <small>{scene.location}</small>
                </button>
                {cues.length > 0 ? (
                  <div className="conversation-stack">
                    {cues.map((cue) => (
                      <div className={`conversation-message ${actorClass(cue.speaker)}`} key={cue.id}>
                        <div className={`dialogue-avatar ${actorClass(cue.speaker)}`}>{cue.speaker.slice(0, 1)}</div>
                        <div className={`dialogue-bubble ${actorClass(cue.speaker)}`}>
                          <div className="dialogue-meta"><strong>{cue.speaker}</strong><time>{cue.timecode}</time></div>
                          <p>{cue.line}</p>
                          {activeSpeaker === 'ALL' && (
                            <div className="dialogue-actions">
                              <button onClick={() => onEditDialogue(scene, cue)}>Edit</button>
                              <button onClick={() => onDeleteDialogue(scene, cue)}>Remove</button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="no-dialogue">
                    {activeSpeaker === 'ALL'
                      ? 'No scripted dialogue in this scene.'
                      : `No dialogue for ${activeSpeaker} in this scene.`}
                  </p>
                )}
                {activeSpeaker === 'ALL' && (
                  <button className="add-dialogue-button" onClick={() => onEditDialogue(scene)}>
                    + Add dialogue cue
                  </button>
                )}
              </div>
            </article>
          )
        })}
        {visibleScenes.length === 0 && (
          <div className="timeline-empty">
            {scenes.length === 0
              ? 'No scenes match the current search.'
              : `No dialogue cues found for ${activeSpeaker} in this selection.`}
          </div>
        )}
      </section>
    </div>
  )
}

function App({ user }: { user: { name: string; email: string } }) {
  const [scripts, setScripts] = useState<ScriptSummary[]>([])
  const [script, setScript] = useState<ScriptRecord | null>(null)
  const [selectedScriptId, setSelectedScriptId] = useState('')
  const [showProjects, setShowProjects] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [activeAct, setActiveAct] = useState('ALL SCENES')
  const [search, setSearch] = useState('')
  const [newProp, setNewProp] = useState('')
  const [view, setView] = useState<'grid' | 'list' | 'timeline'>('grid')
  const [activeSpeaker, setActiveSpeaker] = useState('ALL')
  const [saveMessage, setSaveMessage] = useState('Connecting to script database…')
  const [hasPendingChanges, setHasPendingChanges] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const pendingPatches = useRef(new Map<string, Partial<SceneRecord>>())
  const pendingScriptPatches = useRef(new Map<string, Partial<Pick<ScriptRecord, 'title' | 'logline' | 'runtimeSeconds'>>>())
  const pendingDialoguePatches = useRef(new Map<string, DialogueCueRecord[]>())

  const request = useCallback(async <T,>(path: string, init?: RequestInit) => {
    return apiRequest<T>(path, init)
  }, [])

  const signOut = async () => {
    try {
      const result = await authClient.signOut()
      if (result.error) setSaveMessage(`Could not sign out: ${result.error.message}`)
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not sign out: ${error.message}` : 'Could not sign out.')
    }
  }

  useEffect(() => {
    let cancelled = false
    request<ScriptSummary[]>('/api/scripts')
      .then((result) => {
        if (cancelled) return
        setScripts(result)
        if (result.length > 0) setIsLoading(true)
        setSelectedScriptId((current) =>
          current && result.some((item) => item.id === current)
            ? current
            : result[0]?.id ?? '',
        )
        setLoadError('')
        if (result.length === 0) setSaveMessage('Create a script to get started')
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setLoadError(error instanceof Error ? error.message : 'Scripts could not be loaded.')
        setSaveMessage('Could not connect to database')
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => { cancelled = true }
  }, [request])

  useEffect(() => {
    if (!selectedScriptId) return

    let cancelled = false
    request<ScriptRecord>(`/api/scripts/${selectedScriptId}`)
      .then((loaded) => {
        if (cancelled) return
        setScript(loaded)
        setSelectedId(loaded.acts.flatMap((act) => act.scenes)[0]?.id ?? '')
        setActiveAct('ALL SCENES')
        setLoadError('')
        setSaveMessage('Loaded from database')
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setLoadError(error instanceof Error ? error.message : 'Script could not be loaded.')
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => { cancelled = true }
  }, [request, selectedScriptId])

  const actRecords = script?.acts ?? EMPTY_ACTS
  const scenes = useMemo(
    () => actRecords
      .flatMap((act) => act.scenes.map((scene) => ({ ...scene, act: act.title })))
      .sort((left, right) => left.startSeconds - right.startSeconds || left.position - right.position),
    [actRecords],
  )
  const speakers = useMemo(
    () => Array.from(new Set(scenes.flatMap((scene) => scene.dialogueCues.map((cue) => cue.speaker)))),
    [scenes],
  )
  const selectedScene = scenes.find((scene) => scene.id === selectedId) ?? scenes[0]

  const filteredScenes = useMemo(() => {
    const normalizedQuery = search.trim().toLowerCase()
    return scenes.filter((scene) => {
      const matchesAct = activeAct === 'ALL SCENES' || scene.act === activeAct
      const haystack = [
        scene.title,
        scene.location,
        scene.action,
        scene.act,
        ...scene.props,
        ...scene.dialogueCues.flatMap((cue) => [cue.speaker, cue.line]),
      ].join(' ').toLowerCase()
      return matchesAct && (!normalizedQuery || haystack.includes(normalizedQuery))
    })
  }, [activeAct, scenes, search])

  const updateScene = (id: string, patch: Partial<Omit<SceneRecord, 'id' | 'actId' | 'dialogueCues'>>) => {
    setScript((current) => current && ({
      ...current,
      acts: current.acts.map((act) => ({
        ...act,
        scenes: act.scenes.map((scene) => scene.id === id ? { ...scene, ...patch } : scene),
      })),
    }))
    pendingPatches.current.set(id, { ...pendingPatches.current.get(id), ...patch })
    setHasPendingChanges(true)
    setSaveMessage('Unsaved changes')
  }

  const updateScript = (patch: Partial<Pick<ScriptRecord, 'title' | 'logline' | 'runtimeSeconds'>>) => {
    if (!script) return
    setScript((current) => current ? { ...current, ...patch } : current)
    setScripts((current) => current.map((item) => item.id === script.id ? { ...item, ...patch } : item))
    pendingScriptPatches.current.set(script.id, {
      ...pendingScriptPatches.current.get(script.id),
      ...patch,
    })
    setHasPendingChanges(true)
    setSaveMessage('Unsaved changes')
  }

  const saveChanges = async () => {
    if (isSaving) return
    const sceneChanges = Array.from(pendingPatches.current.entries())
    const scriptChanges = Array.from(pendingScriptPatches.current.entries())
    const dialogueChanges = Array.from(pendingDialoguePatches.current.entries())
    if (sceneChanges.length === 0 && scriptChanges.length === 0 && dialogueChanges.length === 0) return

    pendingPatches.current.clear()
    pendingScriptPatches.current.clear()
    pendingDialoguePatches.current.clear()
    setIsSaving(true)
    setSaveMessage('Saving changes…')
    let saved = false
    try {
      await Promise.all([
        ...sceneChanges.map(([id, changes]) => request(`/api/scenes/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(changes),
        })),
        ...scriptChanges.map(([id, changes]) => request(`/api/scripts/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(changes),
        })),
        ...dialogueChanges.map(([sceneId, cues]) =>
          request<DialogueCueRecord[]>(`/api/dialogue?sceneId=${sceneId}`, {
            method: 'PUT',
            body: JSON.stringify(cues.map(({ id: _id, sceneId: _sceneId, ...cue }, position) => ({
              ...cue,
              position,
            }))),
          }).then((savedCues) => {
            if (pendingDialoguePatches.current.has(sceneId)) return
            setScript((current) => current && ({
              ...current,
              acts: current.acts.map((act) => ({
                ...act,
                scenes: act.scenes.map((scene) => scene.id === sceneId
                  ? { ...scene, dialogueCues: savedCues }
                  : scene),
              })),
            }))
          }),
        ),
      ])
      saved = true
    } catch (error) {
      for (const [id, changes] of sceneChanges) {
        pendingPatches.current.set(id, { ...changes, ...pendingPatches.current.get(id) })
      }
      for (const [id, changes] of scriptChanges) {
        pendingScriptPatches.current.set(id, { ...changes, ...pendingScriptPatches.current.get(id) })
      }
      for (const [sceneId, cues] of dialogueChanges) {
        if (!pendingDialoguePatches.current.has(sceneId)) {
          pendingDialoguePatches.current.set(sceneId, cues)
        }
      }
      setSaveMessage(error instanceof Error ? `Save failed: ${error.message}` : 'Save failed.')
    } finally {
      const hasPending = pendingPatches.current.size > 0
        || pendingScriptPatches.current.size > 0
        || pendingDialoguePatches.current.size > 0
      setHasPendingChanges(hasPending)
      setIsSaving(false)
      if (saved) setSaveMessage(hasPending ? 'Unsaved changes' : 'Saved to database')
    }
  }

  const openScript = (id: string) => {
    setShowProjects(false)
    if (id === selectedScriptId) return
    setIsLoading(true)
    setScript(null)
    setSelectedScriptId(id)
    setActiveAct('ALL SCENES')
    setSearch('')
  }

  const createScript = async () => {
    const title = window.prompt('Name your script', 'Untitled script')?.trim()
    if (!title) return
    setSaveMessage('Creating script…')
    try {
      const created = await request<ScriptSummary>('/api/scripts', {
        method: 'POST',
        body: JSON.stringify({ title, runtimeSeconds: 7200 }),
      })
      setScripts((current) => [created, ...current])
      setScript(null)
      setIsLoading(true)
      setShowProjects(false)
      setSelectedScriptId(created.id)
      setActiveAct('ALL SCENES')
      setSearch('')
      setSaveMessage('Script created')
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not create script: ${error.message}` : 'Could not create script.')
    }
  }

  const addAct = async () => {
    if (!script) return
    const title = window.prompt('Name this act', `Act ${script.acts.length + 1}`)?.trim()
    if (!title) return
    setSaveMessage('Creating act…')
    try {
      const created = await request<ActRecord>(`/api/acts?scriptId=${script.id}`, {
        method: 'POST',
        body: JSON.stringify({ title }),
      })
      setScript((current) => current ? { ...current, acts: [...current.acts, { ...created, scenes: [] }] } : current)
      setActiveAct(created.title)
      setSaveMessage('Act saved to database')
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not create act: ${error.message}` : 'Could not create act.')
    }
  }

  const addScene = async () => {
    if (!script) return
    const act = actRecords.find((item) => item.title === activeAct) ?? actRecords[0]
    if (!act) {
      await addAct()
      return
    }
    setSaveMessage('Creating scene…')
    try {
      const created = await request<SceneRecord>(`/api/scenes?actId=${act.id}`, {
        method: 'POST',
        body: JSON.stringify({ title: 'New scene' }),
      })
      setScript((current) => current ? {
        ...current,
        acts: current.acts.map((item) => item.id === act.id
          ? { ...item, scenes: [...item.scenes, { ...created, dialogueCues: [] }] }
          : item),
      } : current)
      setSelectedId(created.id)
      setActiveAct('ALL SCENES')
      setSearch('')
      setSaveMessage('Scene saved to database')
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not create scene: ${error.message}` : 'Could not create scene.')
    }
  }

  const addProp = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedScene) return
    const prop = newProp.trim()
    if (!prop || selectedScene.props.some((existing) => existing.toLowerCase() === prop.toLowerCase())) {
      return
    }
    updateScene(selectedScene.id, { props: [...selectedScene.props, prop] })
    setNewProp('')
  }

  const removeProp = (propToRemove: string) => {
    if (!selectedScene) return
    updateScene(selectedScene.id, {
      props: selectedScene.props.filter((prop) => prop !== propToRemove),
    })
  }

  const removeScene = async (id: string) => {
    const sceneToRemove = scenes.find((scene) => scene.id === id)
    if (!sceneToRemove || !window.confirm(`Remove "${sceneToRemove.title}" from this storyboard?`)) {
      return
    }

    try {
      pendingPatches.current.delete(id)
      pendingDialoguePatches.current.delete(id)
      setHasPendingChanges(
        pendingPatches.current.size > 0
          || pendingScriptPatches.current.size > 0
          || pendingDialoguePatches.current.size > 0,
      )
      await request(`/api/scenes/${id}`, { method: 'DELETE' })
      setScript((current) => current && ({
        ...current,
        acts: current.acts.map((act) => ({
          ...act,
          scenes: act.scenes.filter((scene) => scene.id !== id),
        })),
      }))
      if (selectedId === id) setSelectedId(scenes.find((scene) => scene.id !== id)?.id ?? '')
      setNewProp('')
      setSaveMessage('Scene removed')
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not remove scene: ${error.message}` : 'Could not remove scene.')
    }
  }

  const saveDialogue = (scene: SceneView, cues: DialogueCueRecord[]) => {
    if (!script) return
    setScript((current) => current && ({
      ...current,
      acts: current.acts.map((act) => ({
        ...act,
        scenes: act.scenes.map((item) => item.id === scene.id
          ? { ...item, dialogueCues: cues }
          : item),
      })),
    }))
    pendingDialoguePatches.current.set(scene.id, cues)
    setHasPendingChanges(true)
    setSaveMessage('Unsaved changes')
  }

  const editDialogue = (scene: SceneView, cue?: DialogueCueRecord) => {
    const speaker = window.prompt('Speaker', cue?.speaker ?? '')
    if (speaker === null) return
    const timecode = window.prompt('Timecode (MM:SS)', cue?.timecode ?? formatTime(scene.startSeconds))
    if (timecode === null) return
    const match = /^(\d{1,4}):([0-5]\d)$/.exec(timecode.trim())
    if (!match) {
      window.alert('Enter a timecode in MM:SS format, such as 01:24.')
      return
    }
    const line = window.prompt('Dialogue', cue?.line ?? '')
    if (line === null) return
    const delivery = window.prompt('Delivery notes', cue?.delivery ?? '')
    if (delivery === null) return
    if (!speaker.trim() || !line.trim()) {
      window.alert('A speaker and dialogue line are required.')
      return
    }

    const seconds = Number(match[1]) * 60 + Number(match[2])
    const nextCue: DialogueCueRecord = {
      id: cue?.id ?? crypto.randomUUID(),
      sceneId: scene.id,
      position: cue?.position ?? scene.dialogueCues.length,
      timecode: timecode.trim(),
      seconds,
      speaker: speaker.trim(),
      line: line.trim(),
      delivery: delivery.trim(),
    }
    const nextCues = cue
      ? scene.dialogueCues.map((existing) => existing.id === cue.id ? nextCue : existing)
      : [...scene.dialogueCues, nextCue]
    void saveDialogue(scene, nextCues)
  }

  const removeDialogue = (scene: SceneView, cue: DialogueCueRecord) => {
    if (!window.confirm(`Remove ${cue.speaker}'s dialogue at ${cue.timecode}?`)) return
    void saveDialogue(scene, scene.dialogueCues.filter((existing) => existing.id !== cue.id))
  }

  const filterAct = (act: string) => {
    setActiveAct(act)
    if (act !== 'ALL SCENES') {
      const firstInAct = scenes.find((scene) => scene.act === act)
      if (firstInAct) setSelectedId(firstInAct.id)
    }
  }

  const actCounts = actRecords.map((act, index) => ({
    act: act.title,
    count: act.scenes.length,
    index,
  }))

  return (
    <div className={`app-shell ${showProjects ? 'app-shell-projects' : ''}`}>
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark"><Icon name="film" size={20} /></div>
          <div>
            <div className="brand-name">FRAME<span>WORK</span></div>
            <div className="brand-caption">STORYBOARD STUDIO</div>
          </div>
        </div>

        <div className="project-card">
          <div className="project-kicker">CURRENT PROJECT</div>
          <input
            className="project-title-input"
            aria-label="Script title"
            value={script?.title ?? ''}
            placeholder="No script selected"
            disabled={!script}
            onChange={(event) => updateScript({ title: event.target.value })}
          />
          {scripts.length > 1 && <select
            className="project-select"
            value={selectedScriptId}
            aria-label="Select script"
            onChange={(event) => openScript(event.target.value)}
          >
            {scripts.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
          </select>}
          <div className="project-meta"><span className="status-dot" /> {script ? `${formatTime(script.runtimeSeconds)} runtime` : 'Persistent workspace'}</div>
          <button className="project-create-button" onClick={() => void createScript()}>+ New script</button>
        </div>

        <div className="sidebar-section-heading">
          <span>YOUR STORY</span>
          <span className="muted-count">{scenes.length}</span>
        </div>
        <button
          className={`act-link ${activeAct === 'ALL SCENES' ? 'active' : ''}`}
          onClick={() => filterAct('ALL SCENES')}
        >
          <span className="act-dot all-dot" />
          <span>All scenes</span>
          <span className="act-count">{scenes.length}</span>
        </button>
        <nav className="act-nav" aria-label="Filter scenes by act">
          {actCounts.map(({ act, count, index }) => (
            <button
              className={`act-link ${activeAct === act ? 'active' : ''}`}
              key={act}
              onClick={() => filterAct(act)}
            >
              <span className={`act-dot act-dot-${index + 1}`} />
              <span>{act}</span>
              <span className="act-count">{count}</span>
            </button>
          ))}
          <button className="act-link add-act-link" disabled={!script} onClick={() => void addAct()}>
            <span className="act-dot" /><span>+ Add act</span>
          </button>
        </nav>

        <div className="sidebar-divider" />
        <div className="scene-nav-title">SCENES <span>{filteredScenes.length} shown</span></div>
        <div className="scene-nav-list">
          {filteredScenes.map((scene) => (
            <button
              key={scene.id}
              className={`scene-nav-item ${scene.id === selectedScene?.id ? 'selected' : ''}`}
              onClick={() => setSelectedId(scene.id)}
            >
              <span className="scene-nav-number">{String(scene.position + 1).padStart(2, '0')}</span>
              <span className="scene-nav-text">
                <strong>{scene.title}</strong>
                <small>{scene.location}</small>
              </span>
              <span className="scene-nav-marker" />
            </button>
          ))}
          {filteredScenes.length === 0 && <p className="empty-sidebar">No scenes match this search.</p>}
        </div>

        <div className="sidebar-footer">
          <span className="save-indicator"><Icon name="check" size={13} /> {saveMessage}</span>
          <span className="version-label">DATABASE · V1</span>
        </div>
      </aside>

      <main className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            {showProjects
              ? <strong>Projects</strong>
              : <>
                  <button className="breadcrumb-link" type="button" onClick={() => setShowProjects(true)}>Projects</button>
                  <span className="breadcrumb-slash">/</span>
                  <strong>{script?.title ?? 'Storyboard'}</strong>
                </>}
          </div>
          <div className="topbar-actions">
            {!showProjects && <button
                className="button button-outline"
                disabled={!script}
                onClick={() => downloadText(`${script?.title ?? 'script'}-scene-sheet.md`, createSceneSheet(scenes, script?.title ?? 'Script', script?.logline ?? ''))}
              >
                <Icon name="download" size={16} /> One-page script
              </button>}
            <button className="avatar" aria-label={`Sign out ${user.name}`} title={`${user.name} · ${user.email}`} onClick={() => void signOut()}>
              {user.name[0] ?? 'U'}
            </button>
          </div>
        </header>

        {showProjects ? (
          <div className="workspace-scroll projects-scroll">
            <section className="page-heading">
              <div>
                <div className="eyebrow"><span className="eyebrow-line" /> YOUR WORKSPACE <span className="eyebrow-line" /></div>
                <h1>All projects</h1>
                <p className="page-subtitle">Open a storyboard or start a new script.</p>
              </div>
              <button className="button button-primary" onClick={() => void createScript()}>
                <Icon name="plus" size={17} /> New project
              </button>
            </section>
            {loadError && <p className="projects-error" role="alert">{loadError}</p>}
            {isLoading && scripts.length === 0 && <p className="projects-message" role="status">Loading projects…</p>}
            {!isLoading && !loadError && scripts.length === 0 && (
              <div className="projects-empty">
                <Icon name="film" size={24} />
                <strong>No projects yet</strong>
                <span>Create a project to begin building a storyboard.</span>
                <button className="button button-primary" onClick={() => void createScript()}>
                  <Icon name="plus" size={16} /> Create project
                </button>
              </div>
            )}
            {scripts.length > 0 && (
              <section className="project-list-grid" aria-label="All projects">
                {scripts.map((item) => (
                  <button className="project-list-item" key={item.id} onClick={() => openScript(item.id)}>
                    <span className="project-list-topline">
                      <span>STORYBOARD</span>
                      <span>{formatTime(item.runtimeSeconds)} runtime</span>
                    </span>
                    <strong>{item.title}</strong>
                    <span className="project-list-logline">{item.logline || 'No logline added yet.'}</span>
                    <span className="project-list-open">Open project <Icon name="arrow" size={14} /></span>
                  </button>
                ))}
              </section>
            )}
          </div>
        ) : (
        <div className="workspace-scroll">
          <section className="page-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> VISUAL DEVELOPMENT <span className="eyebrow-line" /></div>
              <h1>Storyboard <span>Studio</span></h1>
              <p className="page-subtitle">Shape the world, one frame and one thoughtful detail at a time.</p>
            </div>
            <button className="button button-primary" onClick={() => void addScene()} disabled={!script}>
              <Icon name="plus" size={17} /> Add scene
            </button>
          </section>

          <section className="logline-card">
            <div className="logline-icon"><Icon name="spark" size={18} /></div>
            <div>
              <div className="logline-label">THE STORY</div>
              <textarea
                className="logline-editor"
                aria-label="Script logline"
                rows={2}
                value={script?.logline ?? ''}
                placeholder="Add a logline for this script…"
                disabled={!script}
                onChange={(event) => updateScript({ logline: event.target.value })}
              />
            </div>
            <div className="logline-runtime">
              <strong>{formatTime(script?.runtimeSeconds ?? 7200)}</strong>
              <label>RUNTIME
                <input
                  type="number"
                  aria-label="Runtime in minutes"
                  min="1"
                  max="1440"
                  value={Math.round((script?.runtimeSeconds ?? 7200) / 60)}
                  disabled={!script}
                  onChange={(event) => {
                    const minutes = Number(event.target.value)
                    if (Number.isFinite(minutes) && minutes > 0) {
                      updateScript({ runtimeSeconds: Math.round(minutes * 60) })
                    }
                  }}
                />
                MIN
              </label>
            </div>
          </section>

          <section className="stats-row" aria-label="Project summary">
            <div className="stat-block"><span className="stat-number">{scenes.length.toString().padStart(2, '0')}</span><span className="stat-label">SCENES</span></div>
            <div className="stat-divider" />
            <div className="stat-block"><span className="stat-number">{new Set(scenes.map((scene) => scene.location)).size.toString().padStart(2, '0')}</span><span className="stat-label">LOCATIONS</span></div>
            <div className="stat-divider" />
            <div className="stat-block"><span className="stat-number">{scenes.reduce((sum, scene) => sum + scene.props.length, 0).toString().padStart(2, '0')}</span><span className="stat-label">PROP IDEAS</span></div>
            <div className="view-switch" role="group" aria-label="Storyboard layout">
              <button className={view === 'grid' ? 'view-active' : ''} onClick={() => setView('grid')} aria-label="Grid view"><Icon name="grid" size={16} /></button>
              <button className={view === 'list' ? 'view-active' : ''} onClick={() => setView('list')} aria-label="List view" title="List view"><Icon name="list" size={17} /></button>
              <button className={view === 'timeline' ? 'view-active' : ''} onClick={() => setView('timeline')} aria-label="Conversation timeline view" title="Conversation timeline"><Icon name="timeline" size={17} /></button>
            </div>
          </section>

          <div className="board-toolbar">
            <div>
              <h2>{view === 'timeline' ? 'Conversation timeline' : activeAct === 'ALL SCENES' ? 'Scene board' : activeAct}</h2>
              <span className="toolbar-subtitle">
                {loadError || (isLoading ? 'Loading your scripts…' : view === 'timeline' ? 'Follow every scripted line across the runtime' : 'Choose Save to keep your storyboard changes.')}
              </span>
            </div>
            <label className="search-field">
              <Icon name="search" size={17} />
              <input
                type="search"
                placeholder="Find a scene, place, prop..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              {search && <button onClick={() => setSearch('')} aria-label="Clear search"><Icon name="close" size={14} /></button>}
            </label>
          </div>

          {view === 'timeline' ? (
            <TimelineView
              scenes={filteredScenes}
              allScenes={scenes}
              runtimeSeconds={script?.runtimeSeconds ?? 7200}
              speakers={speakers}
              selectedId={selectedScene?.id ?? ''}
              onSelect={setSelectedId}
              activeSpeaker={activeSpeaker}
              onSpeakerChange={setActiveSpeaker}
              onEditDialogue={editDialogue}
              onDeleteDialogue={removeDialogue}
            />
          ) : (
          <section className={`scene-board ${view === 'list' ? 'scene-board-list' : ''}`}>
            {filteredScenes.map((scene) => (
              <button
                className={`scene-card ${scene.id === selectedScene?.id ? 'scene-card-selected' : ''}`}
                key={scene.id}
                onClick={() => setSelectedId(scene.id)}
              >
                <div className="scene-card-image">
                  <Photo src={scene.imageUrl} alt={`${scene.location} visual reference`} />
                  <div className="image-shade" />
                  <span className="scene-index">SCENE {String(scene.position + 1).padStart(2, '0')}</span>
                  <span className="image-act">{scene.act}</span>
                  <span className="play-cue"><Icon name="arrow" size={16} /></span>
                </div>
                <div className="scene-card-content">
                  <div className="scene-card-title-row">
                    <h3>{scene.title}</h3>
                    <span className="card-shot">{scene.shot}</span>
                  </div>
                  <div className="card-location"><Icon name="pin" size={13} /> {scene.location}</div>
                  <p>{scene.action}</p>
                  <div className="card-tags">
                    {scene.props.slice(0, 3).map((prop) => <span key={prop}>{prop}</span>)}
                    {scene.props.length > 3 && <span className="more-tag">+{scene.props.length - 3}</span>}
                  </div>
                </div>
              </button>
            ))}
            {filteredScenes.length === 0 && (
              <div className="empty-board">
                <Icon name="search" size={24} />
                <strong>{script ? (search ? 'No scenes found' : 'This script has no scenes yet') : 'No scripts yet'}</strong>
                <span>{script ? (search ? 'Try a different title, location, or prop.' : 'Add an act, then create a scene.') : 'Create a script to start building your story.'}</span>
                {!script && <button className="button button-primary" onClick={() => void createScript()}>Create script</button>}
              </div>
            )}
          </section>
          )}
          <footer className="board-footer">A LIVING DOCUMENT <span>·</span> Keep adding detail as the film takes shape.</footer>
        </div>
        )}
      </main>

      {!showProjects && selectedScene && (
        <aside className="inspector">
          <div className="inspector-header">
            <div>
              <div className="inspector-kicker">SCENE {String(selectedScene.position + 1).padStart(2, '0')} <span>·</span> {selectedScene.act}</div>
              <h2>Scene details</h2>
            </div>
            <div className="inspector-header-actions">
              <button
                className="remove-scene-button"
                aria-label={`Remove scene ${selectedScene.title}`}
                onClick={() => void removeScene(selectedScene.id)}
              >
                <Icon name="trash" size={14} /> Remove scene
              </button>
              <span className="inspector-indicator" aria-hidden="true"><Icon name="film" size={17} /></span>
            </div>
          </div>

          <div className="inspector-photo">
            <Photo src={selectedScene.imageUrl} alt={`Reference for ${selectedScene.title}`} />
            <span className="photo-caption"><Icon name="image" size={13} /> VISUAL REFERENCE</span>
          </div>
          <label className="field-label photo-url-label">
            PHOTO URL
            <input
              type="url"
              value={selectedScene.imageUrl}
              placeholder="Paste an image URL"
              onChange={(event) => updateScene(selectedScene.id, { imageUrl: event.target.value })}
            />
          </label>

          <div className="scene-timing-fields">
            <label className="field-label">
              START TIME (MIN)
              <input
                type="number"
                min="0"
                step="1"
                value={Math.floor(selectedScene.startSeconds / 60)}
                onChange={(event) => {
                  const minutes = Number(event.target.value)
                  if (Number.isInteger(minutes) && minutes >= 0) {
                    updateScene(selectedScene.id, { startSeconds: minutes * 60 })
                  }
                }}
              />
            </label>
            <label className="field-label">
              DURATION (MIN)
              <input
                type="number"
                min="1"
                step="1"
                value={Math.floor(selectedScene.durationSeconds / 60)}
                onChange={(event) => {
                  const minutes = Number(event.target.value)
                  if (Number.isInteger(minutes) && minutes > 0) {
                    updateScene(selectedScene.id, { durationSeconds: minutes * 60 })
                  }
                }}
              />
            </label>
          </div>

          <label className="field-label">
            SCENE TITLE
            <input
              className="title-input"
              value={selectedScene.title}
              onChange={(event) => updateScene(selectedScene.id, { title: event.target.value })}
            />
          </label>

          <label className="field-label">
            LOCATION
            <span className="input-with-icon"><Icon name="pin" size={15} />
              <input
                value={selectedScene.location}
                onChange={(event) => updateScene(selectedScene.id, { location: event.target.value })}
              />
            </span>
          </label>

          <label className="field-label">
            LOCATION NOTES
            <textarea
              rows={3}
              value={selectedScene.locationDescription}
              placeholder="Time of day, atmosphere, layout..."
              onChange={(event) => updateScene(selectedScene.id, { locationDescription: event.target.value })}
            />
          </label>

          <label className="field-label">
            SCENE BEAT
            <textarea
              rows={3}
              value={selectedScene.action}
              onChange={(event) => updateScene(selectedScene.id, { action: event.target.value })}
            />
          </label>

          <div className="field-label props-label">
            <div className="field-title-row"><span>PROPS & BUSINESS</span><span className="prop-count">{selectedScene.props.length} ideas</span></div>
            <div className="prop-list">
              {selectedScene.props.map((prop) => (
                <span className="prop-chip" key={prop}>
                  <span className="prop-chip-dot" />{prop}
                  <button onClick={() => removeProp(prop)} aria-label={`Remove ${prop}`}><Icon name="close" size={12} /></button>
                </span>
              ))}
              {selectedScene.props.length === 0 && <span className="empty-props">Add the objects and actions that make this moment feel real.</span>}
            </div>
            <form className="add-prop-form" onSubmit={addProp}>
              <input
                value={newProp}
                onChange={(event) => setNewProp(event.target.value)}
                placeholder="Add a prop or action..."
                aria-label="New prop or action"
              />
              <button type="submit" disabled={!newProp.trim()} aria-label="Add prop"><Icon name="plus" size={17} /></button>
            </form>
          </div>

          {(hasPendingChanges || isSaving) && (
            <div className="save-overlay" role="status">
              <span>{isSaving ? 'Saving your changes…' : 'You have unsaved changes'}</span>
              <button
                className="button button-primary"
                type="button"
                onClick={() => void saveChanges()}
                disabled={!hasPendingChanges || isSaving}
              >
                {isSaving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          )}

          <div className="inspector-bottom">
            <div className="tone-card"><span className="tone-orb" /><div><small>SCENE TONE</small><strong>{selectedScene.emotion}</strong></div><span className="tone-shot">{selectedScene.shot}</span></div>
            <p><Icon name="check" size={13} /> {saveMessage}</p>
          </div>
        </aside>
      )}
      {(showProjects || !selectedScene) && (hasPendingChanges || isSaving) && (
        <div className="save-overlay save-overlay-floating" role="status">
          <span>{isSaving ? 'Saving your changes…' : 'You have unsaved changes'}</span>
          <button
            className="button button-primary"
            type="button"
            onClick={() => void saveChanges()}
            disabled={!hasPendingChanges || isSaving}
          >
            {isSaving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      )}
    </div>
  )
}

export default App
