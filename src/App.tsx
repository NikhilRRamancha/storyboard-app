import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type SetStateAction } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import './App.css'
import { formatTime } from './data/timeline'
import { apiRequest } from './lib/api'
import { authClient } from './lib/auth-client'
import { characterKeys, hasImportedResult, importJobsKey, scriptKeys, useAiSettings, useCharacters, useImportJobs, useScript, useScripts, useWardrobe } from './hooks/queries'
import { getSceneCharacters } from './lib/sceneCharacters'
import { useWorkspaceStore } from './stores/workspace'
import { useAiStore } from './stores/ai'
import { ArgumentOverlapModal } from './components/ArgumentOverlapModal'
import { CharacterBoardModal, CharacterListPage } from './components/CharacterBoardModal'
import { getSceneWardrobeIds, WardrobePage } from './components/WardrobeViews'
import { DialogueCueModal } from './components/DialogueCueModal'
import { AssistantPanel } from './components/AssistantPanel'
import { SettingsPage, isSettingsTab, type SettingsTab } from './components/SettingsPage'
import type { ActRecord, CharacterRecord, DialogueCueRecord, EpisodeRecord, ProjectType, SceneAction, SceneElement, SceneRecord, SceneView, ScriptRecord, ScriptSummary } from './types/script'
import { parseScreenplay, type ParsedScene } from './lib/screenplay'
import { maxAiScriptScenes, parseAiScript } from './lib/ai-script-parse'
import type { ImportJob } from '../shared/import-jobs'
import { getAssistantScreen } from '../shared/assistant-context'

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
  | 'users'

const EMPTY_ACTS: ActRecord[] = []
const EMPTY_IMPORT_JOBS: ImportJob[] = []
const EMPTY_CHARACTERS: CharacterRecord[] = []

type ProjectRoute = {
  projectId: string
  episodeId: string
  page: 'storyboard' | 'characters' | 'profile' | 'settings'
  settingsTab?: SettingsTab
}

function parseProjectRoute(pathname: string): ProjectRoute {
  const [firstSegment = '', secondSegment = '', thirdSegment = ''] = pathname.split('/').filter(Boolean)
  if (firstSegment === 'profile' && !secondSegment) {
    return { projectId: '', episodeId: '', page: 'profile' }
  }
  if (firstSegment === 'settings' && (!secondSegment || isSettingsTab(secondSegment)) && !thirdSegment) {
    return { projectId: '', episodeId: '', page: 'settings', settingsTab: isSettingsTab(secondSegment) ? secondSegment : 'general' }
  }
  const page = secondSegment === 'characters' || thirdSegment === 'characters' ? 'characters' : 'storyboard'
  const episodeId = secondSegment && secondSegment !== 'characters' ? secondSegment : ''
  return { projectId: firstSegment, episodeId, page }
}

function projectPath(projectId: string, episodeId?: string) {
  return `/${encodeURIComponent(projectId)}${episodeId ? `/${encodeURIComponent(episodeId)}` : ''}`
}

function characterBoardPath(projectId: string, episodeId?: string) {
  return `${projectPath(projectId, episodeId)}/characters`
}

function toRomanNumeral(number: number) {
  if (!Number.isInteger(number) || number < 1) throw new RangeError('Roman numerals require a positive integer.')
  const numerals: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ]
  let remainder = number
  let result = ''
  for (const [value, numeral] of numerals) {
    while (remainder >= value) {
      result += numeral
      remainder -= value
    }
  }
  return result
}

function nextSceneTitle(act: ActRecord) {
  const nextPosition = Math.max(-1, ...act.scenes.map((scene) => scene.position)) + 1
  return `Scene ${String(nextPosition + 1).padStart(2, '0')}`
}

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
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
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

function ActionSlot({
  actions,
  anchorId,
  onChange,
}: {
  actions: SceneAction[]
  anchorId: string | null
  onChange: (next: SceneAction[]) => void | Promise<void>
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
          {editingIndex === index ? (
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
              <div>
                <button type="button" onClick={() => { setEditDraft(action.text); setEditingIndex(index) }}>Edit</button>
                <button type="button" onClick={() => void onChange(actions.filter((_, i) => i !== index))}>Remove</button>
              </div>
            </div>
          )}
        </details>
      ))}
      {isAdding ? (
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
      )}
    </div>
  )
}

