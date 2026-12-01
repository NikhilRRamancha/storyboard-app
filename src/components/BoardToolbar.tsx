import { Icon } from './StoryboardPrimitives'
import { useWorkspacePage } from '../pages/workspace-context'

export function BoardToolbar() {
  const { view, activeAct, loadError, isLoading, script, search, setSearch } = useWorkspacePage()
  return (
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
  )
}

export function BoardFooter() {
  return <footer className="board-footer">A LIVING DOCUMENT <span>·</span> Keep adding detail as the story takes shape.</footer>
}
