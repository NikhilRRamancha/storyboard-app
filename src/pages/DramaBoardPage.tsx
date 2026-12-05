import { formatTime } from '../data/timeline'
import { Icon } from '../components/StoryboardPrimitives'
import { ImportJobCard, ShootingSettings } from '../components/ProjectControls'
import { BoardNavigation } from '../components/BoardNavigation'
import { projectPath } from '../lib/routes'
import { useWorkspacePage } from './workspace-context'

export function DramaBoardPage() {
  const { script, characters, loadError, importJobsError, importCleanupError, visibleImportJobs, openCharacterBoard, openCreateEpisode, updateScript, updateImportJob, navigateTo, openEpisode, deleteEpisode, canEditScript } = useWorkspacePage()
  if (!script || script.projectType !== 'drama') {
    return <div className="workspace-scroll projects-scroll"><p className="projects-message" role="status">Opening drama board…</p></div>
  }
  return (
    <div className="workspace-scroll projects-scroll">
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> DRAMA{script.aiVideo ? ' (AI)' : ''} BOARD <span className="eyebrow-line" /></div>
          <h1>{script.title}</h1>
          <p className="page-subtitle">Choose an episode storyboard or add a new {formatTime(script.runtimeSeconds)} episode.</p>
        </div>
        <div className="page-heading-actions">
          <button className="button button-outline" onClick={() => openCharacterBoard()}>
            <Icon name="users" size={16} /> Character board{characters.length > 0 ? ` (${characters.length})` : ''}
          </button>
          <button className="button button-primary" onClick={openCreateEpisode} disabled={!canEditScript}>
            <Icon name="plus" size={17} /> Add episode
          </button>
        </div>
      </section>
      <BoardNavigation />
      <section className="project-card drama-shooting-settings" aria-label="Project shooting settings">
        <div className="project-kicker">PROJECT SHOOTING SETTINGS</div>
        <ShootingSettings script={script} onChange={updateScript} readOnly={!canEditScript} />
      </section>
      {loadError && <p className="projects-error" role="alert">{loadError}</p>}
      {importJobsError && <p className="projects-error" role="alert">Could not load import status: {importJobsError.message}</p>}
      {importCleanupError && <p className="projects-error" role="alert">{importCleanupError}</p>}
      {script.episodes.length === 0 && visibleImportJobs.length === 0 && (
        <div className="projects-empty">
          <Icon name="film" size={24} />
          <strong>No episodes yet</strong>
          <span>Add the first episode to start building your drama board.</span>
          {canEditScript && <button className="button button-primary" onClick={openCreateEpisode}>
            <Icon name="plus" size={16} /> Add episode
          </button>}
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
              {canEditScript && <button
                className="project-list-delete"
                type="button"
                aria-label={`Delete ${episode.title}`}
                title={`Delete ${episode.title}`}
                onClick={() => void deleteEpisode(episode)}
              >
                <Icon name="trash" size={15} />
              </button>}
            </article>
          ))}
        </section>
      )}
    </div>
  )
}
