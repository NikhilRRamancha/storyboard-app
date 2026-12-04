import { cameraOptions, lensOptions, pictureOptions } from '../../shared/shooting-options'
import type { ImportJob } from '../../shared/import-jobs'
import type { ScriptPatch, ScriptRecord } from '../types/script'

export function ImportJobCard({ job, onRetry, onDismiss, onOpen }: {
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

export function ShootingSettings({ script, onChange, readOnly = false }: { script: ScriptRecord | null; onChange: (patch: ScriptPatch) => void; readOnly?: boolean }) {
  return (
    <div className="shooting-settings">
      <label className="project-setting">
        CAMERA
        <select value={script?.camera ?? ''} disabled={!script || readOnly} onChange={(event) => onChange({ camera: event.target.value })}>
          <option value="">Not selected</option>
          {cameraOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
      <label className="project-setting">
        LENS
        <select value={script?.lens ?? ''} disabled={!script || readOnly} onChange={(event) => onChange({ lens: event.target.value })}>
          <option value="">Not selected</option>
          {lensOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
      <label className="project-setting">
        PICTURE DIMENSIONS
        <select value={script?.pictureFormat ?? ''} disabled={!script || readOnly} onChange={(event) => onChange({ pictureFormat: event.target.value })}>
          <option value="">Not selected</option>
          {pictureOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
    </div>
  )
}
