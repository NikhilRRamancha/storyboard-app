import {
  movePrevisCut, removePrevisShot, shotAtTime, splitPrevisShot, type PrevisDocument,
} from '../../../shared/previs'

export function ShotTimeline({ document, time, onChange, onSeek, onError }: {
  document: PrevisDocument
  time: number
  onChange: (document: PrevisDocument) => void
  onSeek: (time: number) => void
  onError: (message: string) => void
}) {
  const current = shotAtTime(document, time)
  const cutTime = Math.round(time * 10) / 10
  const apply = (update: () => PrevisDocument) => {
    try { onChange(update()) }
    catch (error) { onError(error instanceof Error ? error.message : 'The shot change could not be applied.') }
  }
  return <section className="shot-timeline" aria-label="Shot timeline">
    <div className="shot-timeline-heading">
      <h2>Shot timeline</h2>
      <button
        disabled={document.shots.length >= 500 || cutTime <= current.start || cutTime >= current.end}
        onClick={() => apply(() => splitPrevisShot(document, cutTime, crypto.randomUUID()))}
      >Cut to selected camera at {cutTime.toFixed(1)}s</button>
    </div>
    <p className="shot-timeline-help">Select a camera, then cut at the playhead. Shots cover the entire scene. Removing a shot extends its neighbor.</p>
    <div className="shot-track" aria-label="Shot overview">
      {document.shots.map((shot, index) => <button
        key={shot.id}
        style={{ flexGrow: shot.end - shot.start }}
        aria-current={shot.id === current.id ? 'true' : undefined}
        aria-label={`Go to shot ${index + 1} at ${shot.start} seconds`}
        title={`${shot.start.toFixed(1)}-${shot.end.toFixed(1)}s: ${shot.description || `Shot ${index + 1}`}`}
        onClick={() => onSeek(shot.start)}
      >{index + 1}</button>)}
    </div>
    <ol className="shot-list">
      {document.shots.map((shot, index) => <li key={shot.id} aria-current={shot.id === current.id ? 'true' : undefined}>
        <button className="shot-seek" onClick={() => onSeek(shot.start)} aria-label={`Preview shot ${index + 1}`}>
          Shot {index + 1}{shot.id === current.id ? ' · Current' : ''}
        </button>
        <label className="field-label">Start (s)<input
          aria-label={`Shot ${index + 1} start`}
          type="number" step="any"
          min={index === 0 ? 0 : document.shots[index - 1].start}
          max={shot.end}
          value={shot.start}
          disabled={index === 0}
          onChange={(event) => {
            if (event.target.value === '' || !event.target.validity.valid) return
            const start = event.currentTarget.valueAsNumber
            apply(() => movePrevisCut(document, shot.id, start))
          }}
        /></label>
        <span className="shot-end">End {shot.end.toFixed(1)}s</span>
        <label className="field-label shot-camera">Camera<select
          aria-label={`Shot ${index + 1} camera`}
          value={shot.cameraId}
          onChange={(event) => onChange({
            ...document, shots: document.shots.map((item) => item.id === shot.id ? { ...item, cameraId: event.target.value } : item),
          })}
        >{document.cameras.map((camera) => <option key={camera.id} value={camera.id}>{camera.name}</option>)}</select></label>
        <label className="field-label shot-notes">Framing / action<input
          aria-label={`Shot ${index + 1} description`}
          maxLength={1000} value={shot.description} placeholder="e.g. Close-up as Alex turns"
          onChange={(event) => onChange({
            ...document, shots: document.shots.map((item) => item.id === shot.id ? { ...item, description: event.target.value } : item),
          })}
        /></label>
        <button
          disabled={document.shots.length === 1}
          aria-label={`Remove shot ${index + 1}`}
          onClick={() => apply(() => removePrevisShot(document, shot.id))}
        >Remove</button>
      </li>)}
    </ol>
  </section>
}
