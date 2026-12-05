import { Icon, Photo } from '../components/StoryboardPrimitives'
import { BoardFooter, BoardToolbar } from '../components/BoardToolbar'
import { WardrobePage } from '../components/WardrobeViews'
import { BoardLayout } from './BoardLayout'
import { useWorkspacePage } from './workspace-context'

export function StoryboardPage() {
  const { view, script, loadError, search, filteredScenes, isDramaEpisodeView, selectedScene, selectedId, toggleSelectedId, actRecords, openCreateProject, addAct, openCreateScene, canEditScript, canEditWardrobe } = useWorkspacePage()
  if (!script && !loadError) return <div className="workspace-scroll"><p className="projects-message" role="status">Opening project…</p></div>
  return (
    <BoardLayout>
      {view === 'wardrobe' && script ? <WardrobePage script={script} readOnly={!canEditWardrobe} /> : <>
        <BoardToolbar />
        <section className="scene-board scene-board-list">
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
              {script && canEditScript && !search && actRecords.length === 0 && (
                <button className="button button-primary" onClick={() => void addAct()}>Add act</button>
              )}
              {script && canEditScript && !search && actRecords.length > 0 && (
                <button className="button button-primary" onClick={openCreateScene}>Add scene</button>
              )}
            </div>
          )}
        </section>
        <BoardFooter />
      </>}
    </BoardLayout>
  )
}
