import { useState, type FormEvent } from 'react'
import type { DialogueCueRecord, SceneView } from '../types/script'

type ArgumentOverlapModalProps = {
  scene: SceneView
  cues: DialogueCueRecord[]
  existingGroupId?: string
  onClose: () => void
  onSave: (scene: SceneView, cues: DialogueCueRecord[]) => Promise<void>
}

export function ArgumentOverlapModal({
  scene,
  cues,
  existingGroupId,
  onClose,
  onSave,
}: ArgumentOverlapModalProps) {
  const [overlapStarts, setOverlapStarts] = useState<Array<number | null>>(
    () => cues.map((cue, index) => index === 0 ? null : cue.overlapStart),
  )
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const allPointsSelected = overlapStarts.slice(1).every((point) => point !== null && point !== undefined)

  const choosePoint = (index: number, textarea: HTMLTextAreaElement) => {
    const position = textarea.selectionStart
    setOverlapStarts((current) => current.map((point, cueIndex) => cueIndex === index ? position : point))
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSaving) return
    if (!allPointsSelected) {
      setError('Click each preceding line to choose where the next speaker cuts in.')
      return
    }

    const groupId = existingGroupId ?? crypto.randomUUID()
    const groupedCues = cues.map((cue, index) => ({
      ...cue,
      overlapGroupId: groupId,
      overlapStart: index === 0 ? null : overlapStarts[index],
    }))

    setIsSaving(true)
    setError('')
    try {
      await onSave(scene, groupedCues)
      onClose()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'The argument group could not be saved.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div
      className="project-modal-backdrop"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !isSaving) onClose()
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose()
      }}
    >
      <section
        className="project-modal argument-overlap-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="argument-overlap-title"
      >
        <div className="project-modal-heading">
          <div>
            <span className="project-modal-kicker">SCENE {String(scene.position + 1).padStart(2, '0')} · {scene.act}</span>
            <h2 id="argument-overlap-title">{existingGroupId ? 'Adjust argument overlap' : 'Create argument overlap'}</h2>
            <p className="character-modal-subtitle">Click the preceding line where each next speaker cuts in.</p>
          </div>
          <button type="button" className="project-modal-close" aria-label="Close argument overlap form" onClick={onClose} disabled={isSaving}>
            ×
          </button>
        </div>
        <form className="dialogue-form" onSubmit={(event) => void submit(event)}>
          <div className="argument-overlap-pairs">
            {cues.map((cue, index) => {
              if (index === 0) {
                return (
                  <div className="argument-overlap-first" key={cue.id}>
                    <span>ARGUMENT STARTS WITH</span>
                    <strong>{cue.speaker}</strong>
                    <p>{cue.line}</p>
                  </div>
                )
              }
              const previousCue = cues[index - 1]
              const overlapStart = overlapStarts[index] ?? null
              return (
                <div className="argument-overlap-pair" key={cue.id}>
                  <label htmlFor={`overlap-source-${cue.id}`}>
                    {cue.speaker} cuts into {previousCue.speaker}
                  </label>
                  <textarea
                    id={`overlap-source-${cue.id}`}
                    className="argument-overlap-source"
                    rows={Math.max(2, Math.min(5, Math.ceil(previousCue.line.length / 45)))}
                    value={previousCue.line}
                    readOnly
                    onClick={(event) => choosePoint(index, event.currentTarget)}
                    onMouseUp={(event) => choosePoint(index, event.currentTarget)}
                    onKeyUp={(event) => choosePoint(index, event.currentTarget)}
                    aria-label={`Click the text from ${previousCue.speaker} where ${cue.speaker} starts speaking`}
                  />
                  <p className="argument-overlap-hint">Click where {cue.speaker} starts speaking.</p>
                  {overlapStart !== null && (
                    <div className="argument-overlap-preview" aria-live="polite">
                      <span>{previousCue.line.slice(0, overlapStart)}</span>
                      {overlapStart < previousCue.line.length && <span className="argument-overlap-ellipsis">…</span>}
                      <strong>{cue.speaker} cuts in here</strong>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {error && <p className="project-modal-error" role="alert">{error}</p>}
          <div className="project-modal-actions">
            <button type="submit" className="button button-primary" disabled={isSaving || !allPointsSelected}>
              {isSaving ? 'Saving…' : existingGroupId ? 'Save overlap points' : 'Create argument group'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
