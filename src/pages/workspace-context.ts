import { useOutletContext } from 'react-router-dom'
import type { Dispatch, SetStateAction } from 'react'
import type { ImportJob } from '../../shared/import-jobs'
import type { ProjectRoute } from '../lib/routes'
import type { ActRecord, CharacterRecord, DialogueCueRecord, EpisodeRecord, SceneAction, SceneElement, SceneView, ScriptPatch, ScriptRecord, ScriptSummary } from '../types/script'

export type WorkspacePageContext = {
  user: { name: string; email: string }
  route: ProjectRoute
  script: ScriptRecord | null
  scripts: ScriptSummary[]
  characters: CharacterRecord[]
  canEditScript: boolean
  canEditCharacters: boolean
  canEditWardrobe: boolean
  canEditCallSheet: boolean
  isDramaBoard: boolean
  isDramaEpisodeView: boolean
  currentEpisode: EpisodeRecord | undefined
  loadError: string
  importJobsError: Error | null
  importCleanupError: string
  visibleImportJobs: ImportJob[]
  isLoading: boolean
  view: 'list' | 'timeline' | 'call-sheet' | 'characters' | 'wardrobe'
  activeAct: string
  setActiveAct: Dispatch<SetStateAction<string>>
  search: string
  setSearch: Dispatch<SetStateAction<string>>
  scenes: SceneView[]
  filteredScenes: SceneView[]
  selectedScene: SceneView | undefined
  selectedId: string
  toggleSelectedId: (id: string) => void
  actRecords: ActRecord[]
  speakers: string[]
  updateSceneVoice: (scene: SceneView, voice: string | CharacterRecord, remove?: boolean) => Promise<boolean>
  busyVoiceScenes: string[]
  sceneVoiceError: string
  openSceneAssistant?: (sceneId: string) => void
  wardrobeItemCount: number
  characterCount: number
  navigateTo: (path: string) => void
  updateScript: (patch: ScriptPatch) => void
  updateImportJob: (job: ImportJob, method: 'PATCH' | 'DELETE', withoutAi?: boolean) => Promise<void>
  openCreateProject: () => void
  openCreateEpisode: () => void
  openCreateScene: () => void
  openCharacterBoard: (sceneId?: string) => void
  openCharacterPage: () => void
  openWardrobePage: () => void
  openScript: (id: string) => void
  openEpisode: (episode: EpisodeRecord) => void
  deleteProject: (id: string, title: string) => Promise<void>
  deleteEpisode: (episode: EpisodeRecord) => Promise<void>
  addAct: () => Promise<ActRecord | undefined>
  setStoryboardView: (view: 'list' | 'timeline' | 'call-sheet') => void
  editDialogue: (scene: SceneView, cue?: DialogueCueRecord) => void
  removeDialogue: (scene: SceneView, cue: DialogueCueRecord) => Promise<void>
  reorderDialogue: (scene: SceneView, sourceCueId: string, targetCueId: string, insertAfter: boolean) => Promise<void>
  createArgumentOverlap: (scene: SceneView, sourceCueId: string, targetCueId: string) => void
  editArgumentOverlap: (scene: SceneView, groupId: string) => void
  ungroupArgument: (scene: SceneView, groupId: string) => Promise<void>
  saveSceneActions: (scene: SceneView, actions: SceneAction[]) => Promise<boolean>
  saveSceneElements: (sceneId: string, elements: SceneElement[]) => Promise<boolean>
  saveDialogueCue: (scene: SceneView, cue: DialogueCueRecord) => Promise<DialogueCueRecord>
}

export function useWorkspacePage() {
  return useOutletContext<WorkspacePageContext>()
}
