import { BoardFooter, BoardToolbar } from '../components/BoardToolbar'
import { TimelineView } from '../components/TimelineView'
import { BoardLayout } from './BoardLayout'
import { useWorkspacePage } from './workspace-context'

export function DialogsPage() {
  const {
    script, loadError, filteredScenes, scenes, isDramaEpisodeView, speakers, characters,
    updateSceneVoice, busyVoiceScenes, sceneVoiceError,
    editDialogue, removeDialogue, reorderDialogue, createArgumentOverlap,
    editArgumentOverlap, ungroupArgument, saveSceneActions, openSceneAssistant, canEditScript,
  } = useWorkspacePage()

  if (!script && !loadError) return <div className="workspace-scroll"><p className="projects-message" role="status">Opening project…</p></div>
  return (
    <BoardLayout>
      <BoardToolbar />
      <TimelineView
        scenes={filteredScenes}
        allScenes={scenes}
        runtimeSeconds={script?.runtimeSeconds ?? 7200}
        runtimeLabel={isDramaEpisodeView ? 'EPISODE RUNTIME' : 'FEATURE RUNTIME'}
        speakers={speakers}
        characters={characters}
        onUpdateSceneVoice={updateSceneVoice}
        busyVoiceScenes={busyVoiceScenes}
        sceneVoiceError={sceneVoiceError}
        onEditDialogue={editDialogue}
        onDeleteDialogue={removeDialogue}
        onReorderDialogue={reorderDialogue}
        onCreateOverlapGroup={createArgumentOverlap}
        onEditOverlapGroup={editArgumentOverlap}
        onUngroupOverlapGroup={ungroupArgument}
        onSaveActions={saveSceneActions}
        onAskAi={openSceneAssistant}
        readOnly={!canEditScript}
      />
      <BoardFooter />
    </BoardLayout>
  )
}
