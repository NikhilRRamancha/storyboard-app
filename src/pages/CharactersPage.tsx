import { CharacterListPage } from '../components/CharacterBoardModal'
import { BoardLayout } from './BoardLayout'
import { DramaBoardPage } from './DramaBoardPage'
import { useWorkspacePage } from './workspace-context'

export function CharactersPage() {
  const { isDramaBoard, script, loadError, route, openWardrobePage, canEditCharacters, canEditWardrobe } = useWorkspacePage()
  if (isDramaBoard) return <DramaBoardPage />
  if (!script && !loadError) {
    return <div className="workspace-scroll"><p className="projects-message" role="status">Opening project…</p></div>
  }
  return (
    <BoardLayout>
      {script && <CharacterListPage script={script} episodeId={route.episodeId || undefined} onOpenWardrobe={openWardrobePage} readOnly={!canEditCharacters} canEditWardrobe={canEditWardrobe} />}
    </BoardLayout>
  )
}
