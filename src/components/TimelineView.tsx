import { Fragment, useRef, useState } from 'react'
import { formatTime } from '../data/timeline'
import { useWorkspaceStore } from '../stores/workspace'
import { characterHasDialogue, characterMatchesCue, speakerMatchesCharacter } from '../lib/sceneCharacters'
import type { CharacterRecord, DialogueCueRecord, SceneAction, SceneView } from '../types/script'
import { Icon, Photo } from './StoryboardPrimitives'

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

function ActionSlot({
  actions,
  anchorId,
  onChange,
  readOnly = false,
}: {
  actions: SceneAction[]
  anchorId: string | null
  onChange: (next: SceneAction[]) => void | Promise<void>
  readOnly?: boolean
}) {
  const [isAdding, setIsAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [editDraft, setEditDraft] = useState('')

  return (
    <div className={`action-slot ${actions.length === 0 && !isAdding ? 'action-slot-empty' : ''}`}>
      {actions.map((action, index) => (
        <details className="action-note" key={action.id ?? index}>
          <summary><span>ACTION</span><em>{action.text}</em></summary>
          {!readOnly && editingIndex === index ? (
            <div className="action-form">
              <textarea rows={3} autoFocus value={editDraft} onChange={(event) => setEditDraft(event.target.value)} />
              <div>
                <button type="button" onClick={() => setEditingIndex(null)}>Cancel</button>
                <button
                  type="button"
                  disabled={!editDraft.trim()}
                  onClick={() => {
                    void onChange(actions.map((item, i) => i === index ? { ...item, text: editDraft.trim() } : item))
                    setEditingIndex(null)
                  }}
                >Save</button>
              </div>
            </div>
          ) : (
            <div className="action-note-body">
              <p>{action.text}</p>
              {!readOnly && <div>
                <button type="button" onClick={() => { setEditDraft(action.text); setEditingIndex(index) }}>Edit</button>
                <button type="button" onClick={() => void onChange(actions.filter((_, i) => i !== index))}>Remove</button>
              </div>}
            </div>
          )}
        </details>
      ))}
      {!readOnly && (isAdding ? (
        <div className="action-form">
          <textarea
            rows={3}
            autoFocus
            value={draft}
            placeholder="Describe the action (e.g. Becky glances at her phone)…"
            onChange={(event) => setDraft(event.target.value)}
          />
          <div>
            <button type="button" onClick={() => { setIsAdding(false); setDraft('') }}>Cancel</button>
            <button
              type="button"
              disabled={!draft.trim()}
              onClick={() => {
                void onChange([...actions, { afterCueId: anchorId, text: draft.trim() }])
                setIsAdding(false)
                setDraft('')
              }}
            >Save action</button>
          </div>
        </div>
      ) : (
        <button type="button" className="action-add-button" onClick={() => setIsAdding(true)}>
          <i /><span>+ Action</span><i />
        </button>
      ))}
    </div>
  )
}

export function TimelineView({
  scenes,
  allScenes,
  runtimeSeconds,
  runtimeLabel,
  emptyMessage,
  speakers,
  characters,
  onUpdateSceneVoice,
  busyVoiceScenes,
  sceneVoiceError,
  onEditDialogue,
  onDeleteDialogue,
  onReorderDialogue,
  onCreateOverlapGroup,
  onEditOverlapGroup,
  onUngroupOverlapGroup,
  onSaveActions,
  onAskAi,
  readOnly = false,
}: {
  scenes: SceneView[]
  allScenes: SceneView[]
  runtimeSeconds: number
  runtimeLabel: string
  emptyMessage?: string
  speakers: string[]
  characters: CharacterRecord[]
  onUpdateSceneVoice: (scene: SceneView, voice: string | CharacterRecord, remove?: boolean) => Promise<boolean>
  busyVoiceScenes: string[]
  sceneVoiceError: string
  onEditDialogue: (scene: SceneView, cue?: DialogueCueRecord) => void
  onDeleteDialogue: (scene: SceneView, cue: DialogueCueRecord) => void
  onReorderDialogue: (scene: SceneView, sourceCueId: string, targetCueId: string, insertAfter: boolean) => void
  onCreateOverlapGroup: (scene: SceneView, sourceCueId: string, targetCueId: string) => void
  onEditOverlapGroup: (scene: SceneView, groupId: string) => void
  onUngroupOverlapGroup: (scene: SceneView, groupId: string) => void
  onSaveActions: (scene: SceneView, actions: SceneAction[]) => void | Promise<void>
  onAskAi?: (sceneId: string) => void
  readOnly?: boolean
}) {
  const selectedId = useWorkspaceStore((state) => state.selectedId)
  const onSelect = useWorkspaceStore((state) => state.toggleSelectedId)
  const activeSpeaker = useWorkspaceStore((state) => state.activeSpeaker)
  const onSpeakerChange = useWorkspaceStore((state) => state.setActiveSpeaker)
  const [draggedCueId, setDraggedCueId] = useState('')
  const [draggedSpeaker, setDraggedSpeaker] = useState('')
  const draggedSpeakerRef = useRef('')
  const [voiceDropScene, setVoiceDropScene] = useState('')
  const [dropTarget, setDropTarget] = useState<{ cueId: string; placement: 'before' | 'after' | 'group' } | null>(null)
  const activeCues = allScenes.flatMap((scene) => scene.dialogueCues.filter((cue) => cue.speaker === activeSpeaker))
  const activeCharacterIds = new Set(activeCues.flatMap((cue) => cue.characterId ? [cue.characterId] : []))
  if (activeCues.length === 0 || activeCues.some((cue) => !cue.characterId)) {
    for (const character of characters) {
      if (speakerMatchesCharacter(activeSpeaker, character)) activeCharacterIds.add(character.id)
    }
  }
  const visibleScenes = scenes.filter(
    (scene) =>
      activeSpeaker === 'ALL' || Boolean(draggedSpeaker) ||
      scene.dialogueCues.some((cue) => cue.speaker === activeSpeaker) ||
      scene.characterIds?.some((id) => activeCharacterIds.has(id)),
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
            <span className="timeline-eyebrow">{runtimeLabel}</span>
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
                    aria-pressed={scene.id === selectedId}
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
              className={`speaker-filter ${activeSpeaker === speaker ? 'speaker-filter-active' : ''} ${draggedSpeaker === speaker ? 'speaker-filter-dragging' : ''}`}
              key={speaker}
              aria-pressed={activeSpeaker === speaker}
              onClick={() => onSpeakerChange(activeSpeaker === speaker ? 'ALL' : speaker)}
              draggable={!readOnly}
              title={readOnly ? `Filter by ${speaker}` : `Drag ${speaker} to a scene, or click to filter`}
              onDragStart={(event) => {
                if (readOnly) { event.preventDefault(); return }
                event.dataTransfer.effectAllowed = 'copy'
                event.dataTransfer.setData('application/x-storyboard-voice', speaker)
                const bounds = event.currentTarget.getBoundingClientRect()
                event.dataTransfer.setDragImage(event.currentTarget, event.clientX - bounds.left, event.clientY - bounds.top)
                draggedSpeakerRef.current = speaker
                setDraggedSpeaker(speaker)
              }}
              onDragEnd={() => { draggedSpeakerRef.current = ''; setDraggedSpeaker(''); setVoiceDropScene('') }}
            >
              <span className={`speaker-dot ${actorClass(speaker)}`} />
              {speaker}
            </button>
          ))}
        </div>
      </section>
      {sceneVoiceError && <p className="scene-voice-error" role="alert">{sceneVoiceError}</p>}
      {!readOnly && <p className="dialogue-drag-hint">Drag a voice into a scene, or use its Add voice menu.</p>}
      {!readOnly && <p className="dialogue-drag-hint">Drop one dialogue bubble on another to group an overlapping argument. Drop between bubbles to reorder.</p>}

      <section className="timeline-list" aria-label="Chronological scene dialogue">
        {visibleScenes.map((scene) => {
          const range = { start: scene.startSeconds, end: scene.startSeconds + scene.durationSeconds }
          const orderedSceneCues = [...scene.dialogueCues].sort((left, right) => left.position - right.position)
          const cues = orderedSceneCues
            .filter((cue) => activeSpeaker === 'ALL' || cue.speaker === activeSpeaker)
          const runs: Array<{ groupId: string | null; cues: DialogueCueRecord[] }> = []
          for (const cue of cues) {
            const groupId = activeSpeaker === 'ALL' ? cue.overlapGroupId : null
            const lastRun = runs[runs.length - 1]
            if (groupId && lastRun?.groupId === groupId) lastRun.cues.push(cue)
            else runs.push({ groupId, cues: [cue] })
          }
          const cueIds = new Set(orderedSceneCues.map((cue) => cue.id))
          const lastCueId = orderedSceneCues[orderedSceneCues.length - 1]?.id ?? null
          const sceneActions = scene.actions ?? []
          const sceneCharacters = characters.filter((character) =>
            scene.characterIds?.includes(character.id) || characterHasDialogue(scene, character),
          )
          const unmatchedSpeakers = [...new Set(scene.dialogueCues
            .filter((cue) => !sceneCharacters.some((character) => characterMatchesCue(character, cue)))
            .map((cue) => cue.speaker))]
          const isSavingVoices = busyVoiceScenes.includes(scene.id)
          const anchorOf = (action: SceneAction) =>
            action.afterCueId && !cueIds.has(action.afterCueId) ? lastCueId : action.afterCueId
          const renderActionSlot = (anchorId: string | null) => {
            const inSlot = (action: SceneAction) => anchorOf(action) === anchorId
            return (
              <ActionSlot
                key={`action-slot-${anchorId ?? 'start'}`}
                anchorId={anchorId}
                actions={sceneActions.filter(inSlot)}
                onChange={(next) => onSaveActions(scene, [...sceneActions.filter((action) => !inSlot(action)), ...next])}
                readOnly={readOnly}
              />
            )
          }
          const renderCueMessage = (cue: DialogueCueRecord, previousCue?: DialogueCueRecord) => (
            <div
              className={[
                'conversation-message',
                actorClass(cue.speaker),
                draggedCueId === cue.id ? 'conversation-message-dragging' : '',
                dropTarget?.cueId === cue.id ? `conversation-message-drop-${dropTarget.placement}` : '',
              ].filter(Boolean).join(' ')}
              key={cue.id}
              data-cue-id={cue.id}
              data-overlap-group-id={cue.overlapGroupId ?? ''}
              draggable={!readOnly && activeSpeaker === 'ALL' && !cue.overlapGroupId}
              title={readOnly ? undefined : cue.overlapGroupId
                ? 'Drop another dialogue here to add it to this argument'
                : activeSpeaker === 'ALL' ? 'Drop another dialogue on this bubble to group it; drop between bubbles to reorder' : undefined}
              onDragStart={(event) => {
                if (readOnly || cue.overlapGroupId) {
                  event.preventDefault()
                  return
                }
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', cue.id)
                setDraggedCueId(cue.id)
              }}
              onDragOver={(event) => {
                if (readOnly || !draggedCueId || draggedCueId === cue.id) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDropTarget({
                  cueId: cue.id,
                  placement: 'group',
                })
              }}
              onDrop={(event) => {
                if (readOnly || !draggedCueId) return
                event.preventDefault()
                event.stopPropagation()
                const sourceCueId = event.dataTransfer.getData('text/plain')
                if (sourceCueId && sourceCueId !== cue.id) {
                  onCreateOverlapGroup(scene, sourceCueId, cue.id)
                }
                setDraggedCueId('')
                setDropTarget(null)
              }}
              onDragEnd={() => {
                setDraggedCueId('')
                setDropTarget(null)
              }}
            >
              <div className={`dialogue-avatar ${actorClass(cue.speaker)}`}>{cue.speaker.slice(0, 1)}</div>
              <div className={`dialogue-bubble ${actorClass(cue.speaker)} ${previousCue ? 'dialogue-bubble-split' : ''}`}>
                {previousCue && (
                  <div className="dialogue-overlap-source">
                    <div className="dialogue-meta"><strong>{previousCue.speaker} · OVERLAP</strong></div>
                    <p>
                      {previousCue.line.slice(0, cue.overlapStart ?? 0)}
                      {(cue.overlapStart ?? 0) < previousCue.line.length && <span className="dialogue-overlap-ellipsis">…</span>}
                    </p>
                  </div>
                )}
                <div className={previousCue ? 'dialogue-overlap-current' : ''}>
                  <div className="dialogue-meta">
                    <strong>{cue.speaker}</strong>
                    {cue.extension && <span className="dialogue-extension">({cue.extension})</span>}
                  </div>
                  {cue.delivery && (readOnly ? <span className="dialogue-parenthetical">({cue.delivery})</span> : (
                    <button
                      type="button"
                      className="dialogue-parenthetical"
                      title="Edit parenthetical"
                      onClick={() => onEditDialogue(scene, cue)}
                    >
                      ({cue.delivery})
                    </button>
                  ))}
                  <p>{cue.line}</p>
                  {cue.audioUrl && (
                    <audio controls preload="none" src={cue.audioUrl} aria-label={`Audio sample for ${cue.speaker}`}>
                      Audio playback is not supported.
                    </audio>
                  )}
                  {!readOnly && activeSpeaker === 'ALL' && (
                    <div className="dialogue-actions">
                      <button onClick={() => onEditDialogue(scene, cue)}>Edit</button>
                      <button onClick={() => onDeleteDialogue(scene, cue)}>Remove</button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )

          return (
            <article
              className={`timeline-scene ${scene.id === selectedId ? 'timeline-scene-selected' : ''} ${voiceDropScene === scene.id ? 'timeline-scene-voice-drop' : ''}`}
              id={`timeline-scene-${scene.id}`}
              key={scene.id}
              onDragOver={(event) => {
                if (readOnly || !draggedSpeakerRef.current || isSavingVoices) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'copy'
                setVoiceDropScene(scene.id)
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setVoiceDropScene('')
              }}
              onDrop={(event) => {
                if (readOnly || !draggedSpeakerRef.current) return
                event.preventDefault()
                event.stopPropagation()
                const speaker = event.dataTransfer.getData('application/x-storyboard-voice')
                if (speaker && !isSavingVoices) void onUpdateSceneVoice(scene, speaker)
                draggedSpeakerRef.current = ''
                setDraggedSpeaker('')
                setVoiceDropScene('')
              }}
            >
              <div className="timeline-time-rail">
                <span>{formatTime(range.start)}</span>
                <i />
                <span>{formatTime(range.end)}</span>
              </div>
              <button className="timeline-scene-image" onClick={() => onSelect(scene.id)} aria-label={`Select ${scene.title}`} aria-pressed={scene.id === selectedId}>
                <Photo src={scene.imageUrl} alt={`Visual reference for ${scene.title}`} />
                <span>{String(scene.position + 1).padStart(2, '0')}</span>
              </button>
              <div className="timeline-scene-body">
                <button className="timeline-scene-title" onClick={() => onSelect(scene.id)} aria-pressed={scene.id === selectedId}>
                  <span>{scene.act} · {formatTime(range.start)}</span>
                  <strong>{scene.title}</strong>
                  <small>{scene.location}</small>
                </button>
                <div className="scene-voices" aria-label={`Voices in ${scene.title}`}>
                  <span className="scene-voices-label">VOICES</span>
                  {sceneCharacters.map((character) => (
                    <span className="scene-voice-tag" key={character.id}>
                      <span className={`speaker-dot ${actorClass(character.name)}`} />
                      {character.name}
                      {!readOnly && !characterHasDialogue(scene, character) && (
                        <button
                          type="button"
                          aria-label={`Remove ${character.name} from ${scene.title}`}
                          disabled={isSavingVoices}
                          onClick={() => void onUpdateSceneVoice(scene, character, true)}
                        >×</button>
                      )}
                    </span>
                  ))}
                  {unmatchedSpeakers.map((speaker) => (
                    <span className="scene-voice-tag" key={speaker}>
                      <span className={`speaker-dot ${actorClass(speaker)}`} />{speaker}
                    </span>
                  ))}
                  {!readOnly && <select
                    aria-label={`Add voice to ${scene.title}`}
                    value=""
                    disabled={isSavingVoices || speakers.length === 0}
                    onChange={(event) => { if (event.target.value) void onUpdateSceneVoice(scene, event.target.value) }}
                  >
                    <option value="">+ Add voice</option>
                    {speakers.map((speaker) => <option value={speaker} key={speaker}>{speaker}</option>)}
                  </select>}
                  {onAskAi && (
                    <button type="button" className="scene-ai-button" aria-label={`Ask the writing assistant about ${scene.title}`} onClick={() => onAskAi(scene.id)}>
                      <Icon name="spark" size={13} /> Ask AI
                    </button>
                  )}
                </div>
                {cues.length > 0 ? (
                  <div
                    className="conversation-stack"
                    onDragOver={(event) => {
                      const hoveredMessage = event.target instanceof Element
                        ? event.target.closest('.conversation-message')
                        : null
                      if (readOnly || !draggedCueId || hoveredMessage) return
                      event.preventDefault()
                      event.dataTransfer.dropEffect = 'move'
                      const candidates = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('.conversation-message'))
                      const nearest = candidates.reduce<{ element: HTMLElement; distance: number } | null>((best, element) => {
                        const bounds = element.getBoundingClientRect()
                        const distance = event.clientY < bounds.top
                          ? bounds.top - event.clientY
                          : event.clientY > bounds.bottom
                            ? event.clientY - bounds.bottom
                            : 0
                        return !best || distance < best.distance ? { element, distance } : best
                      }, null)
                      if (nearest && !nearest.element.dataset.overlapGroupId) {
                        const bounds = nearest.element.getBoundingClientRect()
                        setDropTarget({
                          cueId: nearest.element.dataset.cueId ?? '',
                          placement: event.clientY >= bounds.top + bounds.height / 2 ? 'after' : 'before',
                        })
                      } else {
                        setDropTarget(null)
                      }
                    }}
                    onDrop={(event) => {
                      if (readOnly || !draggedCueId) return
                      const hoveredMessage = event.target instanceof Element
                        ? event.target.closest('.conversation-message')
                        : null
                      if (hoveredMessage) return
                      event.preventDefault()
                      event.stopPropagation()
                      const sourceCueId = event.dataTransfer.getData('text/plain')
                      const candidates = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('.conversation-message'))
                      const nearest = candidates.reduce<{ element: HTMLElement; distance: number } | null>((best, element) => {
                        const bounds = element.getBoundingClientRect()
                        const distance = event.clientY < bounds.top
                          ? bounds.top - event.clientY
                          : event.clientY > bounds.bottom
                            ? event.clientY - bounds.bottom
                            : 0
                        return !best || distance < best.distance ? { element, distance } : best
                      }, null)
                      const targetCueId = nearest?.element.dataset.cueId
                      if (sourceCueId && targetCueId && sourceCueId !== targetCueId && nearest) {
                        const bounds = nearest.element.getBoundingClientRect()
                        onReorderDialogue(
                          scene,
                          sourceCueId,
                          targetCueId,
                          event.clientY >= bounds.top + bounds.height / 2,
                        )
                      }
                      setDraggedCueId('')
                      setDropTarget(null)
                    }}
                  >
                    {activeSpeaker === 'ALL' && renderActionSlot(null)}
                    {runs.map((run) => {
                      const slot = activeSpeaker === 'ALL' ? renderActionSlot(run.cues[run.cues.length - 1].id) : null
                      if (run.groupId && run.cues.length > 1) {
                        const groupId = run.groupId
                        return (
                          <Fragment key={groupId}>
                          <section
                            className="argument-group"
                            role="group"
                            aria-label={`Overlapping argument: ${run.cues.map((cue) => cue.speaker).join(', ')}`}
                          >
                            <div className="argument-group-heading">
                              <div>
                                <span>OVERLAPPING ARGUMENT</span>
                                <strong>{run.cues.map((cue) => cue.speaker).join(' · ')}</strong>
                              </div>
                              {!readOnly && activeSpeaker === 'ALL' && (
                                <div className="argument-group-actions">
                                  <button onClick={() => onEditOverlapGroup(scene, groupId)}>Adjust cut-ins</button>
                                  <button onClick={() => onUngroupOverlapGroup(scene, groupId)}>Ungroup</button>
                                </div>
                              )}
                            </div>
                            <div className="argument-group-lines">
                              {run.cues.map((cue, index) => renderCueMessage(cue, index > 0 ? run.cues[index - 1] : undefined))}
                            </div>
                          </section>
                          {slot}
                          </Fragment>
                        )
                      }
                      return <Fragment key={run.cues[0].id}>{run.cues.map((cue) => renderCueMessage(cue))}{slot}</Fragment>
                    })}
                  </div>
                ) : (
                  <>
                    <p className="no-dialogue">
                      {activeSpeaker === 'ALL'
                        ? 'No scripted dialogue in this scene.'
                        : `No dialogue for ${activeSpeaker} in this scene.`}
                    </p>
                    {activeSpeaker === 'ALL' && renderActionSlot(null)}
                  </>
                )}
                {!readOnly && activeSpeaker === 'ALL' && (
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
            {emptyMessage ?? (scenes.length === 0
              ? 'No scenes match the current search.'
              : `No dialogue cues found for ${activeSpeaker} in this selection.`)}
          </div>
        )}
      </section>
    </div>
  )
}

