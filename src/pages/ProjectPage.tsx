import { DramaBoardPage } from './DramaBoardPage'
import { StoryboardPage } from './StoryboardPage'
import { useWorkspacePage } from './workspace-context'

export function ProjectPage() {
  const { isDramaBoard } = useWorkspacePage()
  return isDramaBoard ? <DramaBoardPage /> : <StoryboardPage />
}
