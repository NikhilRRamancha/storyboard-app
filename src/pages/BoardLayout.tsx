import type { ReactNode } from 'react'
import { formatTime } from '../data/timeline'
import { Icon } from '../components/StoryboardPrimitives'
import { BoardNavigation } from '../components/BoardNavigation'
import { useWorkspacePage } from './workspace-context'
import { projectFormatLabel } from '../../shared/project-formats'

export function BoardLayout({ children }: { children: ReactNode }) {
  const { view, isDramaEpisodeView, currentEpisode, script, actRecords, openCharacterBoard, addAct, openCreateScene, updateScript, activeAct, scenes, setActiveAct, setStoryboardView, wardrobeItemCount, openWardrobePage, characterCount, openCharacterPage, canEditScript, canEditCharacters } = useWorkspacePage()
  return (
    <div className="workspace-scroll">
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> VISUAL DEVELOPMENT <span className="eyebrow-line" /></div>
          <h1>{view === 'call-sheet'
            ? 'Call sheet'
            : view === 'characters'
            ? 'Character'
            : view === 'wardrobe'
              ? 'Wardrobe'
              : isDramaEpisodeView
              ? currentEpisode?.title ?? 'Episode'
              : script
                ? projectFormatLabel(script.projectType as 'movie' | 'reel' | 'drama', Boolean(script.aiVideo))
                : 'Project'} <span>Board</span></h1>
          <p className="page-subtitle">
            {view === 'call-sheet'
              ? 'Plan the shoot and individual call times.'
              : view === 'characters'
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
            disabled={!script || !canEditCharacters}
          >
            <Icon name="plus" size={17} /> Add character
          </button>
          <button
            className="button button-primary"
            onClick={() => void (actRecords.length === 0 ? addAct() : openCreateScene())}
            disabled={!script || !canEditScript || (script.projectType === 'drama' && !isDramaEpisodeView)}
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
            readOnly={!canEditScript}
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
              readOnly={!canEditScript}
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
          className={`stat-block stat-block-button ${view === 'list' && activeAct === 'ALL SCENES' ? 'stat-block-button-active' : ''}`}
          aria-label={`Show all ${scenes.length} scenes`}
          aria-pressed={view === 'list' && activeAct === 'ALL SCENES'}
          onClick={() => {
            setActiveAct('ALL SCENES')
            setStoryboardView('list')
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
        <BoardNavigation />
      </section>
      {children}
    </div>
  )
}
