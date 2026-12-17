import { formatTime } from '../data/timeline'
import { Icon } from '../components/StoryboardPrimitives'
import { ImportJobCard } from '../components/ProjectControls'
import { projectPath, projectSettingsPath } from '../lib/routes'
import { useWorkspacePage } from './workspace-context'
import { WorkspacePicker } from '../components/WorkspaceSelection'
import { useWorkspaceSelection } from '../lib/workspace-selection'
import { projectFormatLabel } from '../../shared/project-formats'

export function ProjectsPage() {
  const { scripts, loadError, importJobsError, importCleanupError, visibleImportJobs, isLoading, openCreateProject, updateImportJob, navigateTo, openScript, deleteProject } = useWorkspacePage()
  const { selected } = useWorkspaceSelection()
  return (
    <div className="workspace-scroll projects-scroll">
      <WorkspacePicker />
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> YOUR WORKSPACE <span className="eyebrow-line" /></div>
          <h1>All projects</h1>
          <p className="page-subtitle">Open a storyboard or start a new project.</p>
        </div>
        <button className="button button-primary" onClick={openCreateProject} disabled={!selected}>
          <Icon name="plus" size={17} /> New project
        </button>
      </section>
      {loadError && <p className="projects-error" role="alert">{loadError}</p>}
      {importJobsError && <p className="projects-error" role="alert">Could not load import status: {importJobsError.message}</p>}
      {importCleanupError && <p className="projects-error" role="alert">{importCleanupError}</p>}
      {isLoading && scripts.length === 0 && <p className="projects-message" role="status">Loading projects…</p>}
      {!isLoading && !loadError && scripts.length === 0 && visibleImportJobs.length === 0 && (
        <div className="projects-empty">
          <Icon name="film" size={24} />
          <strong>No projects yet</strong>
          <span>Create a project to begin building a storyboard.</span>
          <button className="button button-primary" onClick={openCreateProject} disabled={!selected}>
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
              <button className="project-list-item" disabled={item.isOwner === false && !item.canViewProject} onClick={() => openScript(item.id)}>
                <span className="project-list-topline">
                  <span>{projectFormatLabel(item.projectType as 'movie' | 'reel' | 'drama', Boolean(item.aiVideo)).toUpperCase()}</span>
                  <span>{item.projectType === 'drama' ? `${formatTime(item.runtimeSeconds)} / episode` : `${formatTime(item.runtimeSeconds)} runtime`}</span>
                </span>
                <strong>{item.title}</strong>
                <span className="project-list-logline">{item.canViewProject === false ? 'Project management only.' : item.logline || 'No logline added yet.'}</span>
                <span className="project-list-open">{item.canViewProject === false ? 'No available project view' : 'Open project'} <Icon name="arrow" size={14} /></span>
              </button>
              {item.isOwner !== false && <button
                className="project-list-delete"
                type="button"
                aria-label={`Delete project ${item.title}`}
                title={`Delete project ${item.title}`}
                onClick={() => void deleteProject(item.id, item.title)}
              >
                <Icon name="trash" size={15} />
              </button>}
              {item.canManageProject && <button type="button" className="button button-outline project-list-settings" onClick={() => navigateTo(projectSettingsPath(item.id))}>Settings</button>}
            </article>
          ))}
        </section>
      )}
    </div>
  )
}
