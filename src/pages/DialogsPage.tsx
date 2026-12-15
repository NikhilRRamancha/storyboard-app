import { useCallback, useEffect, useRef, useState } from 'react'
import { previsGenerationSchema, savedPrevisResponseSchema, type PrevisGeneration, type SavedPrevisResponse } from '../../shared/previs'
import { ApiError, apiRequest } from '../lib/api'
import { toPrevisScene } from '../lib/previs'
import type { SceneView } from '../types/script'
import { BoardFooter, BoardToolbar } from '../components/BoardToolbar'
import { SceneWritingMode } from '../components/SceneWritingMode'
import { ScenePreviewDialog } from '../components/ScenePreviewDialog'
import { SceneDirectionDialog } from '../components/SceneDirectionDialog'
import { Icon } from '../components/StoryboardPrimitives'
import { TimelineView } from '../components/TimelineView'
import { BoardLayout } from './BoardLayout'
import { useWorkspacePage } from './workspace-context'

export function DialogsPage() {
  const {
    script, loadError, filteredScenes, scenes, speakers, characters,
    updateSceneVoice, busyVoiceScenes, sceneVoiceError,
    editDialogue, removeDialogue, reorderDialogue, createArgumentOverlap,
    editArgumentOverlap, ungroupArgument, saveSceneActions, saveSceneElements, saveDialogueCue,
    openSceneAssistant, canEditScript, selectedScene, route,
  } = useWorkspacePage()
  const canPreviewScene = canEditScript && script?.aiVideo === true
  const [writingSceneId, setWritingSceneId] = useState<string | null>(null)
  const [directionScene, setDirectionScene] = useState<{ scene: SceneView; projectId: string; episodeId: string } | null>(null)
  const [preview, setPreview] = useState<{
    scene: SceneView; projectId: string; episodeId: string
    generation?: PrevisGeneration; saved?: SavedPrevisResponse; error: string; cloudError: string; savedMode: boolean; generating: boolean
  } | null>(null)
  const previewRequestRef = useRef<AbortController | null>(null)
  const closePreview = useCallback(() => {
    previewRequestRef.current?.abort()
    previewRequestRef.current = null
    setPreview(null)
  }, [])
  useEffect(() => () => {
    previewRequestRef.current?.abort()
    previewRequestRef.current = null
  }, [script?.id, route.episodeId, canPreviewScene])
  const openPreview = async (scene: SceneView, savedMode = false) => {
    if (!script || !canPreviewScene || previewRequestRef.current) return
    const controller = new AbortController()
    previewRequestRef.current = controller
    const scope = { scene, projectId: script.id, episodeId: route.episodeId }
    setPreview({ ...scope, error: '', cloudError: '', savedMode, generating: !savedMode })
    const loadSaved = async () => {
      const params = new URLSearchParams({ scriptId: script.id, sceneId: scene.id })
      if (route.episodeId) params.set('episodeId', route.episodeId)
      try {
        const response = await apiRequest<unknown>(`/api/scene-previews?${params}`, { signal: controller.signal })
        return { saved: savedPrevisResponseSchema.parse(response), cloudError: '' }
      } catch (error) {
        if (!savedMode && error instanceof ApiError && error.status === 404) return { saved: undefined, cloudError: '' }
        return { saved: undefined, cloudError: error instanceof Error ? error.message : 'The cloud preview could not be loaded.' }
      }
    }
    try {
      if (savedMode) {
        const loaded = await loadSaved()
        if (previewRequestRef.current === controller) setPreview({ ...scope, ...loaded, error: loaded.cloudError, savedMode, generating: false })
        return
      }
      const generationRequest = apiRequest<unknown>('/api/ai-scene-previs', {
        method: 'POST', signal: controller.signal,
        body: JSON.stringify({
          scriptId: script.id, sceneId: scene.id, episodeId: route.episodeId || undefined,
          scene: toPrevisScene(scene, script, characters),
        }),
      })
      const [response, loaded] = await Promise.all([generationRequest, loadSaved()])
      const generation = previsGenerationSchema.parse(response)
      if (previewRequestRef.current === controller) setPreview({ ...scope, ...loaded, generation, error: '', savedMode, generating: false })
    } catch (error) {
      if (previewRequestRef.current === controller) {
        setPreview({ ...scope, cloudError: '', savedMode, generating: false, error: error instanceof Error ? error.message : 'The scene could not be translated into a 3D preview.' })
      }
    } finally {
      if (previewRequestRef.current === controller) previewRequestRef.current = null
    }
  }
  const activePreview = canPreviewScene && preview?.projectId === script?.id && preview?.episodeId === route.episodeId ? preview : null
  const openDirectedPreview = async (scene: SceneView, generation: PrevisGeneration) => {
    if (!script || activePreview || previewRequestRef.current) {
      window.alert('Close the open 3D preview before opening the directed preview.')
      return
    }
    const controller = new AbortController()
    previewRequestRef.current = controller
    const scope = { scene, projectId: script.id, episodeId: route.episodeId }
    setDirectionScene(null)
    setPreview({ ...scope, error: '', cloudError: '', savedMode: true, generating: false })
    const params = new URLSearchParams({ scriptId: script.id, sceneId: scene.id })
    if (route.episodeId) params.set('episodeId', route.episodeId)
    let saved: SavedPrevisResponse | undefined
    let cloudError = ''
    try {
      saved = savedPrevisResponseSchema.parse(await apiRequest<unknown>(`/api/scene-previews?${params}`, { signal: controller.signal }))
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) cloudError = error instanceof Error ? error.message : 'The cloud preview could not be loaded.'
    } finally {
      if (previewRequestRef.current === controller) {
        setPreview({ ...scope, generation, saved, error: '', cloudError, savedMode: false, generating: false })
        previewRequestRef.current = null
      }
    }
  }

  if (!script && !loadError) return <div className="workspace-scroll"><p className="projects-message" role="status">Opening project…</p></div>
  return (
    <BoardLayout>
      <BoardToolbar />
      <TimelineView
        scenes={filteredScenes}
        allScenes={scenes}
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
        onPreviewScene={canPreviewScene ? (scene) => void openPreview(scene) : undefined}
        onDirectScene={canPreviewScene ? (scene) => {
          if (activePreview) {
            window.alert('Close the open 3D preview before directing a scene. Your preview will not be replaced.')
            return
          }
          setDirectionScene({ scene, projectId: script!.id, episodeId: route.episodeId })
        } : undefined}
        onOpenSavedPreview={canPreviewScene ? (scene) => void openPreview(scene, true) : undefined}
        readOnly={!canEditScript}
      />
      <BoardFooter />
      {script && canEditScript && <button
        className="button button-primary scene-writing-launcher"
        type="button"
        disabled={scenes.length === 0}
        aria-haspopup="dialog"
        onClick={() => setWritingSceneId(selectedScene?.id ?? filteredScenes[0]?.id ?? scenes[0]?.id ?? '')}
      >
        <Icon name="edit" size={18} /> Writing mode
      </button>}
      {script && canEditScript && <SceneWritingMode
        key={`${script.id}:${route.episodeId}`}
        open={writingSceneId !== null}
        initialSceneId={writingSceneId ?? ''}
        scenes={scenes}
        characters={characters}
        onClose={() => setWritingSceneId(null)}
        onSaveDialogue={saveDialogueCue}
        onSaveActions={saveSceneActions}
        onSaveElements={saveSceneElements}
      />}
      {script && canPreviewScene && activePreview && <ScenePreviewDialog
        key={`${script.id}:${route.episodeId}:${activePreview.scene.id}`}
        scene={activePreview.scene}
        script={script}
        characters={characters}
        episodeId={route.episodeId}
        generation={activePreview.generation}
        saved={activePreview.saved}
        cloudError={activePreview.cloudError}
        savedMode={activePreview.savedMode}
        generating={activePreview.generating}
        generationError={activePreview.error}
        onRetryGeneration={() => void openPreview(activePreview.scene)}
        onClose={closePreview}
      />}
      {script && canPreviewScene && directionScene?.projectId === script.id && directionScene.episodeId === route.episodeId && <SceneDirectionDialog
        key={`${script.id}:${route.episodeId}:${directionScene.scene.id}`}
        scriptId={script.id}
        sceneId={directionScene.scene.id}
        episodeId={route.episodeId || undefined}
        onClose={() => setDirectionScene(null)}
        onPreview={(generation) => void openDirectedPreview(directionScene.scene, generation)}
      />}
    </BoardLayout>
  )
}