function TimelineView({
  scenes,
  allScenes,
  runtimeSeconds,
  runtimeLabel,
  emptyMessage,
  speakers,
  onEditDialogue,
  onDeleteDialogue,
  onReorderDialogue,
  onCreateOverlapGroup,
  onEditOverlapGroup,
  onUngroupOverlapGroup,
  onSaveActions,
}: {
  scenes: SceneView[]
  allScenes: SceneView[]
  runtimeSeconds: number
  runtimeLabel: string
  emptyMessage?: string
  speakers: string[]
  onEditDialogue: (scene: SceneView, cue?: DialogueCueRecord) => void
  onDeleteDialogue: (scene: SceneView, cue: DialogueCueRecord) => void
  onReorderDialogue: (scene: SceneView, sourceCueId: string, targetCueId: string, insertAfter: boolean) => void
  onCreateOverlapGroup: (scene: SceneView, sourceCueId: string, targetCueId: string) => void
  onEditOverlapGroup: (scene: SceneView, groupId: string) => void
  onUngroupOverlapGroup: (scene: SceneView, groupId: string) => void
  onSaveActions: (scene: SceneView, actions: SceneAction[]) => void | Promise<void>
}) {
  const selectedId = useWorkspaceStore((state) => state.selectedId)
  const onSelect = useWorkspaceStore((state) => state.toggleSelectedId)
  const activeSpeaker = useWorkspaceStore((state) => state.activeSpeaker)
  const onSpeakerChange = useWorkspaceStore((state) => state.setActiveSpeaker)
  const [draggedCueId, setDraggedCueId] = useState('')
  const [dropTarget, setDropTarget] = useState<{ cueId: string; placement: 'before' | 'after' | 'group' } | null>(null)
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
      <p className="dialogue-drag-hint">Drop one dialogue bubble on another to group an overlapping argument. Drop between bubbles to reorder.</p>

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
              draggable={activeSpeaker === 'ALL' && !cue.overlapGroupId}
              title={cue.overlapGroupId
                ? 'Drop another dialogue here to add it to this argument'
                : activeSpeaker === 'ALL' ? 'Drop another dialogue on this bubble to group it; drop between bubbles to reorder' : undefined}
              onDragStart={(event) => {
                if (cue.overlapGroupId) {
                  event.preventDefault()
                  return
                }
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', cue.id)
                setDraggedCueId(cue.id)
              }}
              onDragOver={(event) => {
                if (!draggedCueId || draggedCueId === cue.id) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDropTarget({
                  cueId: cue.id,
                  placement: 'group',
                })
              }}
              onDrop={(event) => {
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
                  {cue.delivery && (
                    <button
                      type="button"
                      className="dialogue-parenthetical"
                      title="Edit parenthetical"
                      onClick={() => onEditDialogue(scene, cue)}
                    >
                      ({cue.delivery})
                    </button>
                  )}
                  <p>{cue.line}</p>
                  {cue.audioUrl && (
                    <audio controls preload="none" src={cue.audioUrl} aria-label={`Audio sample for ${cue.speaker}`}>
                      Audio playback is not supported.
                    </audio>
                  )}
                  {activeSpeaker === 'ALL' && (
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
              className={`timeline-scene ${scene.id === selectedId ? 'timeline-scene-selected' : ''}`}
              id={`timeline-scene-${scene.id}`}
              key={scene.id}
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
                {cues.length > 0 ? (
                  <div
                    className="conversation-stack"
                    onDragOver={(event) => {
                      const hoveredMessage = event.target instanceof Element
                        ? event.target.closest('.conversation-message')
                        : null
                      if (!draggedCueId || hoveredMessage) return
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
                              {activeSpeaker === 'ALL' && (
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
            {emptyMessage ?? (scenes.length === 0
              ? 'No scenes match the current search.'
              : `No dialogue cues found for ${activeSpeaker} in this selection.`)}
          </div>
        )}
      </section>
    </div>
  )
}

function ImportJobCard({ job, onRetry, onDismiss, onOpen }: {
  job: ImportJob
  onRetry: (job: ImportJob, withoutAi?: boolean) => void
  onDismiss: (job: ImportJob) => void
  onOpen: (job: ImportJob) => void
}) {
  const title = job.targetScriptId ? job.episodeSubtitle : job.projectTitle
  return (
    <article className="project-list-card">
      <div className="project-list-item import-job-card">
        <span className="project-list-topline"><span>{job.targetScriptId ? 'EPISODE' : job.projectType.toUpperCase()}</span><span>IMPORT</span></span>
        <strong>{title}</strong>
        <span className="project-list-logline" role="status">
          {job.status === 'queued' ? 'Queued — waiting for the local import worker.'
            : job.status === 'running' ? `Import in progress: ${job.completedScenes} of ${job.totalScenes} scenes. Pauses if the local worker stops.`
              : job.status === 'failed' ? `Import failed: ${job.error}` : 'Import complete.'}
        </span>
        <div className="import-job-actions">
          {job.status === 'failed' && <button className="button button-outline" onClick={() => onRetry(job)}>Retry</button>}
          {job.status === 'failed' && <button className="button button-outline" onClick={() => onRetry(job, true)}>Retry without AI</button>}
          {job.status === 'completed' && job.resultScriptId && <button className="button button-outline" onClick={() => onOpen(job)}>Open</button>}
          {job.status !== 'running' && <button className="button button-outline" onClick={() => onDismiss(job)}>{job.status === 'queued' ? 'Cancel import' : 'Dismiss'}</button>}
        </div>
      </div>
    </article>
  )
}

function App({ user }: { user: { name: string; email: string } }) {
  const [route, setRoute] = useState(() => parseProjectRoute(window.location.pathname))
  const routeRef = useRef(route)
  const pendingPatches = useRef(new Map<string, Partial<SceneRecord>>())
  const pendingScriptPatches = useRef(new Map<string, Partial<Pick<ScriptRecord, 'title' | 'logline' | 'runtimeSeconds'>>>())
  const savingScriptPatches = useRef(new Map<string, Partial<Pick<ScriptRecord, 'title' | 'logline' | 'runtimeSeconds'>>>())
  const queryClient = useQueryClient()
  const scriptsQuery = useScripts(!route.projectId)
  const importJobsQuery = useImportJobs()
  const importJobs = importJobsQuery.data ?? EMPTY_IMPORT_JOBS
  const seenCompletedImports = useRef(new Set<string>())
  useEffect(() => {
    for (const job of importJobs) {
      if (job.status !== 'completed' || seenCompletedImports.current.has(job.id)) continue
      seenCompletedImports.current.add(job.id)
      void queryClient.invalidateQueries({ queryKey: scriptKeys.all })
      if (job.resultScriptId) {
        void queryClient.invalidateQueries({ queryKey: scriptKeys.details(job.resultScriptId) })
        void queryClient.invalidateQueries({ queryKey: characterKeys.project(job.resultScriptId) })
      }
    }
  }, [importJobs, queryClient])
  const { data: aiSettings } = useAiSettings()
  const scriptQuery = useScript(route.projectId, route.episodeId, () => {
    const saving = savingScriptPatches.current.get(route.projectId)
    const pending = pendingScriptPatches.current.get(route.projectId)
    return saving || pending ? { ...saving, ...pending } : undefined
  })
  const charactersQuery = useCharacters(route.projectId, route.episodeId)
  const wardrobeData = useWardrobe(route.projectId).data
  const scripts = scriptsQuery.data ?? []
  const script = scriptQuery.data ?? null
  const characters = charactersQuery.data ?? EMPTY_CHARACTERS
  const setScripts = (update: SetStateAction<ScriptSummary[]>) => {
    queryClient.setQueryData<ScriptSummary[]>(scriptKeys.all, (current = []) =>
      typeof update === 'function' ? update(current) : update)
  }
  const setScript = (update: SetStateAction<ScriptRecord | null>) => {
    queryClient.setQueryData<ScriptRecord>(scriptKeys.detail(route.projectId, route.episodeId), (current) => {
      const next = typeof update === 'function' ? update(current ?? null) : update
      return next ?? undefined
    })
  }
  const [showCreateProject, setShowCreateProject] = useState(false)
  const [showCreateEpisode, setShowCreateEpisode] = useState(false)
  const [showCreateScene, setShowCreateScene] = useState(false)
  const [showCharacterBoard, setShowCharacterBoard] = useState(false)
  const [characterBoardSceneId, setCharacterBoardSceneId] = useState('')
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  const [dialogueEditor, setDialogueEditor] = useState<{ sceneId: string; cueId?: string } | null>(null)
  const [argumentOverlapEditor, setArgumentOverlapEditor] = useState<{
    sceneId: string
    cueIds: string[]
    cueOrder: string[]
    groupId?: string
  } | null>(null)
  const [newProjectTitle, setNewProjectTitle] = useState('')
  const [newEpisodeSubtitle, setNewEpisodeSubtitle] = useState('')
  const [newSceneTitle, setNewSceneTitle] = useState('')
  const [newSceneActId, setNewSceneActId] = useState('')
  const [newProjectType, setNewProjectType] = useState<ProjectType>('movie')
  const [isCreatingProject, setIsCreatingProject] = useState(false)
  const [isCreatingEpisode, setIsCreatingEpisode] = useState(false)
  const [isCreatingScene, setIsCreatingScene] = useState(false)
  const [createProjectError, setCreateProjectError] = useState('')
  const [createEpisodeError, setCreateEpisodeError] = useState('')
  const [createSceneError, setCreateSceneError] = useState('')
  const selectedId = useWorkspaceStore((state) => state.selectedId)
  const setSelectedId = useWorkspaceStore((state) => state.setSelectedId)
  const toggleSelectedId = useWorkspaceStore((state) => state.toggleSelectedId)
  const [activeAct, setActiveAct] = useState('ALL SCENES')
  const [search, setSearch] = useState('')
  const [newProp, setNewProp] = useState('')
  const [newElementText, setNewElementText] = useState('')
  const [newElementType, setNewElementType] = useState<SceneElement['type']>('subheader')
  const [showImport, setShowImport] = useState(false)
  const [showAssistant, setShowAssistant] = useState(false)
  const [importText, setImportText] = useState('')
  const [importFileName, setImportFileName] = useState('')
  const [isReadingImport, setIsReadingImport] = useState(false)
  const importRequestId = useRef(0)
  const aiParseController = useRef<AbortController | null>(null)
  const [isImporting, setIsImporting] = useState(false)
  const [importTitle, setImportTitle] = useState('')
  const [importType, setImportType] = useState<ProjectType>('movie')
  const [importSubtitle, setImportSubtitle] = useState('')
  const [importError, setImportError] = useState('')
  const [aiScenes, setAiScenes] = useState<ParsedScene[] | null>(null)
  const [aiParseFailed, setAiParseFailed] = useState(false)
  const [isAiParsing, setIsAiParsing] = useState(false)
  const [aiParseProgress, setAiParseProgress] = useState<{ completed: number; total: number } | null>(null)
  const localPreview = useMemo<ParsedScene[]>(() => (showImport ? parseScreenplay(importText) : []), [showImport, importText])
  const importPreview = aiScenes ?? localPreview
  const importCharacterCount = new Set(importPreview.flatMap((scene) =>
    [...scene.cues.map((cue) => cue.speaker), ...(scene.characters ?? [])].map((name) => name.toLowerCase()),
  )).size
  const changeImportText = (value: string) => {
    setImportText(value)
    setAiScenes(null)
  }
  const [view, setView] = useState<'grid' | 'list' | 'timeline' | 'characters' | 'wardrobe'>(() => route.page === 'characters' ? 'characters' : 'grid')
  const isCharacterOrWardrobeView = view === 'characters' || view === 'wardrobe'
  const [statusMessage, setSaveMessage] = useState('')
  const [hasPendingChanges, setHasPendingChanges] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [actionError, setLoadError] = useState('')
  const [importCleanupError, setImportCleanupError] = useState('')
  const clearingCompletedImports = useRef(new Set<string>())
  useEffect(() => {
    for (const job of importJobs) {
      if (!hasImportedResult(job, scriptsQuery.data ?? [], scriptQuery.data ?? null) || clearingCompletedImports.current.has(job.id)) continue
      clearingCompletedImports.current.add(job.id)
      void apiRequest(`/api/import-jobs?id=${encodeURIComponent(job.id)}&completedOnly=true`, { method: 'DELETE' })
        .then(async () => {
          setImportCleanupError('')
          await queryClient.invalidateQueries({ queryKey: importJobsKey })
        })
        .catch((error: unknown) => {
          setImportCleanupError(`Could not clear completed import: ${error instanceof Error ? error.message : 'Please try again.'}`)
        })
        .finally(() => { clearingCompletedImports.current.delete(job.id) })
    }
  }, [importJobs, importJobsQuery.dataUpdatedAt, scriptsQuery.data, scriptQuery.data, queryClient])
  const loadError = actionError || scriptQuery.error?.message || scriptsQuery.error?.message || ''
  const isLoading = scriptsQuery.isPending || (Boolean(route.projectId) && scriptQuery.isPending)
  const saveMessage = statusMessage || (loadError ? 'Could not connect to database'
    : isLoading ? 'Connecting to script database…'
      : hasPendingChanges ? 'Unsaved changes'
        : script ? 'Loaded from database' : scripts.length === 0 ? 'Create a script to get started' : 'Loaded from database')
  const selectedScriptId = route.projectId
  const routeProjectType = scripts.find((item) => item.id === route.projectId)?.projectType
  const isDramaRoute = (script?.projectType ?? routeProjectType) === 'drama'
  const isDramaBoard = Boolean(route.projectId && isDramaRoute && !route.episodeId)
  const isCharacterBoardOpen = showCharacterBoard || (isDramaBoard && route.page === 'characters')
  const isStandalonePage = route.page === 'profile' || route.page === 'settings'
  const showProjects = (!route.projectId && !isStandalonePage) || (isDramaRoute && !route.episodeId)
  const visibleImportJobs = importJobs.filter((job) =>
    (isDramaBoard ? job.targetScriptId === route.projectId : !job.targetScriptId) && !hasImportedResult(job, scripts, script))

  const request = useCallback(async <T,>(path: string, init?: RequestInit) => {
    return apiRequest<T>(path, init)
  }, [])

  const navigateTo = (path: string) => {
    const nextRoute = parseProjectRoute(path)
    if (window.location.pathname !== path) window.history.pushState(null, '', path)
    const currentRoute = routeRef.current
    routeRef.current = nextRoute
    setRoute(nextRoute)
    setView(nextRoute.page === 'characters' ? 'characters' : 'grid')
    setIsProfileMenuOpen(false)
    if (currentRoute.projectId === nextRoute.projectId && currentRoute.episodeId === nextRoute.episodeId) return
    setSaveMessage('')
    setLoadError('')
    setShowCharacterBoard(false)
    setCharacterBoardSceneId('')
    setSelectedId('')
    setActiveAct('ALL SCENES')
    setSearch('')
  }

  const setStoryboardView = (nextView: 'grid' | 'list' | 'timeline') => {
    if (route.page === 'characters') {
      navigateTo(projectPath(route.projectId, route.episodeId || undefined))
    }
    setView(nextView)
  }

  useEffect(() => {
    const syncRoute = () => {
      const nextRoute = parseProjectRoute(window.location.pathname)
      const currentRoute = routeRef.current
      routeRef.current = nextRoute
      setRoute(nextRoute)
      setView(nextRoute.page === 'characters' ? 'characters' : 'grid')
      setIsProfileMenuOpen(false)
      if (currentRoute.projectId === nextRoute.projectId && currentRoute.episodeId === nextRoute.episodeId) return
      setSaveMessage('')
      setLoadError('')
      setShowCharacterBoard(false)
      setCharacterBoardSceneId('')
      setSelectedId('')
      setActiveAct('ALL SCENES')
      setSearch('')
    }
    window.addEventListener('popstate', syncRoute)
    return () => window.removeEventListener('popstate', syncRoute)
  }, [setSelectedId])

  const signOut = async () => {
    try {
      const result = await authClient.signOut()
      if (result.error) setSaveMessage(`Could not sign out: ${result.error.message}`)
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not sign out: ${error.message}` : 'Could not sign out.')
    }
  }

  useEffect(() => {
    if (!showCreateProject && !showCreateEpisode && !showCreateScene && !isCharacterBoardOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (showCreateProject && !isCreatingProject) setShowCreateProject(false)
      if (showCreateEpisode && !isCreatingEpisode) setShowCreateEpisode(false)
      if (showCreateScene && !isCreatingScene) setShowCreateScene(false)
      if (isCharacterBoardOpen) {
        setShowCharacterBoard(false)
        setCharacterBoardSceneId('')
        if (isDramaBoard && route.page === 'characters') {
          navigateTo(projectPath(route.projectId))
        }
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isCharacterBoardOpen, isCreatingEpisode, isCreatingProject, isCreatingScene, isDramaBoard, route.page, route.projectId, showCreateEpisode, showCreateProject, showCreateScene])

  useEffect(() => {
    if (!isProfileMenuOpen) return
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (profileMenuRef.current && event.target instanceof Node && !profileMenuRef.current.contains(event.target)) {
        setIsProfileMenuOpen(false)
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsProfileMenuOpen(false)
    }
    window.addEventListener('mousedown', closeOnOutsideClick)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('mousedown', closeOnOutsideClick)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [isProfileMenuOpen])

  const actRecords = script?.acts ?? EMPTY_ACTS
  const scenes = useMemo(
    () => actRecords
      .flatMap((act) => act.scenes.map((scene) => ({ ...scene, act: act.title })))
      .sort((left, right) => left.startSeconds - right.startSeconds || left.position - right.position),
    [actRecords],
  )
  const dialogueEditorScene = dialogueEditor
    ? scenes.find((scene) => scene.id === dialogueEditor.sceneId)
    : undefined
  const dialogueEditorCue = dialogueEditor && dialogueEditorScene
    ? dialogueEditorScene.dialogueCues.find((cue) => cue.id === dialogueEditor.cueId)
    : undefined
  const argumentOverlapEditorScene = argumentOverlapEditor
    ? scenes.find((scene) => scene.id === argumentOverlapEditor.sceneId)
    : undefined
  const argumentOverlapEditorCues = argumentOverlapEditor && argumentOverlapEditorScene
    ? argumentOverlapEditor.cueIds.flatMap((cueId) => {
      const cue = argumentOverlapEditorScene.dialogueCues.find((item) => item.id === cueId)
      return cue ? [cue] : []
    })
    : []
  const speakers = useMemo(
    () => Array.from(new Set(scenes.flatMap((scene) => scene.dialogueCues.map((cue) => cue.speaker)))),
    [scenes],
  )
  const selectedScene = scenes.find((scene) => scene.id === selectedId)
  const hasInspector = !showProjects && !isStandalonePage && !isCharacterOrWardrobeView && Boolean(selectedScene)
  const assistantScreen = getAssistantScreen({
    hasProject: Boolean(route.projectId),
    isDramaBoard,
    view,
    hasScene: Boolean(selectedScene),
  })
  const assistantScene = !isCharacterOrWardrobeView ? selectedScene : scenes.find((scene) => scene.id === selectedId)
  const aiContext = useAiStore((state) => state.context)
  useLayoutEffect(() => {
    useAiStore.getState().setContext(isStandalonePage ? null : {
      screen: assistantScreen,
      projectId: route.projectId,
      episodeId: route.episodeId,
      project: script,
      characters,
      scene: assistantScene ?? null,
    })
  }, [isStandalonePage, assistantScreen, route.projectId, route.episodeId, script, characters, assistantScene])
  const countScene = isCharacterOrWardrobeView ? scenes.find((scene) => scene.id === selectedId) : undefined
  const characterCount = countScene ? getSceneCharacters(countScene, characters).length : characters.length
  const wardrobeItemCount = countScene
    ? getSceneWardrobeIds(wardrobeData, countScene.id).size
    : wardrobeData?.items.length ?? 0
  const isDramaProject = script?.projectType === 'drama'
  const isDramaEpisodeView = isDramaRoute && Boolean(route.episodeId)
  const currentEpisode = script?.episodes.find((episode) => episode.id === route.episodeId)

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

  const saveSceneElements = async (sceneId: string, elements: SceneElement[]) => {
    try {
      const saved = await request<SceneElement[]>(`/api/scene-elements?sceneId=${encodeURIComponent(sceneId)}`, {
        method: 'PUT',
        body: JSON.stringify(elements.map(({ type, text }) => ({ type, text }))),
      })
      setScript((current) => current ? {
        ...current,
        acts: current.acts.map((act) => ({
          ...act,
          scenes: act.scenes.map((scene) => scene.id === sceneId ? { ...scene, elements: saved } : scene),
        })),
      } : current)
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not save elements: ${error.message}` : 'Could not save elements.')
    }
  }

  const saveSceneActions = async (scene: SceneView, actions: SceneAction[]) => {
    try {
      const saved = await request<SceneAction[]>(`/api/scene-actions?sceneId=${encodeURIComponent(scene.id)}`, {
        method: 'PUT',
        body: JSON.stringify(actions.map(({ afterCueId, text }) => ({ afterCueId, text }))),
      })
      setScript((current) => current ? {
        ...current,
        acts: current.acts.map((act) => ({
          ...act,
          scenes: act.scenes.map((item) => item.id === scene.id ? { ...item, actions: saved } : item),
        })),
      } : current)
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not save action: ${error.message}` : 'Could not save action.')
    }
  }

  const openImport = () => {
    setImportError('')
    setAiParseFailed(false)
    setImportTitle('')
    setImportType('movie')
    setImportSubtitle('')
    setShowImport(true)
  }

  const closeImport = () => {
    importRequestId.current += 1
    aiParseController.current?.abort()
    aiParseController.current = null
    setIsReadingImport(false)
    setIsAiParsing(false)
    setAiParseProgress(null)
    setShowImport(false)
  }

  const readImportFile = async (file: File) => {
    const requestId = ++importRequestId.current
    changeImportText('')
    setImportFileName('')
    setImportError('')
    setAiParseFailed(false)
    setIsReadingImport(true)
    try {
      let text: string
      if (/\.pdf$/i.test(file.name)) {
        if (file.size > 3 * 1024 * 1024) throw new Error('The PDF must be 3 MB or smaller.')
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onerror = () => reject(new Error('Could not read the PDF file.'))
          reader.onabort = () => reject(new Error('Reading the PDF file was cancelled.'))
          reader.onload = () => {
            if (typeof reader.result !== 'string' || !reader.result.includes(',')) {
              reject(new Error('Could not read the PDF file.'))
            } else {
              resolve(reader.result.slice(reader.result.indexOf(',') + 1))
            }
          }
          reader.readAsDataURL(file)
        })
        if (requestId !== importRequestId.current) return
        const result = await request<{ text: string }>('/api/script-pdf', {
          method: 'POST',
          body: JSON.stringify({ base64 }),
        })
        text = result.text
      } else if (/\.(fountain|txt|spmd)$/i.test(file.name)) {
        text = await file.text()
        if (!text.trim()) throw new Error('The selected file is empty.')
      } else {
        throw new Error('Choose a PDF, Fountain, TXT, or SPMD file.')
      }
      if (requestId !== importRequestId.current) return
      changeImportText(text)
      setImportFileName(file.name)
    } catch (error) {
      if (requestId === importRequestId.current) {
        setImportError(error instanceof Error ? `Could not read the file: ${error.message}` : 'Could not read the file.')
      }
    } finally {
      if (requestId === importRequestId.current) setIsReadingImport(false)
    }
  }

  const importScreenplay = async (useAi = true) => {
    if (importPreview.length === 0 || isImporting || aiParseController.current) return
    const needsEpisode = isDramaBoard || (!route.projectId && importType === 'drama')
    if (isDramaBoard ? !script : !importTitle.trim()) return
    if (needsEpisode && !importSubtitle.trim()) return
    setIsImporting(true)
    setImportError('')
    try {
      await request<ImportJob>('/api/import-jobs', {
        method: 'POST',
        body: JSON.stringify({
          ...(isDramaBoard && script ? { targetScriptId: script.id } : {}),
          projectTitle: isDramaBoard && script ? script.title : importTitle.trim(),
          projectType: isDramaBoard ? 'drama' : importType,
          episodeSubtitle: needsEpisode ? importSubtitle.trim() : '',
          sourceText: importText,
          useAi,
          ...(useAi && aiScenes ? { parsedScenes: aiScenes } : {}),
        }),
      })
      await queryClient.invalidateQueries({ queryKey: importJobsKey })
      closeImport()
      changeImportText('')
      setImportFileName('')
      setSaveMessage('Import queued')
    } catch (error) {
      if (useAi) setAiParseFailed(true)
      setImportError(`${error instanceof Error ? error.message : 'Could not queue the import.'}${useAi ? ' You can retry without AI; non-speaking characters will not be detected.' : ''}`)
    } finally {
      setIsImporting(false)
    }
  }

  const updateImportJob = async (job: ImportJob, method: 'PATCH' | 'DELETE', withoutAi = false) => {
    try {
      setLoadError('')
      await request(`/api/import-jobs?id=${encodeURIComponent(job.id)}`, {
        method, ...(method === 'PATCH' ? { body: JSON.stringify({ withoutAi }) } : {}),
      })
      if (method === 'DELETE') setImportCleanupError('')
      await queryClient.invalidateQueries({ queryKey: importJobsKey })
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not update the import job.')
    }
  }

  const parseWithAi = async (): Promise<ParsedScene[] | null> => {
    if (!importText.trim() || aiParseController.current) return null
    const requestId = ++importRequestId.current
    const controller = new AbortController()
    aiParseController.current = controller
    setIsAiParsing(true)
    setAiParseProgress(null)
    setImportError('')
    setAiParseFailed(false)
    try {
      const scenes = await parseAiScript(
        importText,
        async (text, signal) => {
          const result = await request<{ scenes: ParsedScene[] }>('/api/script-parse', {
            method: 'POST',
            body: JSON.stringify({ text }),
            signal,
          })
          return result.scenes
        },
        controller.signal,
        (completed, total) => setAiParseProgress({ completed, total }),
      )
      if (requestId !== importRequestId.current) return null
      setAiScenes(scenes)
      return scenes
    } catch (error) {
      if (requestId === importRequestId.current) {
        setAiScenes(null)
        setAiParseFailed(true)
        setImportError(`${error instanceof Error ? error.message : 'AI parsing failed.'} Retry, or import without AI; non-speaking characters will not be detected.`)
      }
      return null
    } finally {
      if (requestId === importRequestId.current) {
        aiParseController.current = null
        setIsAiParsing(false)
        setAiParseProgress(null)
      }
    }
  }

  const updateScene = (id: string, patch: Partial<Omit<SceneRecord, 'id' | 'actId' | 'dialogueCues' | 'elements' | 'actions'>>) => {
    if (!script) return
    const orderedScenes = script.acts
      .flatMap((act) => act.scenes.map((scene) => ({ act, scene })))
      .sort((left, right) => left.act.position - right.act.position
        || left.scene.position - right.scene.position)
    const sceneIndex = orderedScenes.findIndex(({ scene }) => scene.id === id)
    if (sceneIndex < 0) return

    const selectedScene = orderedScenes[sceneIndex].scene
    const endTimeChange = (patch.startSeconds ?? selectedScene.startSeconds)
      + (patch.durationSeconds ?? selectedScene.durationSeconds)
      - selectedScene.startSeconds
      - selectedScene.durationSeconds
    const updatedScenes = new Map<string, SceneRecord>()

    orderedScenes.forEach(({ scene }, index) => {
      if (index < sceneIndex) return
      const startSeconds = index > sceneIndex
        ? scene.startSeconds + endTimeChange
        : patch.startSeconds ?? scene.startSeconds
      const updatedScene = {
        ...scene,
        ...(scene.id === id ? patch : {}),
        startSeconds,
      }
      updatedScenes.set(scene.id, updatedScene)

      const changes = scene.id === id
        ? { ...pendingPatches.current.get(id), ...patch }
        : endTimeChange !== 0
          ? { ...pendingPatches.current.get(scene.id), startSeconds }
          : undefined
      if (changes) pendingPatches.current.set(scene.id, changes)
    })

    setScript((current) => current && ({
      ...current,
      acts: current.acts.map((act) => ({
        ...act,
        scenes: act.scenes.map((scene) => updatedScenes.get(scene.id) ?? scene),
      })),
    }))
    setHasPendingChanges(true)
    setSaveMessage('Unsaved changes')
  }

  const updateScript = (patch: Partial<Pick<ScriptRecord, 'title' | 'logline' | 'runtimeSeconds'>>) => {
    if (!script) return
    queryClient.setQueriesData<ScriptRecord>({ queryKey: scriptKeys.details(script.id) },
      (current) => current ? { ...current, ...patch } : current)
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
    if (sceneChanges.length === 0 && scriptChanges.length === 0) return

    savingScriptPatches.current = new Map(scriptChanges)
    pendingPatches.current.clear()
    pendingScriptPatches.current.clear()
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
      ])
      saved = true
    } catch (error) {
      for (const [id, changes] of sceneChanges) {
        pendingPatches.current.set(id, { ...changes, ...pendingPatches.current.get(id) })
      }
      for (const [id, changes] of scriptChanges) {
        pendingScriptPatches.current.set(id, { ...changes, ...pendingScriptPatches.current.get(id) })
      }
      setSaveMessage(error instanceof Error ? `Save failed: ${error.message}` : 'Save failed.')
    } finally {
      savingScriptPatches.current.clear()
      const hasPending = pendingPatches.current.size > 0
        || pendingScriptPatches.current.size > 0
      setHasPendingChanges(hasPending)
      setIsSaving(false)
      if (saved) setSaveMessage(hasPending ? 'Unsaved changes' : 'Saved to database')
    }
  }

  const openScript = (id: string) => {
    navigateTo(projectPath(id))
  }

  const openEpisode = (episode: EpisodeRecord) => {
    if (!script) return
    navigateTo(projectPath(script.id, episode.id))
  }

  const openProjects = () => {
    navigateTo('/')
  }

  const openCharacterBoard = (sceneId = '') => {
    setCharacterBoardSceneId(sceneId)
    setShowCharacterBoard(true)
  }

  const closeCharacterBoard = () => {
    setShowCharacterBoard(false)
    setCharacterBoardSceneId('')
    if (isDramaBoard && route.page === 'characters') {
      navigateTo(projectPath(route.projectId))
    }
  }

  const openCharacterPage = () => {
    if (!script) return
    navigateTo(characterBoardPath(script.id, route.episodeId || undefined))
  }

  const openWardrobePage = () => {
    if (!script) return
    if (route.page === 'characters') navigateTo(projectPath(script.id, route.episodeId || undefined))
    setView('wardrobe')
  }

  const updateSceneCharacterIds = (sceneId: string, characterIds: string[]) => {
    setScript((current) => current && ({
      ...current,
      acts: current.acts.map((act) => ({
        ...act,
        scenes: act.scenes.map((scene) => scene.id === sceneId ? { ...scene, characterIds } : scene),
      })),
    }))
  }

  const openCreateProject = () => {
    setNewProjectTitle('')
    setNewProjectType('movie')
    setCreateProjectError('')
    setShowCreateProject(true)
  }

  const createScript = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const title = newProjectTitle.trim()
    if (!title || isCreatingProject) return
    setIsCreatingProject(true)
    setCreateProjectError('')
    setSaveMessage('Creating script…')
    try {
      const created = await request<ScriptSummary>('/api/scripts', {
        method: 'POST',
        body: JSON.stringify({ title, projectType: newProjectType }),
      })
      setScripts((current) => [created, ...current])
      setShowCreateProject(false)
      setView(newProjectType === 'drama' ? 'grid' : 'timeline')
      navigateTo(projectPath(created.id))
      setSaveMessage('Script created')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create script.'
      setCreateProjectError(message)
      setSaveMessage(`Could not create script: ${message}`)
    } finally {
      setIsCreatingProject(false)
    }
  }

  const createScriptFromAssistant = async (input: {
    title: string
    logline: string
    projectType: ProjectType
    withStarterPlan: boolean
    draftId?: string
    acts?: {
      title: string
      scenes: { title: string; goal: string; action: string; durationSeconds?: number }[]
    }[]
  }) => {
    type StarterPlan = {
      acts: {
        title: string
        scenes: { title: string; goal?: string; action: string; durationSeconds?: number }[]
      }[]
    }

    setSaveMessage(input.withStarterPlan ? 'Writing starter plan…' : 'Creating script…')
    let plan: StarterPlan | undefined
    let created: ScriptSummary | undefined
    try {
      if (input.acts?.length) {
        plan = { acts: input.acts }
      } else if (input.withStarterPlan) {
        plan = await request<StarterPlan>('/api/ai-project-plan', {
          method: 'POST',
          body: JSON.stringify({ logline: input.logline, projectType: input.projectType }),
        })
      }
      created = await request<ScriptSummary>('/api/scripts', {
        method: 'POST',
        body: JSON.stringify({ title: input.title, logline: input.logline, projectType: input.projectType }),
      })

      let episode: EpisodeRecord | undefined
      if (input.projectType === 'drama' && plan) {
        episode = await request<EpisodeRecord>(`/api/episodes?scriptId=${encodeURIComponent(created.id)}`, {
          method: 'POST',
          body: JSON.stringify({ subtitle: 'Pilot' }),
        })
      }
      if (plan) {
        for (const act of plan.acts) {
          const query = new URLSearchParams({ scriptId: created.id })
          if (episode) query.set('episodeId', episode.id)
          const createdAct = await request<ActRecord>(`/api/acts?${query}`, {
            method: 'POST',
            body: JSON.stringify({ title: act.title }),
          })
          for (const scene of act.scenes) {
            await request<SceneRecord>(`/api/scenes?actId=${encodeURIComponent(createdAct.id)}`, {
              method: 'POST',
              body: JSON.stringify({ title: scene.title, action: scene.action || scene.goal, durationSeconds: scene.durationSeconds }),
            })
          }
        }
      }

      if (input.draftId) {
        await request(`/api/ai-drafts?id=${encodeURIComponent(input.draftId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ scriptId: created.id }),
        })
      }
      await queryClient.invalidateQueries({ queryKey: scriptKeys.details(created.id) })
      const completedProject = created
      setScripts((current) => [completedProject, ...current])
      setView(input.projectType === 'drama' && !episode ? 'grid' : 'timeline')
      setShowAssistant(false)
      navigateTo(projectPath(created.id, episode?.id))
      setSaveMessage(plan ? 'Project and starter scenes created' : 'Project created')
    } catch (error) {
      if (created) {
        try {
          await request(`/api/scripts/${created.id}`, { method: 'DELETE' })
        } catch (cleanupError) {
          const incompleteProject = created
          setScripts((current) => [incompleteProject, ...current.filter((item) => item.id !== incompleteProject.id)])
          const reason = error instanceof Error ? error.message : 'Project creation failed.'
          const cleanup = cleanupError instanceof Error ? cleanupError.message : 'Cleanup failed.'
          throw new Error(`${reason} The incomplete project "${created.title}" could not be removed: ${cleanup}`)
        }
      }
      throw error
    }
  }

  const addAct = async (): Promise<ActRecord | undefined> => {
    if (!script) return undefined
    const isDramaEpisode = script.projectType === 'drama'
    if (isDramaEpisode && !route.episodeId) return undefined
    const nextPosition = Math.max(-1, ...script.acts.map((act) => act.position)) + 1
    const title = `Act ${toRomanNumeral(nextPosition + 1)}`
    setSaveMessage('Creating act…')
    try {
      const query = new URLSearchParams({ scriptId: script.id })
      if (isDramaEpisode) query.set('episodeId', route.episodeId)
      const created = await request<ActRecord>(`/api/acts?${query}`, {
        method: 'POST',
        body: JSON.stringify({ title }),
      })
      const newAct = { ...created, scenes: [] }
      setScript((current) => current ? { ...current, acts: [...current.acts, newAct] } : current)
      setActiveAct(created.title)
      if (route.page === 'characters') navigateTo(projectPath(script.id, route.episodeId || undefined))
      setSaveMessage('Act saved to database')
      return newAct
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not create act: ${error.message}` : 'Could not create act.')
      return undefined
    }
  }

  const openCreateEpisode = () => {
    if (!script || script.projectType !== 'drama') return
    setNewEpisodeSubtitle('')
    setCreateEpisodeError('')
    setShowCreateEpisode(true)
  }

  const openCreateScene = () => {
    if (!script || actRecords.length === 0) return
    const selectedAct = actRecords.find((act) => act.title === activeAct) ?? actRecords[0]
    setNewSceneActId(selectedAct.id)
    setNewSceneTitle(nextSceneTitle(selectedAct))
    setCreateSceneError('')
    setShowCreateScene(true)
  }

  const createScene = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const act = actRecords.find((item) => item.id === newSceneActId)
    const title = newSceneTitle.trim()
    if (!script || !act || !title || isCreatingScene) return
    setIsCreatingScene(true)
    setCreateSceneError('')
    setSaveMessage('Creating scene…')
    try {
      const created = await request<SceneRecord>(`/api/scenes?actId=${encodeURIComponent(act.id)}`, {
        method: 'POST',
        body: JSON.stringify({ title }),
      })
      setScript((current) => current ? {
        ...current,
        acts: current.acts.map((item) => item.id === act.id
          ? { ...item, scenes: [...item.scenes, { ...created, dialogueCues: [] }] }
          : item),
      } : current)
      setShowCreateScene(false)
      setSelectedId(created.id)
      setActiveAct(act.title)
      setSearch('')
      if (route.page === 'characters') navigateTo(projectPath(script.id, route.episodeId || undefined))
      setSaveMessage('Scene saved to database')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create scene.'
      setCreateSceneError(message)
      setSaveMessage(`Could not create scene: ${message}`)
    } finally {
      setIsCreatingScene(false)
    }
  }

  const createEpisode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!script || script.projectType !== 'drama' || !newEpisodeSubtitle.trim() || isCreatingEpisode) return
    setIsCreatingEpisode(true)
    setCreateEpisodeError('')
    setSaveMessage('Creating episode…')
    try {
      const created = await request<EpisodeRecord>(`/api/episodes?scriptId=${script.id}`, {
        method: 'POST',
        body: JSON.stringify({ subtitle: newEpisodeSubtitle.trim() }),
      })
      queryClient.setQueriesData<ScriptRecord>({ queryKey: scriptKeys.details(script.id) },
        (current) => current ? { ...current, episodes: [...current.episodes, created] } : current)
      setShowCreateEpisode(false)
      setSaveMessage('Episode created')
      navigateTo(projectPath(script.id, created.id))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create episode.'
      setCreateEpisodeError(message)
      setSaveMessage(`Could not create episode: ${message}`)
    } finally {
      setIsCreatingEpisode(false)
    }
  }

  const deleteProject = async (id: string, title: string) => {
    if (!window.confirm(`Permanently delete "${title}" and all of its storyboard data?`)) return
    try {
      await request(`/api/scripts/${id}`, { method: 'DELETE' })
      setScripts((current) => current.filter((item) => item.id !== id))
      queryClient.removeQueries({ queryKey: scriptKeys.details(id) })
      queryClient.removeQueries({ queryKey: characterKeys.project(id) })
      setLoadError('')
    } catch (error) {
      setLoadError(error instanceof Error ? `Could not delete project: ${error.message}` : 'Could not delete project.')
    }
  }

  const deleteEpisode = async (episode: EpisodeRecord) => {
    const episodeName = episode.subtitle ? `${episode.title}: ${episode.subtitle}` : episode.title
    if (!window.confirm(`Permanently delete "${episodeName}" and all of its acts, scenes, and dialogue?`)) return
    try {
      await request(`/api/episodes/${episode.id}`, { method: 'DELETE' })
      queryClient.setQueriesData<ScriptRecord>({ queryKey: scriptKeys.details(episode.scriptId) },
        (current) => current && ({
          ...current,
          episodes: current.episodes.filter((item) => item.id !== episode.id),
        }))
      queryClient.removeQueries({ queryKey: scriptKeys.detail(episode.scriptId, episode.id), exact: true })
      queryClient.removeQueries({ queryKey: characterKeys.list(episode.scriptId, episode.id), exact: true })
      void queryClient.invalidateQueries({ queryKey: characterKeys.project(episode.scriptId) })
      setLoadError('')
      setSaveMessage('Episode deleted')
    } catch (error) {
      setLoadError(error instanceof Error ? `Could not delete episode: ${error.message}` : 'Could not delete episode.')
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
      setHasPendingChanges(
        pendingPatches.current.size > 0
          || pendingScriptPatches.current.size > 0,
      )
      await request(`/api/scenes/${id}`, { method: 'DELETE' })
      setScript((current) => current && ({
        ...current,
        acts: current.acts.map((act) => ({
          ...act,
          scenes: act.scenes.filter((scene) => scene.id !== id),
        })),
      }))
      if (selectedId === id) setSelectedId('')
      setNewProp('')
      setSaveMessage('Scene removed')
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not remove scene: ${error.message}` : 'Could not remove scene.')
    }
  }

  const saveDialogue = async (scene: SceneView, cues: DialogueCueRecord[]) => {
    if (!script) throw new Error('Open a project before saving dialogue.')
    setSaveMessage('Saving dialogue…')
    try {
      const savedCues = await request<DialogueCueRecord[]>(`/api/dialogue?sceneId=${encodeURIComponent(scene.id)}`, {
        method: 'PUT',
        body: JSON.stringify(cues.map(({ audioUrl: _audioUrl, sceneId: _sceneId, ...cue }, position) => ({
          ...cue,
          position,
        }))),
      })
      setScript((current) => current && ({
        ...current,
        acts: current.acts.map((act) => ({
          ...act,
          scenes: act.scenes.map((item) => item.id === scene.id
            ? { ...item, dialogueCues: savedCues }
            : item),
        })),
      }))
      setSaveMessage('Dialogue saved')
      return savedCues
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not save dialogue: ${error.message}` : 'Could not save dialogue.')
      throw error
    }
  }

  const editDialogue = (scene: SceneView, cue?: DialogueCueRecord) => {
    setDialogueEditor({ sceneId: scene.id, ...(cue ? { cueId: cue.id } : {}) })
  }

  const saveDialogueCue = async (scene: SceneView, cue: DialogueCueRecord) => {
    const currentCues = [...scene.dialogueCues].sort((left, right) => left.position - right.position)
    const cueIndex = currentCues.findIndex((existing) => existing.id === cue.id)
    const savedCueIndex = cueIndex === -1 ? currentCues.length : cueIndex
    if (cueIndex === -1) currentCues.push(cue)
    else currentCues[savedCueIndex] = cue
    const nextCue = currentCues[savedCueIndex]
    if (nextCue.overlapGroupId) {
      const nextGroupCue = currentCues[savedCueIndex + 1]
      if (nextGroupCue?.overlapGroupId === nextCue.overlapGroupId && nextGroupCue.overlapStart !== null) {
        currentCues[savedCueIndex + 1] = {
          ...nextGroupCue,
          overlapStart: Math.min(nextGroupCue.overlapStart ?? 0, nextCue.line.length),
        }
      }
    }
    const savedCues = await saveDialogue(scene, currentCues)
    const savedCue = savedCues.find((saved) => saved.id === cue.id)
    if (!savedCue) throw new Error('The saved dialogue could not be found.')
    return savedCue
  }

  const updateDialogueCue = (sceneId: string, cue: DialogueCueRecord) => {
    setScript((current) => current && ({
      ...current,
      acts: current.acts.map((act) => ({
        ...act,
        scenes: act.scenes.map((scene) => scene.id === sceneId
          ? { ...scene, dialogueCues: scene.dialogueCues.map((item) => item.id === cue.id ? cue : item) }
          : scene),
      })),
    }))
  }

  const removeDialogue = async (scene: SceneView, cue: DialogueCueRecord) => {
    if (!window.confirm(`Remove ${cue.speaker}'s dialogue?`)) return
    const remainingCues = scene.dialogueCues
      .filter((existing) => existing.id !== cue.id)
      .map((existing) => existing.overlapGroupId === cue.overlapGroupId && cue.overlapGroupId
        ? { ...existing, overlapGroupId: null, overlapStart: null }
        : existing)
    try {
      await saveDialogue(scene, remainingCues)
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not remove dialogue: ${error.message}` : 'Could not remove dialogue.')
    }
  }

  const saveArgumentOverlap = async (scene: SceneView, groupedCues: DialogueCueRecord[]) => {
    const updates = new Map(groupedCues.map((cue) => [cue.id, cue]))
    if (updates.size !== groupedCues.length || groupedCues.some((cue) => !scene.dialogueCues.some((item) => item.id === cue.id))) {
      throw new Error('The selected dialogue has changed. Close this form and try again.')
    }
    const currentCues = new Map(scene.dialogueCues.map((cue) => [cue.id, cue]))
    const cueOrder = argumentOverlapEditor?.sceneId === scene.id
      ? argumentOverlapEditor.cueOrder
      : [...scene.dialogueCues].sort((left, right) => left.position - right.position).map((cue) => cue.id)
    const orderedCues = cueOrder.flatMap((cueId) => {
      const cue = updates.get(cueId) ?? currentCues.get(cueId)
      return cue ? [cue] : []
    })
    if (orderedCues.length !== scene.dialogueCues.length) {
      throw new Error('The selected dialogue has changed. Close this form and try again.')
    }
    await saveDialogue(scene, orderedCues)
  }

  const createArgumentOverlap = (scene: SceneView, sourceCueId: string, targetCueId: string) => {
    const originalOrder = [...scene.dialogueCues].sort((left, right) => left.position - right.position)
    const sourceIndex = originalOrder.findIndex((cue) => cue.id === sourceCueId)
    const targetIndex = originalOrder.findIndex((cue) => cue.id === targetCueId)
    const sourceCue = originalOrder[sourceIndex]
    const targetCue = originalOrder[targetIndex]
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex || !sourceCue || !targetCue || sourceCue.overlapGroupId) return

    const cueOrder = [...originalOrder]
    cueOrder.splice(sourceIndex, 1)
    let groupId = targetCue.overlapGroupId ?? undefined
    let groupCueIds: string[]
    if (groupId) {
      const groupCues = cueOrder.filter((cue) => cue.overlapGroupId === groupId)
      if (groupCues.length < 2) return
      const groupStartIndex = cueOrder.findIndex((cue) => cue.overlapGroupId === groupId)
      const shouldInsertBefore = sourceIndex < targetIndex
      cueOrder.splice(groupStartIndex + (shouldInsertBefore ? 0 : groupCues.length), 0, sourceCue)
      groupCueIds = cueOrder
        .filter((cue) => cue.overlapGroupId === groupId || cue.id === sourceCueId)
        .map((cue) => cue.id)
    } else {
      const adjustedTargetIndex = cueOrder.findIndex((cue) => cue.id === targetCueId)
      const shouldInsertBefore = sourceIndex < targetIndex
      cueOrder.splice(adjustedTargetIndex + (shouldInsertBefore ? 0 : 1), 0, sourceCue)
      groupId = undefined
      groupCueIds = shouldInsertBefore ? [sourceCueId, targetCueId] : [targetCueId, sourceCueId]
    }
    setArgumentOverlapEditor({
      sceneId: scene.id,
      cueIds: groupCueIds,
      cueOrder: cueOrder.map((cue) => cue.id),
      ...(groupId ? { groupId } : {}),
    })
  }

  const editArgumentOverlap = (scene: SceneView, groupId: string) => {
    const cueOrder = [...scene.dialogueCues].sort((left, right) => left.position - right.position).map((cue) => cue.id)
    const cueIds = scene.dialogueCues
      .filter((cue) => cue.overlapGroupId === groupId)
      .sort((left, right) => left.position - right.position)
      .map((cue) => cue.id)
    if (cueIds.length < 2) return
    setArgumentOverlapEditor({ sceneId: scene.id, cueIds, cueOrder, groupId })
  }

  const ungroupArgument = async (scene: SceneView, groupId: string) => {
    try {
      await saveDialogue(scene, scene.dialogueCues.map((cue) => cue.overlapGroupId === groupId
        ? { ...cue, overlapGroupId: null, overlapStart: null }
        : cue))
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not ungroup dialogue: ${error.message}` : 'Could not ungroup dialogue.')
    }
  }

  const reorderDialogue = async (scene: SceneView, sourceCueId: string, targetCueId: string, insertAfter: boolean) => {
    const orderedCues = [...scene.dialogueCues].sort((left, right) => left.position - right.position)
    const sourceIndex = orderedCues.findIndex((item) => item.id === sourceCueId)
    const targetIndex = orderedCues.findIndex((item) => item.id === targetCueId)
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return
    if (orderedCues[sourceIndex].overlapGroupId || orderedCues[targetIndex].overlapGroupId) return
    const [movingCue] = orderedCues.splice(sourceIndex, 1)
    const adjustedTargetIndex = orderedCues.findIndex((item) => item.id === targetCueId)
    orderedCues.splice(adjustedTargetIndex + (insertAfter ? 1 : 0), 0, movingCue)
    try {
      await saveDialogue(scene, orderedCues)
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not rearrange dialogue: ${error.message}` : 'Could not rearrange dialogue.')
    }
  }

  const filterAct = (act: string) => {
    setStoryboardView('grid')
    setActiveAct(act)
    if (act !== 'ALL SCENES' && selectedScene && selectedScene.act !== act) setSelectedId('')
  }

  const actCounts = actRecords.map((act, index) => ({
    act: act.title,
    count: act.scenes.length,
    index,
  }))

  return (
    <div className={`app-shell ${showProjects || isStandalonePage ? 'app-shell-projects' : ''} ${hasInspector ? 'app-shell-inspector' : ''}`}>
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
          <div className="project-meta"><span className="status-dot" /> {script
            ? `${formatTime(script.runtimeSeconds)} ${script.projectType === 'drama' ? 'per episode' : 'runtime'}`
            : 'Persistent workspace'}</div>
          <button className="project-create-button" onClick={openCreateProject}>+ New project</button>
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
          <button className="act-link add-act-link" disabled={!script || (isDramaProject && !route.episodeId)} onClick={() => void addAct()}>
            <span className="act-dot" /><span>+ Add act</span>
          </button>
        </nav>

        <div className="sidebar-divider" />
        <div className="scene-nav-title">SCENES <span>{filteredScenes.length} shown</span></div>
        <div className="scene-nav-list">
          {filteredScenes.map((scene) => (
            <button
              key={scene.id}
              className={`scene-nav-item ${scene.id === (isCharacterOrWardrobeView ? selectedId : selectedScene?.id) ? 'selected' : ''}`}
              aria-pressed={scene.id === selectedId}
              onClick={() => {
                if (!isCharacterOrWardrobeView) setStoryboardView('grid')
                toggleSelectedId(scene.id)
              }}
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

        <header className="topbar">
          <div className="breadcrumb">
            {route.page === 'profile' || route.page === 'settings'
              ? <>
                  <button className="breadcrumb-link" type="button" onClick={openProjects}>Projects</button>
                  <span className="breadcrumb-slash">/</span>
                  <strong>{route.page === 'profile' ? 'Profile' : 'Settings'}</strong>
                </>
              : !route.projectId
              ? <strong>Projects</strong>
              : showProjects
                ? <>
                    <button className="breadcrumb-link" type="button" onClick={openProjects}>Projects</button>
                    <span className="breadcrumb-slash">/</span>
                    <strong>{script?.title ?? 'Drama'}</strong>
                  </>
              : <>
                  <button className="breadcrumb-link" type="button" onClick={openProjects}>Projects</button>
                  <span className="breadcrumb-slash">/</span>
                  {isDramaEpisodeView && script
                    ? <>
                        <button className="breadcrumb-link" type="button" onClick={() => navigateTo(projectPath(script.id))}>{script.title}</button>
                        <span className="breadcrumb-slash">/</span>
                        <strong>{currentEpisode?.title ?? 'Episode'}</strong>
                      </>
                    : <strong>{script?.title ?? 'Storyboard'}</strong>}
                </>}
          </div>
          <div className="topbar-actions">
            {!isStandalonePage && aiSettings?.verified && <button
                className="button button-outline"
                disabled={!showProjects && !script}
                onClick={() => setShowAssistant((open) => !open)}
              >
                <Icon name="spark" size={16} /> Assistant
              </button>}
            {showProjects && !isStandalonePage && <button
                className="button button-outline"
                disabled={Boolean(route.projectId) && !script}
                onClick={openImport}
              >
                <Icon name="plus" size={16} /> Import script
              </button>}
            {!showProjects && !isStandalonePage && <button
                className="button button-outline"
                disabled={!script}
                onClick={() => downloadText(`${script?.title ?? 'script'}-scene-sheet.md`, createSceneSheet(scenes, script?.title ?? 'Script', script?.logline ?? ''))}
              >
                <Icon name="download" size={16} /> One-page script
              </button>}
            <div className="profile-menu" ref={profileMenuRef}>
              <button
                type="button"
                className="avatar"
                aria-label={`Account menu for ${user.name}`}
                aria-haspopup="menu"
                aria-expanded={isProfileMenuOpen}
                title={`${user.name} · ${user.email}`}
                onClick={() => setIsProfileMenuOpen((current) => !current)}
              >
                {user.name[0] ?? 'U'}
              </button>
              {isProfileMenuOpen && (
                <div className="profile-menu-dropdown" role="menu" aria-label="Account menu">
                  <div className="profile-menu-user">
                    <strong>{user.name}</strong>
                    <span>{user.email}</span>
                  </div>
                  <div className="profile-menu-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className={`profile-menu-item${route.page === 'profile' ? ' profile-menu-item-active' : ''}`}
                    onClick={() => navigateTo('/profile')}
                  >
                    Profile
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={`profile-menu-item${route.page === 'settings' ? ' profile-menu-item-active' : ''}`}
                    onClick={() => navigateTo('/settings')}
                  >
                    Settings
                  </button>
                  <div className="profile-menu-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="profile-menu-item profile-menu-item-danger"
                    onClick={() => {
                      setIsProfileMenuOpen(false)
                      void signOut()
                    }}
                  >
                    Logout
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

      <main className="workspace">
        {isStandalonePage ? (
          <div className="workspace-scroll">
            {route.page === 'settings' && (
              <SettingsPage tab={route.settingsTab ?? 'general'} user={user} onNavigate={navigateTo} />
            )}
          </div>
        ) : showProjects ? (
          <div className="workspace-scroll projects-scroll">
            {route.projectId && isDramaRoute && !route.episodeId ? (
              !script || script.projectType !== 'drama'
                ? <p className="projects-message" role="status">Opening drama board…</p>
                : (
              <>
                <section className="page-heading">
                  <div>
                    <div className="eyebrow"><span className="eyebrow-line" /> DRAMA BOARD <span className="eyebrow-line" /></div>
                    <h1>{script.title}</h1>
                    <p className="page-subtitle">Choose an episode storyboard or add a new {formatTime(script.runtimeSeconds)} episode.</p>
                  </div>
                  <div className="page-heading-actions">
                    <button className="button button-outline" onClick={() => openCharacterBoard()}>
                      <Icon name="users" size={16} /> Character board{characters.length > 0 ? ` (${characters.length})` : ''}
                    </button>
                    <button className="button button-primary" onClick={openCreateEpisode}>
                      <Icon name="plus" size={17} /> Add episode
                    </button>
                  </div>
                </section>
                {loadError && <p className="projects-error" role="alert">{loadError}</p>}
                {importJobsQuery.error && <p className="projects-error" role="alert">Could not load import status: {importJobsQuery.error.message}</p>}
                {importCleanupError && <p className="projects-error" role="alert">{importCleanupError}</p>}
                {script.episodes.length === 0 && visibleImportJobs.length === 0 && (
                  <div className="projects-empty">
                    <Icon name="film" size={24} />
                    <strong>No episodes yet</strong>
                    <span>Add the first episode to start building your drama board.</span>
                    <button className="button button-primary" onClick={openCreateEpisode}>
                      <Icon name="plus" size={16} /> Add episode
                    </button>
                  </div>
                )}
                {(script.episodes.length > 0 || visibleImportJobs.length > 0) && (
                  <section className="project-list-grid" aria-label="Drama episodes">
                    {visibleImportJobs.map((job) => (
                      <ImportJobCard key={job.id} job={job} onRetry={(item, withoutAi) => void updateImportJob(item, 'PATCH', withoutAi)} onDismiss={(item) => void updateImportJob(item, 'DELETE')} onOpen={(item) => item.resultScriptId && navigateTo(projectPath(item.resultScriptId, item.resultEpisodeId ?? undefined))} />
                    ))}
                    {script.episodes.map((episode) => (
                      <article className="project-list-card" key={episode.id}>
                        <button className="project-list-item" onClick={() => openEpisode(episode)}>
                          <span className="project-list-topline">
                            <span>EPISODE {episode.position + 1}</span>
                            <span>{formatTime(script.runtimeSeconds)} runtime</span>
                          </span>
                          <strong>{episode.subtitle || episode.title}</strong>
                          <span className="project-list-logline">{episode.title} · Acts and scenes</span>
                          <span className="project-list-open">Open episode <Icon name="arrow" size={14} /></span>
                        </button>
                        <button
                          className="project-list-delete"
                          type="button"
                          aria-label={`Delete ${episode.title}`}
                          title={`Delete ${episode.title}`}
                          onClick={() => void deleteEpisode(episode)}
                        >
                          <Icon name="trash" size={15} />
                        </button>
                      </article>
                    ))}
                  </section>
                )}
              </>
                )
            ) : (
              <>
            <section className="page-heading">
              <div>
                <div className="eyebrow"><span className="eyebrow-line" /> YOUR WORKSPACE <span className="eyebrow-line" /></div>
                <h1>All projects</h1>
                <p className="page-subtitle">Open a storyboard or start a new project.</p>
              </div>
              <button className="button button-primary" onClick={openCreateProject}>
                <Icon name="plus" size={17} /> New project
              </button>
            </section>
            {loadError && <p className="projects-error" role="alert">{loadError}</p>}
            {importJobsQuery.error && <p className="projects-error" role="alert">Could not load import status: {importJobsQuery.error.message}</p>}
            {importCleanupError && <p className="projects-error" role="alert">{importCleanupError}</p>}
            {isLoading && scripts.length === 0 && <p className="projects-message" role="status">Loading projects…</p>}
            {!isLoading && !loadError && scripts.length === 0 && visibleImportJobs.length === 0 && (
              <div className="projects-empty">
                <Icon name="film" size={24} />
                <strong>No projects yet</strong>
                <span>Create a project to begin building a storyboard.</span>
                <button className="button button-primary" onClick={openCreateProject}>
                  <Icon name="plus" size={16} /> Create project
                </button>
              </div>
            )}
            {(scripts.length > 0 || visibleImportJobs.length > 0) && (
              <section className="project-list-grid" aria-label="All projects">
                {visibleImportJobs.map((job) => (
                  <ImportJobCard key={job.id} job={job} onRetry={(item, withoutAi) => void updateImportJob(item, 'PATCH', withoutAi)} onDismiss={(item) => void updateImportJob(item, 'DELETE')} onOpen={(item) => item.resultScriptId && navigateTo(projectPath(item.resultScriptId, item.resultEpisodeId ?? undefined))} />
                ))}
                {scripts.map((item) => (
                  <article className="project-list-card" key={item.id}>
                    <button className="project-list-item" onClick={() => openScript(item.id)}>
                      <span className="project-list-topline">
                        <span>{item.projectType.toUpperCase()}</span>
                        <span>{item.projectType === 'drama' ? `${formatTime(item.runtimeSeconds)} / episode` : `${formatTime(item.runtimeSeconds)} runtime`}</span>
                      </span>
                      <strong>{item.title}</strong>
                      <span className="project-list-logline">{item.logline || 'No logline added yet.'}</span>
                      <span className="project-list-open">Open project <Icon name="arrow" size={14} /></span>
                    </button>
                    <button
                      className="project-list-delete"
                      type="button"
                      aria-label={`Delete project ${item.title}`}
                      title={`Delete project ${item.title}`}
                      onClick={() => void deleteProject(item.id, item.title)}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </article>
                ))}
              </section>
            )}
              </>
            )}
          </div>
        ) : selectedScriptId && !script && !loadError ? (
          <div className="workspace-scroll">
            <p className="projects-message" role="status">Opening project…</p>
          </div>
        ) : (
        <div className="workspace-scroll">
          <section className="page-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> VISUAL DEVELOPMENT <span className="eyebrow-line" /></div>
              <h1>{view === 'characters'
                ? 'Character'
                : view === 'wardrobe'
                  ? 'Wardrobe'
                  : isDramaEpisodeView
                  ? currentEpisode?.title ?? 'Episode'
                  : script?.projectType === 'reel' ? 'Reel' : 'Movie'} <span>Board</span></h1>
              <p className="page-subtitle">
                {view === 'characters'
                  ? `Character details for ${isDramaEpisodeView ? currentEpisode?.title ?? 'this episode' : script?.title ?? 'this project'}.`
                  : view === 'wardrobe'
                    ? `Costumes and wardrobe for ${isDramaEpisodeView ? currentEpisode?.title ?? 'this episode' : script?.title ?? 'this project'}.`
                    : isDramaEpisodeView
                    ? `${currentEpisode?.subtitle ? `${currentEpisode.subtitle} · ` : ''}Acts and scenes for this ${formatTime(script?.runtimeSeconds ?? 3600)} episode.`
                    : 'Shape the world, one frame and one thoughtful detail at a time.'}
              </p>
            </div>
            <div className="page-heading-actions">
              <button
                className="button button-outline"
                onClick={() => openCharacterBoard()}
                disabled={!script}
              >
                <Icon name="plus" size={17} /> Add character
              </button>
              <button
                className="button button-primary"
                onClick={() => void (actRecords.length === 0 ? addAct() : openCreateScene())}
                disabled={!script}
              >
                <Icon name="plus" size={17} /> {actRecords.length === 0 ? 'Add act' : 'Add scene'}
              </button>
            </div>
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
              <label>{script?.projectType === 'drama' ? 'EPISODE RUNTIME' : 'RUNTIME'}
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
            <button
              type="button"
              className={`stat-block stat-block-button ${view === 'grid' && activeAct === 'ALL SCENES' ? 'stat-block-button-active' : ''}`}
              aria-label={`Show all ${scenes.length} scenes`}
              aria-pressed={view === 'grid' && activeAct === 'ALL SCENES'}
              onClick={() => {
                setActiveAct('ALL SCENES')
                setStoryboardView('grid')
              }}
            >
              <span className="stat-number">{scenes.length.toString().padStart(2, '0')}</span>
              <span className="stat-label">SCENES</span>
            </button>
            <div className="stat-divider" />
            <div className="stat-block"><span className="stat-number">{new Set(scenes.map((scene) => scene.location)).size.toString().padStart(2, '0')}</span><span className="stat-label">LOCATIONS</span></div>
            <div className="stat-divider" />
            <div className="stat-block"><span className="stat-number">{scenes.reduce((sum, scene) => sum + scene.props.length, 0).toString().padStart(2, '0')}</span><span className="stat-label">PROP IDEAS</span></div>
            <div className="stat-divider" />
            <button
              type="button"
              className={`stat-block stat-block-button ${view === 'wardrobe' ? 'stat-block-button-active' : ''}`}
              aria-label={`Show wardrobe with ${wardrobeItemCount} items`}
              aria-pressed={view === 'wardrobe'}
              onClick={openWardrobePage}
            >
              <span className="stat-number">{wardrobeItemCount.toString().padStart(2, '0')}</span>
              <span className="stat-label">WARDROBE</span>
            </button>
            <div className="stat-divider" />
            <button
              type="button"
              className={`stat-block stat-block-button ${view === 'characters' ? 'stat-block-button-active' : ''}`}
              aria-label={`Show character list with ${characterCount} characters`}
              aria-pressed={view === 'characters'}
              onClick={openCharacterPage}
            >
              <span className="stat-number">{characterCount.toString().padStart(2, '0')}</span>
              <span className="stat-label">CHARACTERS</span>
            </button>
            <div className="view-switch" role="group" aria-label="Storyboard layout">
              <button className={view === 'grid' ? 'view-active' : ''} onClick={() => setStoryboardView('grid')} aria-label="Grid view"><Icon name="grid" size={16} /></button>
              <button className={view === 'list' ? 'view-active' : ''} onClick={() => setStoryboardView('list')} aria-label="List view" title="List view"><Icon name="list" size={17} /></button>
              <button className={view === 'timeline' ? 'view-active' : ''} onClick={() => setStoryboardView('timeline')} aria-label="Conversation timeline view" title="Conversation timeline"><Icon name="timeline" size={17} /></button>
            </div>
          </section>

          {view === 'wardrobe' && script ? (
            <WardrobePage script={script} />
          ) : view === 'characters' && script ? (
            <CharacterListPage
              script={script}
              episodeId={route.episodeId || undefined}
              onOpenWardrobe={openWardrobePage}
            />
          ) : <>
          <div className="board-toolbar">
            <div>
              <h2>{view === 'timeline' ? 'Conversation timeline' : activeAct === 'ALL SCENES' ? 'Scene board' : activeAct}</h2>
              <span className="toolbar-subtitle">
                {loadError || (isLoading ? 'Loading your scripts…' : view === 'timeline'
                  ? script?.projectType === 'drama' ? 'Follow the selected episode across its 60-minute runtime' : 'Follow every scripted line across the runtime'
                  : script?.projectType === 'drama' ? 'Each episode is its own 60-minute storyboard.' : 'Choose Save to keep your storyboard changes.')}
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
              runtimeLabel={isDramaEpisodeView ? 'EPISODE RUNTIME' : 'FEATURE RUNTIME'}
              speakers={speakers}
              onEditDialogue={editDialogue}
              onDeleteDialogue={removeDialogue}
              onReorderDialogue={reorderDialogue}
              onCreateOverlapGroup={createArgumentOverlap}
              onEditOverlapGroup={editArgumentOverlap}
              onUngroupOverlapGroup={ungroupArgument}
              onSaveActions={saveSceneActions}
            />
          ) : (
          <section className={`scene-board ${view === 'list' ? 'scene-board-list' : ''}`}>
            {filteredScenes.map((scene) => (
              <button
                className={`scene-card ${scene.id === selectedScene?.id ? 'scene-card-selected' : ''}`}
                key={scene.id}
                aria-pressed={scene.id === selectedId}
                onClick={() => toggleSelectedId(scene.id)}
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
                <span>{script
                  ? search
                    ? 'Try a different title, location, or prop.'
                    : actRecords.length === 0
                      ? isDramaEpisodeView ? 'Add an act to start this episode storyboard.' : 'Add an act, then create a scene.'
                      : isDramaEpisodeView ? 'Add scenes to this episode storyboard.' : 'Add scenes to this storyboard.'
                  : 'Create a project to start building your story.'}</span>
                {!script && <button className="button button-primary" onClick={openCreateProject}>Create project</button>}
                {script && !search && actRecords.length === 0 && (
                  <button className="button button-primary" onClick={() => void addAct()}>Add act</button>
                )}
                {script && !search && actRecords.length > 0 && (
                  <button className="button button-primary" onClick={openCreateScene}>Add scene</button>
                )}
              </div>
            )}
          </section>
          )}
          <footer className="board-footer">A LIVING DOCUMENT <span>·</span> Keep adding detail as the story takes shape.</footer>
          </>}
        </div>
        )}
      </main>

      {!showProjects && !isStandalonePage && !isCharacterOrWardrobeView && selectedScene && (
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

          <div className="scene-heading-grid">
            <label className="field-label">
              INT / EXT
              <select
                value={selectedScene.setting ?? ''}
                onChange={(event) => updateScene(selectedScene.id, { setting: event.target.value })}
              >
                <option value="">—</option>
                {['INT.', 'EXT.', 'INT./EXT.', 'EXT./INT.', 'EST.'].map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>
            <label className="field-label">
              TIME OF DAY
              <input
                value={selectedScene.timeOfDay ?? ''}
                maxLength={60}
                placeholder="DAY, NIGHT..."
                onChange={(event) => updateScene(selectedScene.id, { timeOfDay: event.target.value })}
              />
            </label>
          </div>

          <div className="scene-heading-grid two">
            <label className="field-label">
              TRANSITION IN
              <input
                value={selectedScene.transitionIn ?? ''}
                maxLength={60}
                placeholder="FADE IN:"
                onChange={(event) => updateScene(selectedScene.id, { transitionIn: event.target.value })}
              />
            </label>
            <label className="field-label">
              TRANSITION OUT
              <input
                value={selectedScene.transitionOut ?? ''}
                maxLength={60}
                placeholder="CUT TO:"
                onChange={(event) => updateScene(selectedScene.id, { transitionOut: event.target.value })}
              />
            </label>
          </div>

          <label className="field-label">
            ACTION
            <textarea
              rows={6}
              value={selectedScene.action}
              placeholder="Describe what we see and hear..."
              onChange={(event) => updateScene(selectedScene.id, { action: event.target.value })}
            />
          </label>

          <div className="field-label">
            <div className="field-title-row">
              <span>SUBHEADERS, SHOTS & INTERCUTS</span>
              <span className="prop-count">{(selectedScene.elements ?? []).length}</span>
            </div>
            <div className="scene-element-list">
              {(selectedScene.elements ?? []).map((element, elementIndex, list) => (
                <div className="scene-element-row" key={element.id ?? elementIndex}>
                  <select
                    value={element.type}
                    aria-label="Element type"
                    onChange={(event) => void saveSceneElements(selectedScene.id, list.map((item, i) => i === elementIndex
                      ? { ...item, type: event.target.value as SceneElement['type'] } : item))}
                  >
                    <option value="subheader">Subheader</option>
                    <option value="shot">Shot</option>
                    <option value="intercut">Intercut</option>
                  </select>
                  <input
                    defaultValue={element.text}
                    maxLength={300}
                    aria-label="Element text"
                    onBlur={(event) => {
                      const text = event.target.value.trim()
                      if (text && text !== element.text) {
                        void saveSceneElements(selectedScene.id, list.map((item, i) => i === elementIndex ? { ...item, text } : item))
                      }
                    }}
                  />
                  <button type="button" aria-label="Remove element"
                    onClick={() => void saveSceneElements(selectedScene.id, list.filter((_, i) => i !== elementIndex))}>
                    <Icon name="close" size={12} />
                  </button>
                </div>
              ))}
            </div>
            <form
              className="add-prop-form"
              onSubmit={(event) => {
                event.preventDefault()
                const text = newElementText.trim()
                if (!text) return
                void saveSceneElements(selectedScene.id, [...(selectedScene.elements ?? []), { type: newElementType, text }])
                setNewElementText('')
              }}
            >
              <select value={newElementType} aria-label="New element type" onChange={(event) => setNewElementType(event.target.value as SceneElement['type'])}>
                <option value="subheader">Subheader</option>
                <option value="shot">Shot</option>
                <option value="intercut">Intercut</option>
              </select>
              <input value={newElementText} onChange={(event) => setNewElementText(event.target.value)} placeholder="e.g. Hallway, Filbert's POV..." aria-label="New element text" />
              <button type="submit" disabled={!newElementText.trim()} aria-label="Add element"><Icon name="plus" size={17} /></button>
            </form>
          </div>

          <div className="field-label props-label">
            <div className="field-title-row">
              <span>PROPS & BUSINESS</span>
              <span className="prop-count">{selectedScene.props.length} ideas</span>
            </div>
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
      {(showProjects || !selectedScene) && !isStandalonePage && (hasPendingChanges || isSaving) && (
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
      {showCreateProject && (
        <div
          className="project-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isCreatingProject) setShowCreateProject(false)
          }}
        >
          <section className="project-modal" role="dialog" aria-modal="true" aria-labelledby="create-project-title">
            <div className="project-modal-heading">
              <div>
                <span className="project-modal-kicker">START A STORYBOARD</span>
                <h2 id="create-project-title">New project</h2>
              </div>
              <button
                type="button"
                className="project-modal-close"
                aria-label="Close new project dialog"
                disabled={isCreatingProject}
                onClick={() => setShowCreateProject(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <form onSubmit={(event) => void createScript(event)}>
              <label className="project-modal-name">
                STORYBOARD NAME
                <input
                  autoFocus
                  required
                  maxLength={200}
                  value={newProjectTitle}
                  onChange={(event) => setNewProjectTitle(event.target.value)}
                  placeholder="Give your project a name"
                />
              </label>
              <fieldset className="project-type-picker">
                <legend>CHOOSE A FORMAT</legend>
                <label className={`project-type-option ${newProjectType === 'movie' ? 'project-type-option-selected' : ''}`}>
                  <input
                    type="radio"
                    name="project-type"
                    value="movie"
                    checked={newProjectType === 'movie'}
                    onChange={() => setNewProjectType('movie')}
                  />
                  <span className="project-type-option-copy">
                    <strong>Movie</strong>
                    <small>Feature-length storyboard</small>
                  </span>
                  <span className="project-type-runtime">120 min</span>
                </label>
                <label className={`project-type-option ${newProjectType === 'reel' ? 'project-type-option-selected' : ''}`}>
                  <input
                    type="radio"
                    name="project-type"
                    value="reel"
                    checked={newProjectType === 'reel'}
                    onChange={() => setNewProjectType('reel')}
                  />
                  <span className="project-type-option-copy">
                    <strong>Reel</strong>
                    <small>Short-form storyboard</small>
                  </span>
                  <span className="project-type-runtime">2 min</span>
                </label>
                <label className={`project-type-option ${newProjectType === 'drama' ? 'project-type-option-selected' : ''}`}>
                  <input
                    type="radio"
                    name="project-type"
                    value="drama"
                    checked={newProjectType === 'drama'}
                    onChange={() => setNewProjectType('drama')}
                  />
                  <span className="project-type-option-copy">
                    <strong>Drama series</strong>
                    <small>A separate 60-minute storyboard for each episode</small>
                  </span>
                  <span className="project-type-runtime">60 min / ep</span>
                </label>
              </fieldset>
              {createProjectError && <p className="project-modal-error" role="alert">{createProjectError}</p>}
              <div className="project-modal-actions">
                <button
                  className="button button-outline"
                  type="button"
                  disabled={isCreatingProject}
                  onClick={() => setShowCreateProject(false)}
                >
                  Cancel
                </button>
                <button className="button button-primary" type="submit" disabled={!newProjectTitle.trim() || isCreatingProject}>
                  {isCreatingProject ? 'Creating…' : 'Create project'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {showCreateEpisode && (
        <div
          className="project-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isCreatingEpisode) setShowCreateEpisode(false)
          }}
        >
          <section className="project-modal" role="dialog" aria-modal="true" aria-labelledby="create-episode-title">
            <div className="project-modal-heading">
              <div>
                <span className="project-modal-kicker">DRAMA BOARD</span>
                <h2 id="create-episode-title">{script?.episodes.length === 0 ? 'Create first episode' : 'Create episode'}</h2>
              </div>
              <button
                type="button"
                className="project-modal-close"
                aria-label="Close create episode dialog"
                disabled={isCreatingEpisode}
                onClick={() => setShowCreateEpisode(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <form onSubmit={(event) => void createEpisode(event)}>
              <label className="project-modal-name">
                EPISODE SUBTITLE
                <input
                  autoFocus
                  required
                  maxLength={200}
                  value={newEpisodeSubtitle}
                  onChange={(event) => setNewEpisodeSubtitle(event.target.value)}
                  placeholder="For example, The Arrival"
                />
              </label>
              <p className="project-modal-hint">
                This will be saved as {script?.episodes.length === 0 ? 'Episode 1' : `Episode ${(script?.episodes.length ?? 0) + 1}`}.
              </p>
              {createEpisodeError && <p className="project-modal-error" role="alert">{createEpisodeError}</p>}
              <div className="project-modal-actions">
                <button
                  className="button button-outline"
                  type="button"
                  disabled={isCreatingEpisode}
                  onClick={() => setShowCreateEpisode(false)}
                >
                  Cancel
                </button>
                <button className="button button-primary" type="submit" disabled={!newEpisodeSubtitle.trim() || isCreatingEpisode}>
                  {isCreatingEpisode ? 'Creating…' : 'Create episode'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {showAssistant && aiSettings?.verified && !isStandalonePage && aiContext
        && aiContext.projectId === route.projectId && aiContext.episodeId === route.episodeId
        && (!route.projectId ? (
        <AssistantPanel key="workspace" context={aiContext} onClose={() => setShowAssistant(false)} onCreateProject={createScriptFromAssistant} />
      ) : script && (
        <AssistantPanel
          key={script.id}
          context={aiContext}
          onClose={() => setShowAssistant(false)}
          onUseLogline={(text) => updateScript({ logline: text })}
          onUseTitle={(text) => updateScript({ title: text })}
          onSetSceneAction={assistantScene ? (text, mode) => updateScene(assistantScene.id, {
            action: mode === 'append' && assistantScene.action.trim() ? `${assistantScene.action.trimEnd()}\n\n${text}` : text,
          }) : undefined}
        />
      ))}
      {showImport && (
        <div
          className="project-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isImporting) closeImport()
          }}
        >
          <section className="project-modal import-modal" role="dialog" aria-modal="true" aria-labelledby="import-script-title">
            <div className="project-modal-heading">
              <div>
                <span className="project-modal-kicker">SCREENPLAY</span>
                <h2 id="import-script-title">Import script</h2>
                <p className="character-modal-subtitle">{isDramaBoard ? 'Choose a screenplay file. It becomes a new episode in this drama.' : 'Choose a screenplay file. It becomes a new project.'}</p>
              </div>
              <button type="button" className="project-modal-close" aria-label="Close import dialog" disabled={isImporting} onClick={closeImport}>
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="scene-heading-grid">
              {!isDramaBoard && (
                <label className="project-modal-name">
                  PROJECT TITLE
                  <input maxLength={200} value={importTitle} disabled={isAiParsing || isImporting} onChange={(event) => setImportTitle(event.target.value)} placeholder="My screenplay" />
                </label>
              )}
              {!isDramaBoard && (
                <label className="project-modal-name">
                  TYPE
                  <select value={importType} disabled={isAiParsing || isImporting} onChange={(event) => setImportType(event.target.value as ProjectType)}>
                    <option value="movie">Movie</option>
                    <option value="reel">Reel</option>
                    <option value="drama">Drama</option>
                  </select>
                </label>
              )}
              {(isDramaBoard || importType === 'drama') && (
                <label className="project-modal-name">
                  EPISODE NAME
                  <input maxLength={200} value={importSubtitle} disabled={isAiParsing || isImporting} onChange={(event) => setImportSubtitle(event.target.value)} placeholder="Pilot" />
                </label>
              )}
            </div>
            <p className="import-summary">Import queues the extracted text for the local worker to analyze scene by scene, including non-speaking characters. A progress card appears on the dashboard. Processing can continue after you close the browser while the worker is running. Provider charges may apply. AI parse runs immediately if you want to review first.</p>
            <input
              type="file"
              accept=".pdf,.fountain,.txt,.spmd,application/pdf,text/plain"
              aria-label="Script file"
              disabled={isImporting || isAiParsing || isReadingImport}
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void readImportFile(file)
                event.target.value = ''
              }}
            />
            <p className="import-summary">PDF (up to 3 MB), Fountain, TXT, or SPMD. The server extracts PDF text only; scanned content is not read and pages without text are rejected. AI analysis supports up to {maxAiScriptScenes} scenes and 400,000 characters per scene.</p>
            {isReadingImport && <p className="import-summary" role="status">Reading file…</p>}
            {isAiParsing && aiParseProgress && <p className="import-summary" role="status">AI preview: {aiParseProgress.completed} of {aiParseProgress.total} scenes. Keep this dialog open until the preview finishes.</p>}
            {importFileName && <p className="import-summary">Selected: {importFileName}</p>}
            {importText.trim() && (
              <p className="import-summary" role="status">
                {importPreview.length === 0
                  ? 'No scenes found. Scene headings need to start with INT. or EXT.'
                  : `${aiScenes ? 'AI parsed' : 'Found'} ${importPreview.length} scene${importPreview.length === 1 ? '' : 's'}, ${importPreview.reduce((sum, scene) => sum + scene.cues.length, 0)} dialogue lines, ${importPreview.reduce((sum, scene) => sum + scene.notes.length, 0)} action notes and ${importCharacterCount} character${importCharacterCount === 1 ? '' : 's'}. They will be added in a new act.`}
              </p>
            )}
            {aiScenes && (
              <details className="import-summary">
                <summary>Review AI-detected appearances by scene</summary>
                <p>AI can miss characters or confuse names. Dialogue speakers are also assigned, including off-screen speakers. You can adjust assignments after importing.</p>
                <ul>
                  {aiScenes.map((scene, index) => (
                    <li key={index}>{scene.sceneNumber ? `${scene.sceneNumber} ` : ''}{scene.title}: {scene.characters?.join(', ') || 'No appearances detected'}</li>
                  ))}
                </ul>
              </details>
            )}
            {importError && <p className="project-modal-error" role="alert">{importError}</p>}
            <div className="project-modal-actions">
              <button type="button" className="button button-outline" disabled={isImporting} onClick={closeImport}>Cancel</button>
              <button
                type="button"
                className="button button-outline"
                disabled={isImporting || isReadingImport || isAiParsing || !importText.trim()}
                title={`Uses your configured AI connection; supports up to ${maxAiScriptScenes} scenes per script.`}
                onClick={() => void parseWithAi()}
              >
                {isAiParsing ? 'AI parsing…' : aiScenes ? 'Re-run AI parse' : 'AI parse'}
              </button>
              {aiParseFailed && (
                <button type="button" className="button button-outline" disabled={isImporting || isReadingImport || isAiParsing || localPreview.length === 0 || (isDramaBoard ? !importSubtitle.trim() : !importTitle.trim() || (importType === 'drama' && !importSubtitle.trim()))} onClick={() => void importScreenplay(false)}>
                  Import without AI
                </button>
              )}
              <button type="button" className="button button-primary" disabled={isImporting || isReadingImport || isAiParsing || importPreview.length === 0 || (isDramaBoard ? !importSubtitle.trim() : !importTitle.trim() || (importType === 'drama' && !importSubtitle.trim()))} onClick={() => void importScreenplay()}>
                {isImporting ? 'Queuing…' : isAiParsing ? 'Analyzing…' : isDramaBoard ? 'Import as new episode' : 'Import as new project'}
              </button>
            </div>
          </section>
        </div>
      )}
      {showCreateScene && (
        <div
          className="project-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isCreatingScene) setShowCreateScene(false)
          }}
        >
          <section className="project-modal" role="dialog" aria-modal="true" aria-labelledby="create-scene-title">
            <div className="project-modal-heading">
              <div>
                <span className="project-modal-kicker">STORYBOARD</span>
                <h2 id="create-scene-title">Add scene</h2>
              </div>
              <button
                type="button"
                className="project-modal-close"
                aria-label="Close add scene dialog"
                disabled={isCreatingScene}
                onClick={() => setShowCreateScene(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <form onSubmit={(event) => void createScene(event)}>
              <label className="project-modal-name">
                SCENE TITLE
                <input
                  autoFocus
                  required
                  maxLength={200}
                  value={newSceneTitle}
                  onChange={(event) => setNewSceneTitle(event.target.value)}
                  placeholder="Scene 01"
                />
              </label>
              <label className="project-modal-name scene-act-picker">
                ADD TO ACT
                <select
                  required
                  value={newSceneActId}
                  onChange={(event) => {
                    const previousAct = actRecords.find((act) => act.id === newSceneActId)
                    const nextAct = actRecords.find((act) => act.id === event.target.value)
                    setNewSceneActId(event.target.value)
                    if (previousAct && nextAct && newSceneTitle === nextSceneTitle(previousAct)) {
                      setNewSceneTitle(nextSceneTitle(nextAct))
                    }
                  }}
                >
                  {actRecords.map((act) => <option value={act.id} key={act.id}>{act.title}</option>)}
                </select>
              </label>
              {createSceneError && <p className="project-modal-error" role="alert">{createSceneError}</p>}
              <div className="project-modal-actions">
                <button
                  className="button button-outline"
                  type="button"
                  disabled={isCreatingScene}
                  onClick={() => setShowCreateScene(false)}
                >
                  Cancel
                </button>
                <button className="button button-primary" type="submit" disabled={!newSceneTitle.trim() || !newSceneActId || isCreatingScene}>
                  {isCreatingScene ? 'Creating…' : 'Create scene'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {isCharacterBoardOpen && script && (
        <CharacterBoardModal
          key={`${script.id}:${route.episodeId || 'board'}`}
          variant={isDramaBoard ? 'drawer' : 'modal'}
          script={script}
          episodeId={isDramaEpisodeView ? route.episodeId : undefined}
          scene={scenes.find((scene) => scene.id === characterBoardSceneId)}
          onClose={closeCharacterBoard}
          onSceneCharactersChange={updateSceneCharacterIds}
        />
      )}
      {dialogueEditor && dialogueEditorScene && script && (
        <DialogueCueModal
          scene={dialogueEditorScene}
          scriptId={script.id}
          episodeId={isDramaEpisodeView ? route.episodeId : undefined}
          cue={dialogueEditorCue}
          onClose={() => setDialogueEditor(null)}
          onSave={saveDialogueCue}
          onAudioUploaded={updateDialogueCue}
        />
      )}
      {argumentOverlapEditor && argumentOverlapEditorScene && argumentOverlapEditorCues.length > 1 && (
        <ArgumentOverlapModal
          scene={argumentOverlapEditorScene}
          cues={argumentOverlapEditorCues}
          existingGroupId={argumentOverlapEditor.groupId}
          onClose={() => setArgumentOverlapEditor(null)}
          onSave={saveArgumentOverlap}
        />
      )}
    </div>
  )
}

export default App
