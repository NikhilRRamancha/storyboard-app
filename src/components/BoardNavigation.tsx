import { useWorkspacePage } from '../pages/workspace-context'
import { Icon } from './StoryboardPrimitives'

export function BoardNavigation() {
  const { view, setStoryboardView, script } = useWorkspacePage()
  return <nav className="board-navigation" aria-label="Project boards">
    {([
      ['list', 'Scene board', 'list'],
      ['timeline', 'Conversation timeline', 'timeline'],
      ['call-sheet', 'Call sheet', 'clipboard'],
    ] as const).filter(([id]) => id !== 'call-sheet' || (script && !script.aiVideo)).map(([id, label, icon]) => (
      <button key={id} type="button" className={view === id ? 'board-navigation-active' : ''}
        aria-label={label} title={label} aria-current={view === id ? 'page' : undefined} onClick={() => setStoryboardView(id)}>
        <Icon name={icon} size={17} />
      </button>
    ))}
  </nav>
}
