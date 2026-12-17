import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { getSceneCharacters } from '../lib/sceneCharacters'
import { emptyWritingDraft, saveWritingEntry, sceneWritingBlocks, type WritingDraft, type WritingEntryType } from '../lib/scene-writing'
import type { CharacterRecord, DialogueCueRecord, SceneAction, SceneElement, SceneView } from '../types/script'
import { Icon } from './StoryboardPrimitives'

const entryTypes: { value: WritingEntryType; label: string }[] = [
  { value: 'dialogue', label: 'Dialogue' },
  { value: 'action', label: 'Action' },
  { value: 'subheader', label: 'Subheader' },
  { value: 'shot', label: 'Shot' },
  { value: 'intercut', label: 'Intercut' },
]

export function SceneWritingMode({
  open, scenes, initialSceneId, characters, onClose, onSaveDialogue, onSaveActions, onSaveElements,
}: {
  open: boolean
  scenes: SceneView[]
  initialSceneId: string
  characters: CharacterRecord[]
  onClose: () => void
  onSaveDialogue: (scene: SceneView, cue: DialogueCueRecord) => Promise<DialogueCueRecord>
  onSaveActions: (scene: SceneView, actions: SceneAction[]) => Promise<boolean>
  onSaveElements: (sceneId: string, elements: SceneElement[]) => Promise<boolean>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const scriptRef = useRef<HTMLDivElement>(null)
  const savingRef = useRef(false)
  const [sceneId, setSceneId] = useState(initialSceneId)
  const [drafts, setDrafts] = useState<Record<string, WritingDraft>>({})
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const scene = scenes.find((item) => item.id === sceneId) ?? scenes.find((item) => item.id === initialSceneId) ?? scenes[0]
  const draft = scene ? drafts[scene.id] ?? emptyWritingDraft : emptyWritingDraft

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setSceneId(initialSceneId)
      setError('')
      setStatus('')
      dialog.showModal()
      textRef.current?.focus()
    } else if (!open && dialog.open) dialog.close()
  }, [open, initialSceneId])

  const updateDraft = (patch: Partial<WritingDraft>) => {
    if (!scene) return
    setDrafts((current) => ({ ...current, [scene.id]: { ...(current[scene.id] ?? emptyWritingDraft), ...patch } }))
    setError('')
    setStatus('')
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!scene || savingRef.current) return
    savingRef.current = true
    setIsSaving(true)
    setError('')
    setStatus('')
    try {
      await saveWritingEntry(scene, draft, characters, {
        dialogue: onSaveDialogue, actions: onSaveActions, elements: onSaveElements,
      })
      setDrafts((current) => ({
        ...current,
        [scene.id]: { ...draft, text: '', delivery: '' },
      }))
      setStatus('Added to scene.')
      requestAnimationFrame(() => {
        textRef.current?.focus()
        scriptRef.current?.scrollTo({ top: scriptRef.current.scrollHeight })
      })
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'The entry could not be saved. Your text has been kept.')
    } finally {
      savingRef.current = false
      setIsSaving(false)
    }
  }

  const sceneCast = scene ? getSceneCharacters(scene, characters) : []
  const otherCast = characters.filter((character) => !sceneCast.some((item) => item.id === character.id))
  const maxLength = draft.type === 'dialogue' ? 10000 : draft.type === 'action' ? 5000 : 300

  return (
    <dialog
      ref={dialogRef}
      className="scene-writing-mode"
      aria-labelledby="scene-writing-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          if (!savingRef.current) onClose()
        }
      }}
      onCancel={(event) => {
        event.preventDefault()
        if (!savingRef.current) onClose()
      }}
    >
      <header className="scene-writing-header">
        <div>
          <span className="timeline-eyebrow">WRITING MODE</span>
          <h2 id="scene-writing-title">{scene?.title ?? 'Scene writing'}</h2>
        </div>
        <label className="scene-writing-scene-picker">
          <span>Scene</span>
          <select className="form-control" value={scene?.id ?? ''} disabled={isSaving} onChange={(event) => {
            setSceneId(event.target.value)
            setError('')
            setStatus('')
            scriptRef.current?.scrollTo({ top: 0 })
          }}>
            {scenes.map((item) => <option key={item.id} value={item.id}>{item.act} · {item.title}</option>)}
          </select>
        </label>
        <button className="button button-outline" type="button" disabled={isSaving} onClick={onClose}>
          <Icon name="close" size={16} /> Exit writing mode
        </button>
      </header>

      <div className="scene-writing-script" ref={scriptRef} tabIndex={0} aria-label="Full scene script">
        {scene ? <article className="scene-writing-page">
          <p className="scene-writing-slug">{[
            scene.sceneNumber || String(scene.position + 1).padStart(2, '0'),
            scene.setting, scene.location, scene.timeOfDay,
          ].filter(Boolean).join(' · ')}</p>
          {sceneCast.length > 0 && <p className="scene-writing-cast">CAST · {sceneCast.map((character) => character.name).join(', ')}</p>}
          {scene.locationDescription && <p>{scene.locationDescription}</p>}
          {scene.transitionIn && <p className="scene-writing-transition">{scene.transitionIn}</p>}
          {scene.action && <p>{scene.action}</p>}
          {scene.elements?.map((element, index) => <div className="scene-writing-element" key={element.id ?? index}>
            <span>{element.type}</span><p>{element.text}</p>
          </div>)}
          {sceneWritingBlocks(scene).map((block, index) => block.type === 'action'
            ? <p key={`action-${index}`}>{block.action.text}</p>
            : <Fragment key={block.cue.id}>
              <div className="scene-writing-dialogue">
                <h3>{block.cue.speaker}{block.cue.extension && ` (${block.cue.extension})`}</h3>
                {block.cue.delivery && <p className="scene-writing-parenthetical">({block.cue.delivery})</p>}
                <p>{block.cue.line}</p>
                {block.cue.overlapGroupId && <span className="scene-writing-overlap">Overlapping dialogue{block.cue.overlapStart !== null ? ` · enters at character ${block.cue.overlapStart}` : ''}</span>}
                {block.cue.audioUrl && <audio controls preload="none" src={block.cue.audioUrl} aria-label={`Audio sample for ${block.cue.speaker}`} />}
              </div>
            </Fragment>)}
          {scene.transitionOut && <p className="scene-writing-transition">{scene.transitionOut}</p>}
          {!scene.action && !scene.dialogueCues.length && !scene.actions?.length && !scene.elements?.length && (
            <p className="scene-writing-empty">Your scene starts here. Add dialogue or a script element below.</p>
          )}
        </article> : <p className="scene-writing-empty">Add a scene to start writing.</p>}
      </div>

      <form className="scene-writing-composer" onSubmit={(event) => void submit(event)} aria-busy={isSaving}>
        <div className="scene-writing-composer-inner">
          <fieldset disabled={isSaving || !scene}>
            <div className="scene-writing-controls">
              <label>
                Script element
                <select className="form-control" value={draft.type} onChange={(event) => {
                  const type = entryTypes.find((item) => item.value === event.target.value)?.value
                  if (type) updateDraft({ type })
                }}>
                  {entryTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              {draft.type === 'dialogue' && <>
                <label>
                  Speaking cast member
                  <select className="form-control" required value={draft.characterId} onChange={(event) => updateDraft({ characterId: event.target.value })}>
                    <option value="">Choose cast member</option>
                    {sceneCast.length > 0 && <optgroup label="In this scene">
                      {sceneCast.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
                    </optgroup>}
                    {otherCast.length > 0 && <optgroup label="Other project cast">
                      {otherCast.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
                    </optgroup>}
                  </select>
                </label>
                <label>
                  Extension
                  <select className="form-control" value={draft.extension} onChange={(event) => updateDraft({ extension: event.target.value })}>
                    <option value="">None</option>
                    {['V.O.', 'O.S.', 'O.C.', "CONT'D", 'FILTERED'].map((extension) => <option key={extension} value={extension}>{extension}</option>)}
                  </select>
                </label>
                <label>
                  Parenthetical
                  <input className="form-control" value={draft.delivery} maxLength={10000} placeholder="e.g. quietly" onChange={(event) => updateDraft({ delivery: event.target.value })} />
                </label>
              </>}
            </div>
            {draft.type === 'dialogue' && characters.length === 0 && <p className="scene-writing-hint">Add cast on the character board to write dialogue, or choose Action to describe the scene.</p>}
            {draft.type !== 'dialogue' && draft.type !== 'action' && <p className="scene-writing-hint">Subheaders, shots, and intercuts appear before the dialogue, matching the scene's existing script structure.</p>}
            <label className="scene-writing-text">
              {draft.type === 'dialogue' ? 'Spoken dialogue' : 'Script text'}
              <textarea
                ref={textRef}
                className="form-control"
                required
                rows={3}
                value={draft.text}
                maxLength={maxLength}
                placeholder={draft.type === 'dialogue' ? 'What does this cast member say?' : 'Describe what happens in the scene...'}
                onChange={(event) => updateDraft({ text: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }
                }}
              />
            </label>
            <div className="scene-writing-submit">
              <span className="scene-writing-hint">Ctrl/Cmd + Enter to add · Unfinished text stays when you close this mode.</span>
              <button className="button button-primary" type="submit" disabled={!draft.text.trim() || draft.text.trim().length > maxLength || (draft.type === 'dialogue' && !characters.some((character) => character.id === draft.characterId))}>
                <Icon name="plus" size={16} /> {isSaving ? 'Adding...' : 'Add to scene'}
              </button>
            </div>
          </fieldset>
          {error && <p className="project-modal-error" role="alert">{error}</p>}
          <p className="scene-writing-status" role="status">{status}</p>
        </div>
      </form>
    </dialog>
  )
}
