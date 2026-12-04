import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type SetStateAction } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import './App.css'
import { Icon, Photo } from './components/StoryboardPrimitives'
import type { WorkspacePageContext } from './pages/workspace-context'
import { apiRequest } from './lib/api'
import { authClient } from './lib/auth-client'
import { characterKeys, hasImportedResult, importJobsKey, scriptKeys, useAiSettings, useCharacters, useImportJobs, useProjectAccess, useScript, useScripts, useWardrobe, wardrobeKeys } from './hooks/queries'
import { characterHasDialogue, getSceneCharacters, resolveSpeakerCharacter } from './lib/sceneCharacters'
import type { DialogueDraft, SceneDraft } from './lib/assistant-blocks'
import { updateScriptScene } from './lib/script-scenes'
import { useWorkspaceStore } from './stores/workspace'
import { useAiStore } from './stores/ai'
import { ArgumentOverlapModal } from './components/ArgumentOverlapModal'
import { CharacterBoardModal } from './components/CharacterBoardModal'
import { getSceneWardrobeIds } from './components/WardrobeViews'
import { DialogueCueModal } from './components/DialogueCueModal'
import { AssistantPanel } from './components/AssistantPanel'
import { SaveOverlay } from './components/SaveOverlay'
import { ShootingSettings } from './components/ProjectControls'
import { callSheetPath, characterBoardPath, dialogsPath, projectPath, resolveProjectRoute } from './lib/routes'
import type { ActRecord, CharacterRecord, DialogueCueRecord, EpisodeRecord, ProjectType, SceneAction, SceneElement, SceneRecord, SceneView, ScriptPatch, ScriptRecord, ScriptSummary } from './types/script'
import { parseScreenplay, type ParsedScene } from './lib/screenplay'
import { maxAiScriptScenes, parseAiScript } from './lib/ai-script-parse'
import type { ImportJob } from '../shared/import-jobs'
import { getAssistantScreen } from '../shared/assistant-context'
import { cameraOptions } from '../shared/shooting-options'
import { dialogueCharacterIds } from '../shared/dialogue-characters'
import { projectFormatOptions, projectFormatValue } from '../shared/project-formats'
import { emptyVisualBlueprint, visualBlueprintFields } from '../shared/visual-blueprint'
import { resolveAssistantCharacters } from './lib/assistant-characters'
import { useWorkspaceSelection } from './lib/workspace-selection'

const EMPTY_ACTS: ActRecord[] = []
const EMPTY_IMPORT_JOBS: ImportJob[] = []
const EMPTY_CHARACTERS: CharacterRecord[] = []

function toRomanNumeral(number: number) {
  if (!Number.isInteger(number) || number < 1) throw new RangeError('Roman numerals require a positive integer.')
  const numerals: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ]
  let remainder = number
  let result = ''
  for (const [value, numeral] of numerals) {
    while (remainder >= value) {
      result += numeral
      remainder -= value
    }
  }
  return result
}

function nextSceneTitle(act: ActRecord) {
  const nextPosition = Math.max(-1, ...act.scenes.map((scene) => scene.position)) + 1
  return `Scene ${String(nextPosition + 1).padStart(2, '0')}`
}

function downloadText(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const href = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
}

function createSceneSheet(scenes: SceneView[], title: string, logline: string) {
  const rows = scenes
    .map((scene) => {
      const props = scene.props.length ? scene.props.join(', ') : 'Add props'
      return `| ${String(scene.position + 1).padStart(2, '0')} | ${scene.title} | ${scene.location} | ${scene.action} | ${props} |`
    })
    .join('\n')

  return [
    `# ${title} — One-Page Scene & Location Sheet`,
    '',
    `**Logline:** ${logline}`,
    '',
    '| # | Scene | Location | Beat | Props / business to build |',
    '|---|---|---|---|---|',
    rows,
    '',
    '**Working fields:** Add props beside any row; note movement, handling, sounds, and continuity.',
    '',
  ].join('\n')
}

export default function WorkspaceLayout({ user }: { user: { name: string; email: string } }) {
  const location = useLocation()
  const navigate = useNavigate()
  const route = resolveProjectRoute(location.pathname)
  const { data: projectAccess } = useProjectAccess(route.projectId, false)
  const canEditScript = Boolean(projectAccess?.isOwner)
  const canEditCharacters = Boolean(projectAccess?.isOwner)
  const canEditWardrobe = Boolean(projectAccess?.permissions.editWardrobe)
  const canEditCallSheet = Boolean(projectAccess?.permissions.editCallSheet)
  const routeRef = useRef(route)
  const syncedPathRef = useRef(location.pathname)
  const pendingPatches = useRef(new Map<string, Partial<SceneRecord>>())
  const pendingScriptPatches = useRef(new Map<string, ScriptPatch>())
  const savingScriptPatches = useRef(new Map<string, ScriptPatch>())
  const queryClient = useQueryClient()
  const { selected: selectedWorkspace, setSelectedId: setSelectedWorkspaceId, loading: workspaceLoading } = useWorkspaceSelection()
  const workspaceId = selectedWorkspace?.id ?? ''
  const scriptsQuery = useScripts(!route.projectId, workspaceId)
  const importJobsQuery = useImportJobs()
  const importJobs = importJobsQuery.data ?? EMPTY_IMPORT_JOBS
  const seenCompletedImports = useRef(new Set<string>())
  useEffect(() => {
    for (const job of importJobs) {
      if (job.status !== 'completed' || seenCompletedImports.current.has(job.id)) continue
      seenCompletedImports.current.add(job.id)
      void queryClient.invalidateQueries({ queryKey: scriptKeys.all })
      if (job.resultScriptId) {
        void queryClient.invalidateQueries({ queryKey: scriptKeys.details(job.resultScriptId) })
        void queryClient.invalidateQueries({ queryKey: characterKeys.project(job.resultScriptId) })
      }
    }
  }, [importJobs, queryClient])
  const { data: aiSettings } = useAiSettings()
  const scriptQuery = useScript(route.projectId, route.episodeId, () => {
    const saving = savingScriptPatches.current.get(route.projectId)
    const pending = pendingScriptPatches.current.get(route.projectId)
    return saving || pending ? { ...saving, ...pending } : undefined
  })
  const charactersQuery = useCharacters(route.projectId, route.episodeId)
  const wardrobeData = useWardrobe(route.projectId).data
  const scripts = scriptsQuery.data ?? []
  const script = scriptQuery.data ?? null
  useEffect(() => {
    if (script?.workspaceId && script.workspaceId !== workspaceId) setSelectedWorkspaceId(script.workspaceId)
  }, [script?.workspaceId, workspaceId, setSelectedWorkspaceId])
  const characters = charactersQuery.data ?? EMPTY_CHARACTERS
  const setScripts = (update: SetStateAction<ScriptSummary[]>) => {
    queryClient.setQueryData<ScriptSummary[]>([...scriptKeys.all, workspaceId], (current = []) =>
      typeof update === 'function' ? update(current) : update)
  }
  const setScript = (update: SetStateAction<ScriptRecord | null>) => {
    queryClient.setQueryData<ScriptRecord>(scriptKeys.detail(route.projectId, route.episodeId), (current) => {
      const next = typeof update === 'function' ? update(current ?? null) : update
      return next ?? undefined
    })
  }
  const [showCreateProject, setShowCreateProject] = useState(false)
  const [showCreateEpisode, setShowCreateEpisode] = useState(false)
  const [showCreateScene, setShowCreateScene] = useState(false)
  const [showCharacterBoard, setShowCharacterBoard] = useState(false)
  const [characterBoardSceneId, setCharacterBoardSceneId] = useState('')
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  const [dialogueEditor, setDialogueEditor] = useState<{ sceneId: string; cueId?: string } | null>(null)
  const [argumentOverlapEditor, setArgumentOverlapEditor] = useState<{
    sceneId: string
    cueIds: string[]
    cueOrder: string[]
    groupId?: string
  } | null>(null)
  const [newProjectTitle, setNewProjectTitle] = useState('')
  const [newEpisodeSubtitle, setNewEpisodeSubtitle] = useState('')
  const [newSceneTitle, setNewSceneTitle] = useState('')
  const [newSceneActId, setNewSceneActId] = useState('')
  const [newProjectType, setNewProjectType] = useState<ProjectType>('movie')
  const [newAiVideo, setNewAiVideo] = useState(false)
  const [isCreatingProject, setIsCreatingProject] = useState(false)
  const [isCreatingEpisode, setIsCreatingEpisode] = useState(false)
  const [isCreatingScene, setIsCreatingScene] = useState(false)
  const [createProjectError, setCreateProjectError] = useState('')
  const [createEpisodeError, setCreateEpisodeError] = useState('')
  const [createSceneError, setCreateSceneError] = useState('')
  const selectedId = useWorkspaceStore((state) => state.selectedId)
  const setSelectedId = useWorkspaceStore((state) => state.setSelectedId)
  const toggleSelectedId = useWorkspaceStore((state) => state.toggleSelectedId)
  const [activeAct, setActiveAct] = useState('ALL SCENES')
  const [search, setSearch] = useState('')
  const [newProp, setNewProp] = useState('')
  const [newElementText, setNewElementText] = useState('')
  const [newElementType, setNewElementType] = useState<SceneElement['type']>('subheader')
  const [showImport, setShowImport] = useState(false)
  const [showAssistant, setShowAssistant] = useState(false)
  const [importText, setImportText] = useState('')
  const [importFileName, setImportFileName] = useState('')
  const [isReadingImport, setIsReadingImport] = useState(false)
  const importRequestId = useRef(0)
  const aiParseController = useRef<AbortController | null>(null)
  const [isImporting, setIsImporting] = useState(false)
  const [importTitle, setImportTitle] = useState('')
  const [importType, setImportType] = useState<ProjectType>('movie')
  const [importSubtitle, setImportSubtitle] = useState('')
  const [importError, setImportError] = useState('')
  const [aiScenes, setAiScenes] = useState<ParsedScene[] | null>(null)
  const [aiParseFailed, setAiParseFailed] = useState(false)
  const [isAiParsing, setIsAiParsing] = useState(false)
  const [aiParseProgress, setAiParseProgress] = useState<{ completed: number; total: number } | null>(null)
  const localPreview = useMemo<ParsedScene[]>(() => (showImport ? parseScreenplay(importText) : []), [showImport, importText])
  const importPreview = aiScenes ?? localPreview
  const importCharacterCount = new Set(importPreview.flatMap((scene) =>
    [...scene.cues.map((cue) => cue.speaker), ...(scene.characters ?? [])].map((name) => name.toLowerCase()),
  )).size
  const changeImportText = (value: string) => {
    setImportText(value)
    setAiScenes(null)
  }
  const [view, setView] = useState<'list' | 'timeline' | 'call-sheet' | 'characters' | 'wardrobe'>(() =>
    route.page === 'characters' ? 'characters' : route.page === 'dialogs' ? 'timeline' : route.page === 'call-sheet' ? 'call-sheet' : 'list')
  const isCharacterOrWardrobeView = view === 'characters' || view === 'wardrobe'
  const [statusMessage, setSaveMessage] = useState('')
  const [hasPendingChanges, setHasPendingChanges] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [actionError, setLoadError] = useState('')
  const [importCleanupError, setImportCleanupError] = useState('')
  const clearingCompletedImports = useRef(new Set<string>())
  useEffect(() => {
    for (const job of importJobs) {
      if (!hasImportedResult(job, scriptsQuery.data ?? [], scriptQuery.data ?? null) || clearingCompletedImports.current.has(job.id)) continue
      clearingCompletedImports.current.add(job.id)
      void apiRequest(`/api/import-jobs?id=${encodeURIComponent(job.id)}&completedOnly=true`, { method: 'DELETE' })
        .then(async () => {
          setImportCleanupError('')
          await queryClient.invalidateQueries({ queryKey: importJobsKey })
        })
        .catch((error: unknown) => {
          setImportCleanupError(`Could not clear completed import: ${error instanceof Error ? error.message : 'Please try again.'}`)
        })
        .finally(() => { clearingCompletedImports.current.delete(job.id) })
    }
  }, [importJobs, importJobsQuery.dataUpdatedAt, scriptsQuery.data, scriptQuery.data, queryClient])
  const loadError = actionError || scriptQuery.error?.message || scriptsQuery.error?.message || ''
  const isLoading = workspaceLoading || (Boolean(workspaceId) && scriptsQuery.isPending) || (Boolean(route.projectId) && scriptQuery.isPending)
  const saveMessage = statusMessage || (loadError ? 'Could not connect to database'
    : isLoading ? 'Connecting to script database…'
      : hasPendingChanges ? 'Unsaved changes'
        : script ? 'Loaded from database' : scripts.length === 0 ? 'Create a script to get started' : 'Loaded from database')
  const routeProjectType = scripts.find((item) => item.id === route.projectId)?.projectType
  const isDramaRoute = (script?.projectType ?? routeProjectType) === 'drama'
  const isDramaBoard = Boolean(route.projectId && isDramaRoute && !route.episodeId && (route.page === 'storyboard' || route.page === 'characters'))
  const isCharacterBoardOpen = showCharacterBoard || (isDramaBoard && route.page === 'characters')
  const isStandalonePage = route.page === 'profile' || route.page === 'settings'
  const showProjects = (!route.projectId && !isStandalonePage) || isDramaBoard
  const visibleImportJobs = importJobs.filter((job) =>
    (!route.projectId || canEditScript) && job.workspaceId === workspaceId && (isDramaBoard ? job.targetScriptId === route.projectId : !job.targetScriptId) && !hasImportedResult(job, scripts, script))

  const request = useCallback(async <T,>(path: string, init?: RequestInit) => {
    return apiRequest<T>(path, init)
  }, [])

  const syncRoute = useCallback((path: string) => {
    const nextRoute = resolveProjectRoute(path)
    const currentRoute = routeRef.current
    routeRef.current = nextRoute
    syncedPathRef.current = path
    setView(nextRoute.page === 'characters' ? 'characters' : nextRoute.page === 'dialogs' ? 'timeline' : nextRoute.page === 'call-sheet' ? 'call-sheet' : 'list')
    setIsProfileMenuOpen(false)
    if (currentRoute.projectId === nextRoute.projectId && currentRoute.episodeId === nextRoute.episodeId) return
    setSaveMessage('')
    setLoadError('')
    setShowCharacterBoard(false)
    setCharacterBoardSceneId('')
    setSelectedId('')
    setActiveAct('ALL SCENES')
    setSearch('')
  }, [setSelectedId])

  const navigateTo = useCallback((path: string) => {
    syncRoute(path)
    if (location.pathname !== path) void navigate(path)
  }, [location.pathname, navigate, syncRoute])

  const setStoryboardView = (nextView: 'list' | 'timeline' | 'call-sheet') => {
    if (nextView === 'timeline') {
      if (route.projectId) navigateTo(dialogsPath(route.projectId, route.episodeId || undefined))
      return
    }
    if (nextView === 'call-sheet') {
      if (route.projectId) navigateTo(callSheetPath(route.projectId, route.episodeId || undefined))
      return
    }
    if (route.page === 'characters' || route.page === 'dialogs' || route.page === 'call-sheet') {
      navigateTo(projectPath(route.projectId, route.episodeId || undefined))
    }
    setView(nextView)
  }

  useLayoutEffect(() => {
    // A router transition can render the previous location after navigation has already changed the address bar.
    if (syncedPathRef.current !== location.pathname && window.location.pathname === location.pathname) {
      syncRoute(location.pathname)
    }
  })

  const signOut = async () => {
    try {
      const result = await authClient.signOut()
      if (result.error) setSaveMessage(`Could not sign out: ${result.error.message}`)
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not sign out: ${error.message}` : 'Could not sign out.')
    }
  }

  useEffect(() => {
    if (!showCreateProject && !showCreateEpisode && !showCreateScene && !isCharacterBoardOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (showCreateProject && !isCreatingProject) setShowCreateProject(false)
      if (showCreateEpisode && !isCreatingEpisode) setShowCreateEpisode(false)
      if (showCreateScene && !isCreatingScene) setShowCreateScene(false)
      if (isCharacterBoardOpen) {
        setShowCharacterBoard(false)
        setCharacterBoardSceneId('')
        if (isDramaBoard && route.page === 'characters') {
          navigateTo(projectPath(route.projectId))
        }
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isCharacterBoardOpen, isCreatingEpisode, isCreatingProject, isCreatingScene, isDramaBoard, navigateTo, route.page, route.projectId, showCreateEpisode, showCreateProject, showCreateScene])

  useEffect(() => {
    if (!isProfileMenuOpen) return
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (profileMenuRef.current && event.target instanceof Node && !profileMenuRef.current.contains(event.target)) {
        setIsProfileMenuOpen(false)
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsProfileMenuOpen(false)
    }
    window.addEventListener('mousedown', closeOnOutsideClick)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('mousedown', closeOnOutsideClick)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [isProfileMenuOpen])

  const actRecords = script?.acts ?? EMPTY_ACTS
  const scenes = useMemo(
    () => actRecords
      .flatMap((act) => act.scenes.map((scene) => ({ ...scene, act: act.title })))
      .sort((left, right) => left.startSeconds - right.startSeconds || left.position - right.position),
    [actRecords],
  )
  const dialogueEditorScene = dialogueEditor
    ? scenes.find((scene) => scene.id === dialogueEditor.sceneId)
    : undefined
  const dialogueEditorCue = dialogueEditor && dialogueEditorScene
    ? dialogueEditorScene.dialogueCues.find((cue) => cue.id === dialogueEditor.cueId)
    : undefined
  const argumentOverlapEditorScene = argumentOverlapEditor
    ? scenes.find((scene) => scene.id === argumentOverlapEditor.sceneId)
    : undefined
  const argumentOverlapEditorCues = argumentOverlapEditor && argumentOverlapEditorScene
    ? argumentOverlapEditor.cueIds.flatMap((cueId) => {
      const cue = argumentOverlapEditorScene.dialogueCues.find((item) => item.id === cueId)
      return cue ? [cue] : []
    })
    : []
  const speakers = useMemo(
    () => Array.from(new Set(scenes.flatMap((scene) => getSceneCharacters(scene, characters).map((character) => character.name)))),
    [scenes, characters],
  )
  const selectedScene = scenes.find((scene) => scene.id === selectedId)
  const hasInspector = !showProjects && !isStandalonePage && !isCharacterOrWardrobeView && view !== 'call-sheet' && Boolean(selectedScene)
  const assistantScreen = getAssistantScreen({
    hasProject: Boolean(route.projectId),
    isDramaBoard,
    view: view === 'call-sheet' ? 'list' : view,
    hasScene: view !== 'call-sheet' && Boolean(selectedScene),
  })
  const assistantScene = !isCharacterOrWardrobeView ? selectedScene : scenes.find((scene) => scene.id === selectedId)
  const aiContext = useAiStore((state) => state.context)
  useLayoutEffect(() => {
    useAiStore.getState().setContext(isStandalonePage ? null : {
      screen: assistantScreen,
      projectId: route.projectId,
      episodeId: route.episodeId,
      project: script,
      characters,
      scene: assistantScene ?? null,
    })
  }, [isStandalonePage, assistantScreen, route.projectId, route.episodeId, script, characters, assistantScene])
  const countScene = isCharacterOrWardrobeView ? scenes.find((scene) => scene.id === selectedId) : undefined
  const characterCount = countScene ? getSceneCharacters(countScene, characters).length : characters.length
  const wardrobeItemCount = countScene
    ? getSceneWardrobeIds(wardrobeData, countScene.id).size
    : wardrobeData?.items.length ?? 0
  const isDramaProject = script?.projectType === 'drama'
  const isDramaEpisodeView = isDramaRoute && Boolean(route.episodeId)
  const currentEpisode = script?.episodes.find((episode) => episode.id === route.episodeId)

  const filteredScenes = useMemo(() => {
    const normalizedQuery = search.trim().toLowerCase()
    return scenes.filter((scene) => {
      const matchesAct = activeAct === 'ALL SCENES' || scene.act === activeAct
      const haystack = [
        scene.title,
        scene.location,
        scene.action,
        scene.act,
        ...scene.props,
        ...scene.dialogueCues.flatMap((cue) => [cue.speaker, cue.line]),
      ].join(' ').toLowerCase()
      return matchesAct && (!normalizedQuery || haystack.includes(normalizedQuery))
    })
  }, [activeAct, scenes, search])

  const saveSceneElements = async (sceneId: string, elements: SceneElement[]) => {
    try {
      const saved = await request<SceneElement[]>(`/api/scene-elements?sceneId=${encodeURIComponent(sceneId)}`, {
        method: 'PUT',
        body: JSON.stringify(elements.map(({ type, text }) => ({ type, text }))),
      })
      setScript((current) => updateScriptScene(current, sceneId, (scene) => ({ ...scene, elements: saved })))
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not save elements: ${error.message}` : 'Could not save elements.')
    }
  }

  const saveSceneActions = async (scene: SceneView, actions: SceneAction[]) => {
    try {
      const saved = await request<SceneAction[]>(`/api/scene-actions?sceneId=${encodeURIComponent(scene.id)}`, {
        method: 'PUT',
        body: JSON.stringify(actions.map(({ afterCueId, text }) => ({ afterCueId, text }))),
      })
      setScript((current) => updateScriptScene(current, scene.id, (item) => ({ ...item, actions: saved })))
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not save action: ${error.message}` : 'Could not save action.')
    }
  }

  const openImport = () => {
    setImportError('')
    setAiParseFailed(false)
    setImportTitle('')
    setImportType('movie')
    setImportSubtitle('')
    setShowImport(true)
  }

  const closeImport = () => {
    importRequestId.current += 1
    aiParseController.current?.abort()
    aiParseController.current = null
    setIsReadingImport(false)
    setIsAiParsing(false)
    setAiParseProgress(null)
    setShowImport(false)
  }

  const readImportFile = async (file: File) => {
    const requestId = ++importRequestId.current
    changeImportText('')
    setImportFileName('')
    setImportError('')
    setAiParseFailed(false)
    setIsReadingImport(true)
    try {
      let text: string
      if (/\.pdf$/i.test(file.name)) {
        if (file.size > 3 * 1024 * 1024) throw new Error('The PDF must be 3 MB or smaller.')
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onerror = () => reject(new Error('Could not read the PDF file.'))
          reader.onabort = () => reject(new Error('Reading the PDF file was cancelled.'))
          reader.onload = () => {
            if (typeof reader.result !== 'string' || !reader.result.includes(',')) {
              reject(new Error('Could not read the PDF file.'))
            } else {
              resolve(reader.result.slice(reader.result.indexOf(',') + 1))
            }
          }
          reader.readAsDataURL(file)
        })
        if (requestId !== importRequestId.current) return
        const result = await request<{ text: string }>('/api/script-pdf', {
          method: 'POST',
          body: JSON.stringify({ base64 }),
        })
        text = result.text
      } else if (/\.(fountain|txt|spmd)$/i.test(file.name)) {
        text = await file.text()
        if (!text.trim()) throw new Error('The selected file is empty.')
      } else {
        throw new Error('Choose a PDF, Fountain, TXT, or SPMD file.')
      }
      if (requestId !== importRequestId.current) return
      changeImportText(text)
      setImportFileName(file.name)
    } catch (error) {
      if (requestId === importRequestId.current) {
        setImportError(error instanceof Error ? `Could not read the file: ${error.message}` : 'Could not read the file.')
      }
    } finally {
      if (requestId === importRequestId.current) setIsReadingImport(false)
    }
  }

  const importScreenplay = async (useAi = true) => {
    if (importPreview.length === 0 || isImporting || aiParseController.current) return
    const needsEpisode = isDramaBoard || (!route.projectId && importType === 'drama')
    if (isDramaBoard ? !script : !importTitle.trim()) return
    if (needsEpisode && !importSubtitle.trim()) return
    setIsImporting(true)
    setImportError('')
    try {
      await request<ImportJob>('/api/import-jobs', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          ...(isDramaBoard && script ? { targetScriptId: script.id } : {}),
          projectTitle: isDramaBoard && script ? script.title : importTitle.trim(),
          projectType: isDramaBoard ? 'drama' : importType,
          episodeSubtitle: needsEpisode ? importSubtitle.trim() : '',
          sourceText: importText,
          useAi,
          ...(useAi && aiScenes ? { parsedScenes: aiScenes } : {}),
        }),
      })
      await queryClient.invalidateQueries({ queryKey: importJobsKey })
      closeImport()
      changeImportText('')
      setImportFileName('')
      setSaveMessage('Import queued')
    } catch (error) {
      if (useAi) setAiParseFailed(true)
      setImportError(`${error instanceof Error ? error.message : 'Could not queue the import.'}${useAi ? ' You can retry without AI; non-speaking characters will not be detected.' : ''}`)
    } finally {
      setIsImporting(false)
    }
  }

  const updateImportJob = async (job: ImportJob, method: 'PATCH' | 'DELETE', withoutAi = false) => {
    try {
      setLoadError('')
      await request(`/api/import-jobs?id=${encodeURIComponent(job.id)}`, {
        method, ...(method === 'PATCH' ? { body: JSON.stringify({ withoutAi }) } : {}),
      })
      if (method === 'DELETE') setImportCleanupError('')
      await queryClient.invalidateQueries({ queryKey: importJobsKey })
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not update the import job.')
    }
  }

  const parseWithAi = async (): Promise<ParsedScene[] | null> => {
    if (!importText.trim() || aiParseController.current) return null
    const requestId = ++importRequestId.current
    const controller = new AbortController()
    aiParseController.current = controller
    setIsAiParsing(true)
    setAiParseProgress(null)
    setImportError('')
    setAiParseFailed(false)
    try {
      const scenes = await parseAiScript(
        importText,
        async (text, signal) => {
          const result = await request<{ scenes: ParsedScene[] }>('/api/script-parse', {
            method: 'POST',
            body: JSON.stringify({ text }),
            signal,
          })
          return result.scenes
        },
        controller.signal,
        (completed, total) => setAiParseProgress({ completed, total }),
      )
      if (requestId !== importRequestId.current) return null
      setAiScenes(scenes)
      return scenes
    } catch (error) {
      if (requestId === importRequestId.current) {
        setAiScenes(null)
        setAiParseFailed(true)
        setImportError(`${error instanceof Error ? error.message : 'AI parsing failed.'} Retry, or import without AI; non-speaking characters will not be detected.`)
      }
      return null
    } finally {
      if (requestId === importRequestId.current) {
        aiParseController.current = null
        setIsAiParsing(false)
        setAiParseProgress(null)
      }
    }
  }

  const updateScene = (id: string, patch: Partial<Omit<SceneRecord, 'id' | 'actId' | 'dialogueCues' | 'elements' | 'actions'>>) => {
    if (!script) return
    const orderedScenes = script.acts
      .flatMap((act) => act.scenes.map((scene) => ({ act, scene })))
      .sort((left, right) => left.act.position - right.act.position
        || left.scene.position - right.scene.position)
    const sceneIndex = orderedScenes.findIndex(({ scene }) => scene.id === id)
    if (sceneIndex < 0) return

    const selectedScene = orderedScenes[sceneIndex].scene
    const endTimeChange = (patch.startSeconds ?? selectedScene.startSeconds)
      + (patch.durationSeconds ?? selectedScene.durationSeconds)
      - selectedScene.startSeconds
      - selectedScene.durationSeconds
    const updatedScenes = new Map<string, SceneRecord>()

    orderedScenes.forEach(({ scene }, index) => {
      if (index < sceneIndex) return
      const startSeconds = index > sceneIndex
        ? scene.startSeconds + endTimeChange
        : patch.startSeconds ?? scene.startSeconds
      const updatedScene = {
        ...scene,
        ...(scene.id === id ? patch : {}),
        startSeconds,
      }
      updatedScenes.set(scene.id, updatedScene)

      const changes = scene.id === id
        ? { ...pendingPatches.current.get(id), ...patch }
        : endTimeChange !== 0
          ? { ...pendingPatches.current.get(scene.id), startSeconds }
          : undefined
      if (changes) pendingPatches.current.set(scene.id, changes)
    })

    setScript((current) => current && ({
      ...current,
      acts: current.acts.map((act) => ({
        ...act,
        scenes: act.scenes.map((scene) => updatedScenes.get(scene.id) ?? scene),
      })),
    }))
    setHasPendingChanges(true)
    setSaveMessage('Unsaved changes')
  }

  const updateScript = (patch: ScriptPatch) => {
    if (!script) return
    queryClient.setQueriesData<ScriptRecord>({ queryKey: scriptKeys.details(script.id) },
      (current) => current ? { ...current, ...patch } : current)
    setScripts((current) => current.map((item) => item.id === script.id ? { ...item, ...patch } : item))
    pendingScriptPatches.current.set(script.id, {
      ...pendingScriptPatches.current.get(script.id),
      ...patch,
    })
    setHasPendingChanges(true)
    setSaveMessage('Unsaved changes')
  }

  const saveChanges = async () => {
    if (isSaving) return
    const sceneChanges = Array.from(pendingPatches.current.entries())
    const scriptChanges = Array.from(pendingScriptPatches.current.entries())
    if (sceneChanges.length === 0 && scriptChanges.length === 0) return

    savingScriptPatches.current = new Map(scriptChanges)
    pendingPatches.current.clear()
    pendingScriptPatches.current.clear()
    setIsSaving(true)
    setSaveMessage('Saving changes…')
    let saved = false
    try {
      await Promise.all([
        ...sceneChanges.map(([id, changes]) => request(`/api/scenes/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(changes),
        })),
        ...scriptChanges.map(([id, changes]) => request(`/api/scripts/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(changes),
        })),
      ])
      saved = true
    } catch (error) {
      for (const [id, changes] of sceneChanges) {
        pendingPatches.current.set(id, { ...changes, ...pendingPatches.current.get(id) })
      }
      for (const [id, changes] of scriptChanges) {
        pendingScriptPatches.current.set(id, { ...changes, ...pendingScriptPatches.current.get(id) })
      }
      setSaveMessage(error instanceof Error ? `Save failed: ${error.message}` : 'Save failed.')
    } finally {
      savingScriptPatches.current.clear()
      const hasPending = pendingPatches.current.size > 0
        || pendingScriptPatches.current.size > 0
      setHasPendingChanges(hasPending)
      setIsSaving(false)
      if (saved) setSaveMessage(hasPending ? 'Unsaved changes' : 'Saved to database')
    }
  }

  const openScript = (id: string) => {
    navigateTo(projectPath(id))
  }

  const openEpisode = (episode: EpisodeRecord) => {
    if (!script) return
    navigateTo(projectPath(script.id, episode.id))
  }

  const openProjects = () => {
    navigateTo('/')
  }

  const openCharacterBoard = (sceneId = '') => {
    setCharacterBoardSceneId(sceneId)
    setShowCharacterBoard(true)
  }

  const closeCharacterBoard = () => {
    setShowCharacterBoard(false)
    setCharacterBoardSceneId('')
    if (isDramaBoard && route.page === 'characters') {
      navigateTo(projectPath(route.projectId))
    }
  }

  const openCharacterPage = () => {
    if (!script) return
    navigateTo(characterBoardPath(script.id, route.episodeId || undefined))
  }

  const openWardrobePage = () => {
    if (!script) return
    if (route.page === 'characters' || route.page === 'dialogs' || route.page === 'call-sheet') navigateTo(projectPath(script.id, route.episodeId || undefined))
    setView('wardrobe')
  }

  const updateSceneCharacterIds = (sceneId: string, characterIds: string[]) => {
    setScript((current) => updateScriptScene(current, sceneId, (scene) => ({ ...scene, characterIds })))
  }

  const savingSceneVoices = useRef(new Set<string>())
  const [busyVoiceScenes, setBusyVoiceScenes] = useState<string[]>([])
  const [sceneVoiceError, setSceneVoiceError] = useState('')

  const updateSceneVoice = async (scene: SceneView, voice: string | CharacterRecord, remove = false) => {
    if (!script || savingSceneVoices.current.has(scene.id)) return false
    savingSceneVoices.current.add(scene.id)
    setBusyVoiceScenes((current) => [...current, scene.id])
    setSceneVoiceError('')
    let createdName = ''
    try {
      if (charactersQuery.isPending || charactersQuery.error) throw new Error('Characters are not available. Reload the page and try again.')
      let character = typeof voice === 'string' ? resolveSpeakerCharacter(voice, scenes, characters) : voice
      if (!character && typeof voice === 'string') {
        character = await request<CharacterRecord>('/api/characters', {
          method: 'POST',
          body: JSON.stringify({
            scriptId: script.id,
            ...(route.episodeId ? { episodeId: route.episodeId } : {}),
            name: voice,
            category: 'background',
          }),
        })
        createdName = character.name
        await queryClient.invalidateQueries({ queryKey: characterKeys.project(script.id) })
      }
      if (!character) throw new Error('The selected voice could not be found.')
      const currentScript = queryClient.getQueryData<ScriptRecord>(scriptKeys.detail(route.projectId, route.episodeId))
      const currentScene = currentScript?.acts.flatMap((act) => act.scenes).find((item) => item.id === scene.id)
      if (!currentScene) throw new Error('The scene is no longer available.')
      if (remove && characterHasDialogue(currentScene, character)) {
        throw new Error(`${character.name} cannot be removed while they have dialogue in this scene.`)
      }
      const previousIds = currentScene.characterIds ?? []
      const nextIds = remove
        ? previousIds.filter((id) => id !== character.id)
        : [...new Set([...previousIds, character.id])]
      if (nextIds.length === previousIds.length) return true
      if (remove && wardrobeData?.assignments.some((item) => item.sceneId === scene.id && item.characterId === character.id)
        && !window.confirm(`Remove ${character.name} from this scene and remove their scene wardrobe assignments?`)) return false
      const saved = await request<{ sceneId: string; characterIds: string[] }>(
        `/api/scene-characters?sceneId=${encodeURIComponent(scene.id)}`,
        { method: 'PUT', body: JSON.stringify({ characterIds: nextIds }) },
      )
      updateSceneCharacterIds(scene.id, saved.characterIds)
      if (remove) void queryClient.invalidateQueries({ queryKey: wardrobeKeys.project(script.id) })
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Scene voices could not be saved.'
      setSceneVoiceError(createdName ? `Character "${createdName}" was created but not added to the scene: ${message}` : message)
      return false
    } finally {
      savingSceneVoices.current.delete(scene.id)
      setBusyVoiceScenes((current) => current.filter((id) => id !== scene.id))
    }
  }

  const findCurrentScene = (sceneId: string) => queryClient
    .getQueryData<ScriptRecord>(scriptKeys.detail(route.projectId, route.episodeId))
    ?.acts.flatMap((act) => act.scenes).find((item) => item.id === sceneId)

  const ensureCharacters = async (names: string[]) => {
    if (!script) throw new Error('Open a project first.')
    if (charactersQuery.isPending || charactersQuery.error) throw new Error('Characters are not available. Reload the page and try again.')
    const key = characterKeys.list(script.id, route.episodeId)
    let created = false
    const byName = await resolveAssistantCharacters(names, scenes, () => {
      const current = queryClient.getQueryData<CharacterRecord[]>(key)
      if (!current) throw new Error('Characters are not available. Reload the page and try again.')
      return current
    }, async (name) => {
      const character = await request<CharacterRecord>('/api/characters', {
        method: 'POST',
        body: JSON.stringify({
          scriptId: script.id,
          ...(route.episodeId ? { episodeId: route.episodeId } : {}),
          name,
          category: 'background',
        }),
      })
      queryClient.setQueryData<CharacterRecord[]>(key, (current = []) => [...current, character])
      created = true
      return character
    })
    if (created) await queryClient.invalidateQueries({ queryKey: characterKeys.project(script.id) })
    return byName
  }

  const addVoicesFromAssistant = async (sceneId: string, names: string[]) => {
    const scene = findCurrentScene(sceneId)
    if (!scene) throw new Error('The scene is no longer available.')
    const found = await ensureCharacters(names)
    const previousIds = scene.characterIds ?? []
    const nextIds = [...new Set([...previousIds, ...[...found.values()].map((character) => character.id)])]
    if (nextIds.length === previousIds.length) return
    const saved = await request<{ sceneId: string; characterIds: string[] }>(
      `/api/scene-characters?sceneId=${encodeURIComponent(sceneId)}`,
      { method: 'PUT', body: JSON.stringify({ characterIds: nextIds }) },
    )
    updateSceneCharacterIds(sceneId, saved.characterIds)
  }

  const addDialogueFromAssistant = async (sceneId: string, cues: DialogueDraft[]) => {
    const scene = findCurrentScene(sceneId)
    if (!scene) throw new Error('The scene is no longer available.')
    const found = await ensureCharacters(cues.map((cue) => cue.speaker))
    const existing = [...scene.dialogueCues].sort((left, right) => left.position - right.position)
    const added: DialogueCueRecord[] = cues.map((cue, index) => {
      const character = found.get(cue.speaker.trim().toLowerCase())
      if (!character) throw new Error(`The character "${cue.speaker}" could not be found.`)
      return {
        id: crypto.randomUUID(),
        sceneId,
        characterId: character.id,
        position: existing.length + index,
        timecode: '00:00',
        seconds: scene.startSeconds,
        speaker: character.name,
        line: cue.line,
        delivery: cue.delivery,
        extension: '',
        audioUrl: null,
        overlapGroupId: null,
        overlapStart: null,
      }
    })
    await saveDialogue(scene, [...existing, ...added])
  }

  const createSceneFromAssistant = async (draft: SceneDraft) => {
    if (!script) throw new Error('Open a project before creating a scene.')
    const wantedAct = draft.act?.trim().toLowerCase()
    const act = actRecords.find((item) => item.title.toLowerCase() === wantedAct)
      ?? actRecords.find((item) => item.title === (selectedScene?.act ?? activeAct))
      ?? actRecords[actRecords.length - 1]
    if (!act) throw new Error('Add an act before creating a scene.')
    const created = await request<SceneRecord>(`/api/scenes?actId=${encodeURIComponent(act.id)}`, {
      method: 'POST',
      body: JSON.stringify({
        title: draft.title,
        location: draft.location,
        setting: draft.setting,
        timeOfDay: draft.timeOfDay,
        action: draft.action,
        emotion: draft.emotion,
        shot: draft.shot,
        props: draft.props,
      }),
    })
    setScript((current) => current ? {
      ...current,
      acts: current.acts.map((item) => item.id === act.id
        ? { ...item, scenes: [...item.scenes, { ...created, dialogueCues: [] }] }
        : item),
    } : current)
    setSelectedId(created.id)
    setSaveMessage('Scene saved to database')
    const problems: string[] = []
    try { if (draft.voices?.length) await addVoicesFromAssistant(created.id, draft.voices) } catch (error) { problems.push(error instanceof Error ? error.message : 'Voices could not be added.') }
    try { if (draft.dialogue?.length) await addDialogueFromAssistant(created.id, draft.dialogue) } catch (error) { problems.push(error instanceof Error ? error.message : 'Dialogue could not be added.') }
    return { id: created.id, title: created.title, warning: problems.join(' ') || undefined }
  }

  const updateSceneFieldsFromAssistant = (sceneId: string, patch: Partial<SceneDraft>) => {
    const scene = findCurrentScene(sceneId)
    if (!scene) throw new Error('The scene is no longer available.')
    const props = patch.props ? [...scene.props, ...patch.props.filter((prop) => !scene.props.some((item) => item.toLowerCase() === prop.toLowerCase()))] : undefined
    updateScene(sceneId, {
      ...(patch.location ? { location: patch.location } : {}),
      ...(patch.emotion ? { emotion: patch.emotion } : {}),
      ...(patch.shot ? { shot: patch.shot } : {}),
      ...(props ? { props } : {}),
    })
  }

  const openSceneAssistant = !isStandalonePage && canEditScript && aiSettings?.verified && script
    ? (sceneId: string) => {
      setSelectedId(sceneId)
      setShowAssistant(true)
    }
    : undefined

  const openCreateProject = () => {
    setNewProjectTitle('')
    setNewProjectType('movie')
    setNewAiVideo(false)
    setCreateProjectError('')
    setShowCreateProject(true)
  }

  const createScript = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const title = newProjectTitle.trim()
    if (!title || isCreatingProject) return
    setIsCreatingProject(true)
    setCreateProjectError('')
    setSaveMessage('Creating script…')
    try {
      const created = await request<ScriptSummary>('/api/scripts', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, title, projectType: newProjectType, aiVideo: newAiVideo }),
      })
      setScripts((current) => [created, ...current])
      setShowCreateProject(false)
      navigateTo(projectPath(created.id))
      setSaveMessage('Script created')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create script.'
      setCreateProjectError(message)
      setSaveMessage(`Could not create script: ${message}`)
    } finally {
      setIsCreatingProject(false)
    }
  }

  const createScriptFromAssistant = async (input: {
    title: string
    logline: string
    projectType: ProjectType
    aiVideo: boolean
    withStarterPlan: boolean
    draftId?: string
    acts?: {
      title: string
      scenes: { title: string; goal: string; action: string; durationSeconds?: number }[]
    }[]
  }) => {
    type StarterPlan = {
      acts: {
        title: string
        scenes: { title: string; goal?: string; action: string; durationSeconds?: number }[]
      }[]
    }

    setSaveMessage(input.withStarterPlan ? 'Writing starter plan…' : 'Creating script…')
    let plan: StarterPlan | undefined
    let created: ScriptSummary | undefined
    try {
      if (input.acts?.length) {
        plan = { acts: input.acts }
      } else if (input.withStarterPlan) {
        plan = await request<StarterPlan>('/api/ai-project-plan', {
          method: 'POST',
          body: JSON.stringify({ logline: input.logline, projectType: input.projectType }),
        })
      }
      created = await request<ScriptSummary>('/api/scripts', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, title: input.title, logline: input.logline, projectType: input.projectType, aiVideo: input.aiVideo }),
      })

      let episode: EpisodeRecord | undefined
      if (input.projectType === 'drama' && plan) {
        episode = await request<EpisodeRecord>(`/api/episodes?scriptId=${encodeURIComponent(created.id)}`, {
          method: 'POST',
          body: JSON.stringify({ subtitle: 'Pilot' }),
        })
      }
      if (plan) {
        for (const act of plan.acts) {
          const query = new URLSearchParams({ scriptId: created.id })
          if (episode) query.set('episodeId', episode.id)
          const createdAct = await request<ActRecord>(`/api/acts?${query}`, {
            method: 'POST',
            body: JSON.stringify({ title: act.title }),
          })
          for (const scene of act.scenes) {
            await request<SceneRecord>(`/api/scenes?actId=${encodeURIComponent(createdAct.id)}`, {
              method: 'POST',
              body: JSON.stringify({ title: scene.title, action: scene.action || scene.goal, durationSeconds: scene.durationSeconds }),
            })
          }
        }
      }

      if (input.draftId) {
        await request(`/api/ai-drafts?id=${encodeURIComponent(input.draftId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ scriptId: created.id }),
        })
      }
      await queryClient.invalidateQueries({ queryKey: scriptKeys.details(created.id) })
      const completedProject = created
      setScripts((current) => [completedProject, ...current])
      setShowAssistant(false)
      navigateTo(projectPath(created.id, episode?.id))
      setSaveMessage(plan ? 'Project and starter scenes created' : 'Project created')
    } catch (error) {
      if (created) {
        try {
          await request(`/api/scripts/${created.id}`, { method: 'DELETE' })
        } catch (cleanupError) {
          const incompleteProject = created
          setScripts((current) => [incompleteProject, ...current.filter((item) => item.id !== incompleteProject.id)])
          const reason = error instanceof Error ? error.message : 'Project creation failed.'
          const cleanup = cleanupError instanceof Error ? cleanupError.message : 'Cleanup failed.'
          throw new Error(`${reason} The incomplete project "${created.title}" could not be removed: ${cleanup}`)
        }
      }
      throw error
    }
  }

  const addAct = async (): Promise<ActRecord | undefined> => {
    if (!script) return undefined
    const isDramaEpisode = script.projectType === 'drama'
    if (isDramaEpisode && !route.episodeId) return undefined
    const nextPosition = Math.max(-1, ...script.acts.map((act) => act.position)) + 1
    const title = `Act ${toRomanNumeral(nextPosition + 1)}`
    setSaveMessage('Creating act…')
    try {
      const query = new URLSearchParams({ scriptId: script.id })
      if (isDramaEpisode) query.set('episodeId', route.episodeId)
      const created = await request<ActRecord>(`/api/acts?${query}`, {
        method: 'POST',
        body: JSON.stringify({ title }),
      })
      const newAct = { ...created, scenes: [] }
      setScript((current) => current ? { ...current, acts: [...current.acts, newAct] } : current)
      setActiveAct(created.title)
      if (route.page === 'characters') navigateTo(projectPath(script.id, route.episodeId || undefined))
      setSaveMessage('Act saved to database')
      return newAct
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not create act: ${error.message}` : 'Could not create act.')
      return undefined
    }
  }

  const openCreateEpisode = () => {
    if (!script || script.projectType !== 'drama') return
    setNewEpisodeSubtitle('')
    setCreateEpisodeError('')
    setShowCreateEpisode(true)
  }

  const openCreateScene = () => {
    if (!script || actRecords.length === 0) return
    const selectedAct = actRecords.find((act) => act.title === activeAct) ?? actRecords[0]
    setNewSceneActId(selectedAct.id)
    setNewSceneTitle(nextSceneTitle(selectedAct))
    setCreateSceneError('')
    setShowCreateScene(true)
  }

  const createScene = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const act = actRecords.find((item) => item.id === newSceneActId)
    const title = newSceneTitle.trim()
    if (!script || !act || !title || isCreatingScene) return
    setIsCreatingScene(true)
    setCreateSceneError('')
    setSaveMessage('Creating scene…')
    try {
      const created = await request<SceneRecord>(`/api/scenes?actId=${encodeURIComponent(act.id)}`, {
        method: 'POST',
        body: JSON.stringify({ title }),
      })
      setScript((current) => current ? {
        ...current,
        acts: current.acts.map((item) => item.id === act.id
          ? { ...item, scenes: [...item.scenes, { ...created, dialogueCues: [] }] }
          : item),
      } : current)
      setShowCreateScene(false)
      setSelectedId(created.id)
      setActiveAct(act.title)
      setSearch('')
      if (route.page === 'characters') navigateTo(projectPath(script.id, route.episodeId || undefined))
      setSaveMessage('Scene saved to database')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create scene.'
      setCreateSceneError(message)
      setSaveMessage(`Could not create scene: ${message}`)
    } finally {
      setIsCreatingScene(false)
    }
  }

  const createEpisode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!script || script.projectType !== 'drama' || !newEpisodeSubtitle.trim() || isCreatingEpisode) return
    setIsCreatingEpisode(true)
    setCreateEpisodeError('')
    setSaveMessage('Creating episode…')
    try {
      const created = await request<EpisodeRecord>(`/api/episodes?scriptId=${script.id}`, {
        method: 'POST',
        body: JSON.stringify({ subtitle: newEpisodeSubtitle.trim() }),
      })
      queryClient.setQueriesData<ScriptRecord>({ queryKey: scriptKeys.details(script.id) },
        (current) => current ? { ...current, episodes: [...current.episodes, created] } : current)
      setShowCreateEpisode(false)
      setSaveMessage('Episode created')
      navigateTo(projectPath(script.id, created.id))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create episode.'
      setCreateEpisodeError(message)
      setSaveMessage(`Could not create episode: ${message}`)
    } finally {
      setIsCreatingEpisode(false)
    }
  }

  const deleteProject = async (id: string, title: string) => {
    if (!window.confirm(`Permanently delete "${title}" and all of its storyboard data?`)) return
    try {
      await request(`/api/scripts/${id}`, { method: 'DELETE' })
      setScripts((current) => current.filter((item) => item.id !== id))
      queryClient.removeQueries({ queryKey: scriptKeys.details(id) })
      queryClient.removeQueries({ queryKey: characterKeys.project(id) })
      setLoadError('')
    } catch (error) {
      setLoadError(error instanceof Error ? `Could not delete project: ${error.message}` : 'Could not delete project.')
    }
  }

  const deleteEpisode = async (episode: EpisodeRecord) => {
    const episodeName = episode.subtitle ? `${episode.title}: ${episode.subtitle}` : episode.title
    if (!window.confirm(`Permanently delete "${episodeName}" and all of its acts, scenes, and dialogue?`)) return
    try {
      await request(`/api/episodes/${episode.id}`, { method: 'DELETE' })
      queryClient.setQueriesData<ScriptRecord>({ queryKey: scriptKeys.details(episode.scriptId) },
        (current) => current && ({
          ...current,
          episodes: current.episodes.filter((item) => item.id !== episode.id),
        }))
      queryClient.removeQueries({ queryKey: scriptKeys.detail(episode.scriptId, episode.id), exact: true })
      queryClient.removeQueries({ queryKey: characterKeys.list(episode.scriptId, episode.id), exact: true })
      void queryClient.invalidateQueries({ queryKey: characterKeys.project(episode.scriptId) })
      setLoadError('')
      setSaveMessage('Episode deleted')
    } catch (error) {
      setLoadError(error instanceof Error ? `Could not delete episode: ${error.message}` : 'Could not delete episode.')
    }
  }

  const addProp = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedScene) return
    const prop = newProp.trim()
    if (!prop || selectedScene.props.some((existing) => existing.toLowerCase() === prop.toLowerCase())) {
      return
    }
    updateScene(selectedScene.id, { props: [...selectedScene.props, prop] })
    setNewProp('')
  }

  const removeProp = (propToRemove: string) => {
    if (!selectedScene) return
    updateScene(selectedScene.id, {
      props: selectedScene.props.filter((prop) => prop !== propToRemove),
    })
  }

  const removeScene = async (id: string) => {
    const sceneToRemove = scenes.find((scene) => scene.id === id)
    if (!sceneToRemove || !window.confirm(`Remove "${sceneToRemove.title}" from this storyboard?`)) {
      return
    }

    try {
      pendingPatches.current.delete(id)
      setHasPendingChanges(
        pendingPatches.current.size > 0
          || pendingScriptPatches.current.size > 0,
      )
      await request(`/api/scenes/${id}`, { method: 'DELETE' })
      setScript((current) => current && ({
        ...current,
        acts: current.acts.map((act) => ({
          ...act,
          scenes: act.scenes.filter((scene) => scene.id !== id),
        })),
      }))
      if (selectedId === id) setSelectedId('')
      setNewProp('')
      setSaveMessage('Scene removed')
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not remove scene: ${error.message}` : 'Could not remove scene.')
    }
  }

  const saveDialogue = async (scene: Pick<SceneRecord, 'id'>, cues: DialogueCueRecord[]) => {
    if (!script) throw new Error('Open a project before saving dialogue.')
    setSaveMessage('Saving dialogue…')
    try {
      const savedCues = await request<DialogueCueRecord[]>(`/api/dialogue?sceneId=${encodeURIComponent(scene.id)}`, {
        method: 'PUT',
        body: JSON.stringify(cues.map(({ audioUrl: _audioUrl, sceneId: _sceneId, ...cue }, position) => ({
          ...cue,
          position,
        }))),
      })
      setScript((current) => updateScriptScene(current, scene.id, (item) => ({
        ...item,
        dialogueCues: savedCues,
        characterIds: dialogueCharacterIds(item.characterIds ?? [], item.dialogueCues, savedCues),
      })))
      setSaveMessage('Dialogue saved')
      return savedCues
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not save dialogue: ${error.message}` : 'Could not save dialogue.')
      throw error
    }
  }

  const editDialogue = (scene: SceneView, cue?: DialogueCueRecord) => {
    setDialogueEditor({ sceneId: scene.id, ...(cue ? { cueId: cue.id } : {}) })
  }

  const saveDialogueCue = async (scene: SceneView, cue: DialogueCueRecord) => {
    const currentCues = [...scene.dialogueCues].sort((left, right) => left.position - right.position)
    const cueIndex = currentCues.findIndex((existing) => existing.id === cue.id)
    const savedCueIndex = cueIndex === -1 ? currentCues.length : cueIndex
    if (cueIndex === -1) currentCues.push(cue)
    else currentCues[savedCueIndex] = cue
    const nextCue = currentCues[savedCueIndex]
    if (nextCue.overlapGroupId) {
      const nextGroupCue = currentCues[savedCueIndex + 1]
      if (nextGroupCue?.overlapGroupId === nextCue.overlapGroupId && nextGroupCue.overlapStart !== null) {
        currentCues[savedCueIndex + 1] = {
          ...nextGroupCue,
          overlapStart: Math.min(nextGroupCue.overlapStart ?? 0, nextCue.line.length),
        }
      }
    }
    const savedCues = await saveDialogue(scene, currentCues)
    const savedCue = savedCues.find((saved) => saved.id === cue.id)
    if (!savedCue) throw new Error('The saved dialogue could not be found.')
    return savedCue
  }

  const updateDialogueCue = (sceneId: string, cue: DialogueCueRecord) => {
    setScript((current) => updateScriptScene(current, sceneId, (scene) => ({
      ...scene, dialogueCues: scene.dialogueCues.map((item) => item.id === cue.id ? cue : item),
    })))
  }

  const removeDialogue = async (scene: SceneView, cue: DialogueCueRecord) => {
    if (!window.confirm(`Remove ${cue.speaker}'s dialogue?`)) return
    const remainingCues = scene.dialogueCues
      .filter((existing) => existing.id !== cue.id)
      .map((existing) => existing.overlapGroupId === cue.overlapGroupId && cue.overlapGroupId
        ? { ...existing, overlapGroupId: null, overlapStart: null }
        : existing)
    try {
      await saveDialogue(scene, remainingCues)
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not remove dialogue: ${error.message}` : 'Could not remove dialogue.')
    }
  }

  const saveArgumentOverlap = async (scene: SceneView, groupedCues: DialogueCueRecord[]) => {
    const updates = new Map(groupedCues.map((cue) => [cue.id, cue]))
    if (updates.size !== groupedCues.length || groupedCues.some((cue) => !scene.dialogueCues.some((item) => item.id === cue.id))) {
      throw new Error('The selected dialogue has changed. Close this form and try again.')
    }
    const currentCues = new Map(scene.dialogueCues.map((cue) => [cue.id, cue]))
    const cueOrder = argumentOverlapEditor?.sceneId === scene.id
      ? argumentOverlapEditor.cueOrder
      : [...scene.dialogueCues].sort((left, right) => left.position - right.position).map((cue) => cue.id)
    const orderedCues = cueOrder.flatMap((cueId) => {
      const cue = updates.get(cueId) ?? currentCues.get(cueId)
      return cue ? [cue] : []
    })
    if (orderedCues.length !== scene.dialogueCues.length) {
      throw new Error('The selected dialogue has changed. Close this form and try again.')
    }
    await saveDialogue(scene, orderedCues)
  }

  const createArgumentOverlap = (scene: SceneView, sourceCueId: string, targetCueId: string) => {
    const originalOrder = [...scene.dialogueCues].sort((left, right) => left.position - right.position)
    const sourceIndex = originalOrder.findIndex((cue) => cue.id === sourceCueId)
    const targetIndex = originalOrder.findIndex((cue) => cue.id === targetCueId)
    const sourceCue = originalOrder[sourceIndex]
    const targetCue = originalOrder[targetIndex]
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex || !sourceCue || !targetCue || sourceCue.overlapGroupId) return

    const cueOrder = [...originalOrder]
    cueOrder.splice(sourceIndex, 1)
    let groupId = targetCue.overlapGroupId ?? undefined
    let groupCueIds: string[]
    if (groupId) {
      const groupCues = cueOrder.filter((cue) => cue.overlapGroupId === groupId)
      if (groupCues.length < 2) return
      const groupStartIndex = cueOrder.findIndex((cue) => cue.overlapGroupId === groupId)
      const shouldInsertBefore = sourceIndex < targetIndex
      cueOrder.splice(groupStartIndex + (shouldInsertBefore ? 0 : groupCues.length), 0, sourceCue)
      groupCueIds = cueOrder
        .filter((cue) => cue.overlapGroupId === groupId || cue.id === sourceCueId)
        .map((cue) => cue.id)
    } else {
      const adjustedTargetIndex = cueOrder.findIndex((cue) => cue.id === targetCueId)
      const shouldInsertBefore = sourceIndex < targetIndex
      cueOrder.splice(adjustedTargetIndex + (shouldInsertBefore ? 0 : 1), 0, sourceCue)
      groupId = undefined
      groupCueIds = shouldInsertBefore ? [sourceCueId, targetCueId] : [targetCueId, sourceCueId]
    }
    setArgumentOverlapEditor({
      sceneId: scene.id,
      cueIds: groupCueIds,
      cueOrder: cueOrder.map((cue) => cue.id),
      ...(groupId ? { groupId } : {}),
    })
  }

  const editArgumentOverlap = (scene: SceneView, groupId: string) => {
    const cueOrder = [...scene.dialogueCues].sort((left, right) => left.position - right.position).map((cue) => cue.id)
    const cueIds = scene.dialogueCues
      .filter((cue) => cue.overlapGroupId === groupId)
      .sort((left, right) => left.position - right.position)
      .map((cue) => cue.id)
    if (cueIds.length < 2) return
    setArgumentOverlapEditor({ sceneId: scene.id, cueIds, cueOrder, groupId })
  }

  const ungroupArgument = async (scene: SceneView, groupId: string) => {
    try {
      await saveDialogue(scene, scene.dialogueCues.map((cue) => cue.overlapGroupId === groupId
        ? { ...cue, overlapGroupId: null, overlapStart: null }
        : cue))
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not ungroup dialogue: ${error.message}` : 'Could not ungroup dialogue.')
    }
  }

  const reorderDialogue = async (scene: SceneView, sourceCueId: string, targetCueId: string, insertAfter: boolean) => {
    const orderedCues = [...scene.dialogueCues].sort((left, right) => left.position - right.position)
    const sourceIndex = orderedCues.findIndex((item) => item.id === sourceCueId)
    const targetIndex = orderedCues.findIndex((item) => item.id === targetCueId)
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return
    if (orderedCues[sourceIndex].overlapGroupId || orderedCues[targetIndex].overlapGroupId) return
    const [movingCue] = orderedCues.splice(sourceIndex, 1)
    const adjustedTargetIndex = orderedCues.findIndex((item) => item.id === targetCueId)
    orderedCues.splice(adjustedTargetIndex + (insertAfter ? 1 : 0), 0, movingCue)
    try {
      await saveDialogue(scene, orderedCues)
    } catch (error) {
      setSaveMessage(error instanceof Error ? `Could not rearrange dialogue: ${error.message}` : 'Could not rearrange dialogue.')
    }
  }

  const filterAct = (act: string) => {
    setStoryboardView('list')
    setActiveAct(act)
    if (act !== 'ALL SCENES' && selectedScene && selectedScene.act !== act) setSelectedId('')
  }

  const actCounts = actRecords.map((act, index) => ({
    act: act.title,
    count: act.scenes.length,
    index,
  }))

  return (
    <div className={`app-shell ${showProjects || isStandalonePage ? 'app-shell-projects' : ''} ${hasInspector ? 'app-shell-inspector' : ''}`}>
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark"><Icon name="film" size={20} /></div>
          <div>
            <div className="brand-name">FRAME<span>WORK</span></div>
            <div className="brand-caption">STORYBOARD STUDIO</div>
          </div>
        </div>

        <div className="project-card">
          <div className="project-kicker">CURRENT PROJECT</div>
          <input
            className="project-title-input"
            aria-label="Script title"
            value={script?.title ?? ''}
            placeholder="No script selected"
            disabled={!script}
            readOnly={!canEditScript}
            onChange={(event) => updateScript({ title: event.target.value })}
          />
          <ShootingSettings script={script} onChange={updateScript} readOnly={!canEditScript} />
        </div>

        <div className="sidebar-section-heading">
          <span>YOUR STORY</span>
          <span className="muted-count">{scenes.length}</span>
        </div>
        <button
          className={`act-link ${activeAct === 'ALL SCENES' ? 'active' : ''}`}
          onClick={() => filterAct('ALL SCENES')}
        >
          <span className="act-dot all-dot" />
          <span>All scenes</span>
          <span className="act-count">{scenes.length}</span>
        </button>
        <nav className="act-nav" aria-label="Filter scenes by act">
          {actCounts.map(({ act, count, index }) => (
            <button
              className={`act-link ${activeAct === act ? 'active' : ''}`}
              key={act}
              onClick={() => filterAct(act)}
            >
              <span className={`act-dot act-dot-${index + 1}`} />
              <span>{act}</span>
              <span className="act-count">{count}</span>
            </button>
          ))}
          <button className="act-link add-act-link" disabled={!script || !canEditScript || (isDramaProject && !route.episodeId)} onClick={() => void addAct()}>
            <span className="act-dot" /><span>+ Add act</span>
          </button>
        </nav>

        <div className="sidebar-divider" />
        <div className="scene-nav-title">SCENES <span>{filteredScenes.length} shown</span></div>
        <div className="scene-nav-list">
          {filteredScenes.map((scene) => (
            <button
              key={scene.id}
              className={`scene-nav-item ${scene.id === (isCharacterOrWardrobeView ? selectedId : selectedScene?.id) ? 'selected' : ''}`}
              aria-pressed={scene.id === selectedId}
              onClick={() => {
                if (!isCharacterOrWardrobeView) setStoryboardView('list')
                toggleSelectedId(scene.id)
              }}
            >
              <span className="scene-nav-number">{String(scene.position + 1).padStart(2, '0')}</span>
              <span className="scene-nav-text">
                <strong>{scene.title}</strong>
                <small>{scene.location}</small>
              </span>
              <span className="scene-nav-marker" />
            </button>
          ))}
          {filteredScenes.length === 0 && <p className="empty-sidebar">No scenes match this search.</p>}
        </div>

        <div className="sidebar-footer">
          <span className="save-indicator"><Icon name="check" size={13} /> {saveMessage}</span>
          <span className="version-label">DATABASE · V1</span>
        </div>
      </aside>

        <header className="topbar">
          <div className="breadcrumb">
            {route.page === 'profile' || route.page === 'settings'
              ? <>
                  <button className="breadcrumb-link" type="button" onClick={openProjects}>Projects</button>
                  <span className="breadcrumb-slash">/</span>
                  <strong>{route.page === 'profile' ? 'Profile' : 'Settings'}</strong>
                </>
              : !route.projectId
              ? <strong>Projects</strong>
              : showProjects
                ? <>
                    <button className="breadcrumb-link" type="button" onClick={openProjects}>Projects</button>
                    <span className="breadcrumb-slash">/</span>
                    <strong>{script?.title ?? 'Drama'}</strong>
                  </>
              : <>
                  <button className="breadcrumb-link" type="button" onClick={openProjects}>Projects</button>
                  <span className="breadcrumb-slash">/</span>
                  {isDramaEpisodeView && script
                    ? <>
                        <button className="breadcrumb-link" type="button" onClick={() => navigateTo(projectPath(script.id))}>{script.title}</button>
                        <span className="breadcrumb-slash">/</span>
                        <strong>{currentEpisode?.title ?? 'Episode'}</strong>
                      </>
                    : <strong>{script?.title ?? 'Storyboard'}</strong>}
                </>}
          </div>
          <div className="topbar-actions">
            {route.projectId && !canEditScript && <span className="shared-project-readonly">Script and characters are read-only</span>}
            {!isStandalonePage && (!route.projectId || canEditScript) && aiSettings?.verified && <button
                className="button button-outline"
                disabled={!selectedWorkspace || (!showProjects && !script)}
                onClick={() => setShowAssistant((open) => !open)}
              >
                <Icon name="spark" size={16} /> Assistant
              </button>}
            {showProjects && !isStandalonePage && (!route.projectId || canEditScript) && <button
                className="button button-outline"
                disabled={!selectedWorkspace || (Boolean(route.projectId) && !script)}
                onClick={openImport}
              >
                <Icon name="plus" size={16} /> Import script
              </button>}
            {!showProjects && !isStandalonePage && <button
                className="button button-outline"
                disabled={!script}
                onClick={() => downloadText(`${script?.title ?? 'script'}-scene-sheet.md`, createSceneSheet(scenes, script?.title ?? 'Script', script?.logline ?? ''))}
              >
                <Icon name="download" size={16} /> One-page script
              </button>}
            <div className="profile-menu" ref={profileMenuRef}>
              <button
                type="button"
                className="avatar"
                aria-label={`Account menu for ${user.name}`}
                aria-haspopup="menu"
                aria-expanded={isProfileMenuOpen}
                title={`${user.name} · ${user.email}`}
                onClick={() => setIsProfileMenuOpen((current) => !current)}
              >
                {user.name[0] ?? 'U'}
              </button>
              {isProfileMenuOpen && (
                <div className="profile-menu-dropdown" role="menu" aria-label="Account menu">
                  <div className="profile-menu-user">
                    <strong>{user.name}</strong>
                    <span>{user.email}</span>
                  </div>
                  <div className="profile-menu-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className={`profile-menu-item${route.page === 'profile' ? ' profile-menu-item-active' : ''}`}
                    onClick={() => navigateTo('/profile')}
                  >
                    Profile
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={`profile-menu-item${route.page === 'settings' ? ' profile-menu-item-active' : ''}`}
                    onClick={() => navigateTo('/settings')}
                  >
                    Settings
                  </button>
                  <div className="profile-menu-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="profile-menu-item profile-menu-item-danger"
                    onClick={() => {
                      setIsProfileMenuOpen(false)
                      void signOut()
                    }}
                  >
                    Logout
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

      <main className="workspace">
        <Outlet context={{
          user, route, script, scripts, characters, canEditScript, canEditCharacters, canEditWardrobe, canEditCallSheet, isDramaBoard, isDramaEpisodeView, currentEpisode,
          loadError, importJobsError: importJobsQuery.error, importCleanupError, visibleImportJobs, isLoading,
          view, activeAct, setActiveAct, search, setSearch, scenes, filteredScenes, selectedScene, selectedId,
          toggleSelectedId, actRecords, speakers, wardrobeItemCount, characterCount, navigateTo, updateScript,
          updateSceneVoice, busyVoiceScenes, sceneVoiceError, openSceneAssistant,
          updateImportJob, openCreateProject, openCreateEpisode, openCreateScene, openCharacterBoard,
          openCharacterPage, openWardrobePage, openScript, openEpisode, deleteProject, deleteEpisode, addAct,
          setStoryboardView, editDialogue, removeDialogue, reorderDialogue, createArgumentOverlap,
          editArgumentOverlap, ungroupArgument, saveSceneActions,
        } satisfies WorkspacePageContext} />
      </main>

      {!showProjects && !isStandalonePage && !isCharacterOrWardrobeView && view !== 'call-sheet' && selectedScene && (
        <aside className="inspector">
          <div className="inspector-header">
            <div>
              <div className="inspector-kicker">SCENE {String(selectedScene.position + 1).padStart(2, '0')} <span>·</span> {selectedScene.act}</div>
              <h2>Scene details</h2>
            </div>
            <div className="inspector-header-actions">
              {openSceneAssistant && (
                <button type="button" className="scene-ai-button" aria-label={`Ask the writing assistant about ${selectedScene.title}`} onClick={() => openSceneAssistant(selectedScene.id)}>
                  <Icon name="spark" size={13} /> Ask AI
                </button>
              )}
              {canEditScript && <button
                className="remove-scene-button"
                aria-label={`Remove scene ${selectedScene.title}`}
                onClick={() => void removeScene(selectedScene.id)}
              >
                <Icon name="trash" size={14} /> Remove scene
              </button>}
              <span className="inspector-indicator" aria-hidden="true"><Icon name="film" size={17} /></span>
            </div>
          </div>

          <div className="inspector-photo">
            <Photo src={selectedScene.imageUrl} alt={`Reference for ${selectedScene.title}`} />
            <span className="photo-caption"><Icon name="image" size={13} /> VISUAL REFERENCE</span>
          </div>
          <fieldset className="inspector-edit-fields" disabled={!canEditScript}>
          <label className="field-label photo-url-label">
            PHOTO URL
            <input
              type="url"
              value={selectedScene.imageUrl}
              placeholder="Paste an image URL"
              onChange={(event) => updateScene(selectedScene.id, { imageUrl: event.target.value })}
            />
          </label>

          <div className="scene-timing-fields">
            <label className="field-label">
              START TIME (MIN)
              <input
                type="number"
                min="0"
                step="1"
                value={Math.floor(selectedScene.startSeconds / 60)}
                onChange={(event) => {
                  const minutes = Number(event.target.value)
                  if (Number.isInteger(minutes) && minutes >= 0) {
                    updateScene(selectedScene.id, { startSeconds: minutes * 60 })
                  }
                }}
              />
            </label>
            <label className="field-label">
              DURATION (MIN)
              <input
                type="number"
                min="1"
                step="1"
                value={Math.floor(selectedScene.durationSeconds / 60)}
                onChange={(event) => {
                  const minutes = Number(event.target.value)
                  if (Number.isInteger(minutes) && minutes > 0) {
                    updateScene(selectedScene.id, { durationSeconds: minutes * 60 })
                  }
                }}
              />
            </label>
          </div>

          <label className="field-label">
            SCENE TITLE
            <input
              className="title-input"
              value={selectedScene.title}
              onChange={(event) => updateScene(selectedScene.id, { title: event.target.value })}
            />
          </label>

          <label className="field-label scene-camera">
            SCENE CAMERA
            <select
              value={selectedScene.camera ?? ''}
              onChange={(event) => updateScene(selectedScene.id, { camera: event.target.value })}
            >
              <option value="">Use project camera{script?.camera ? ` (${script.camera})` : ' (not selected)'}</option>
              {cameraOptions.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>

          <label className="field-label">
            LOCATION
            <span className="input-with-icon"><Icon name="pin" size={15} />
              <input
                value={selectedScene.location}
                onChange={(event) => updateScene(selectedScene.id, { location: event.target.value })}
              />
            </span>
          </label>

          <label className="field-label">
            LOCATION NOTES
            <textarea
              rows={3}
              value={selectedScene.locationDescription}
              placeholder="Time of day, atmosphere, layout..."
              onChange={(event) => updateScene(selectedScene.id, { locationDescription: event.target.value })}
            />
          </label>

          <div className="scene-heading-grid">
            <label className="field-label">
              INT / EXT
              <select
                value={selectedScene.setting ?? ''}
                onChange={(event) => updateScene(selectedScene.id, { setting: event.target.value })}
              >
                <option value="">—</option>
                {['INT.', 'EXT.', 'INT./EXT.', 'EXT./INT.', 'EST.'].map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>
            <label className="field-label">
              TIME OF DAY
              <input
                value={selectedScene.timeOfDay ?? ''}
                maxLength={60}
                placeholder="DAY, NIGHT..."
                onChange={(event) => updateScene(selectedScene.id, { timeOfDay: event.target.value })}
              />
            </label>
          </div>

          <div className="scene-heading-grid two">
            <label className="field-label">
              TRANSITION IN
              <input
                value={selectedScene.transitionIn ?? ''}
                maxLength={60}
                placeholder="FADE IN:"
                onChange={(event) => updateScene(selectedScene.id, { transitionIn: event.target.value })}
              />
            </label>
            <label className="field-label">
              TRANSITION OUT
              <input
                value={selectedScene.transitionOut ?? ''}
                maxLength={60}
                placeholder="CUT TO:"
                onChange={(event) => updateScene(selectedScene.id, { transitionOut: event.target.value })}
              />
            </label>
          </div>

          <label className="field-label">
            ACTION
            <textarea
              rows={6}
              value={selectedScene.action}
              placeholder="Describe what we see and hear..."
              onChange={(event) => updateScene(selectedScene.id, { action: event.target.value })}
            />
          </label>

          {script?.aiVideo && (
            <details className="visual-blueprint">
              <summary>AI video visual blueprint</summary>
              <p>Describe the visible details for this scene. Use Props &amp; Business and Wardrobe for objects and clothing.</p>
              {visualBlueprintFields.map(({ key, label, placeholder }) => (
                <label className="field-label" key={key}>
                  {label}
                  <textarea
                    rows={key === 'shotBreakdown' || key === 'aiVideoPrompt' ? 4 : 2}
                    maxLength={key === 'shotBreakdown' || key === 'aiVideoPrompt' ? 10000 : 2000}
                    value={selectedScene.visualBlueprint?.[key] ?? ''}
                    placeholder={placeholder}
                    onChange={(event) => updateScene(selectedScene.id, {
                      visualBlueprint: { ...emptyVisualBlueprint(), ...selectedScene.visualBlueprint, [key]: event.target.value },
                    })}
                  />
                </label>
              ))}
            </details>
          )}

          <div className="field-label">
            <div className="field-title-row">
              <span>SUBHEADERS, SHOTS & INTERCUTS</span>
              <span className="prop-count">{(selectedScene.elements ?? []).length}</span>
            </div>
            <div className="scene-element-list">
              {(selectedScene.elements ?? []).map((element, elementIndex, list) => (
                <div className="scene-element-row" key={element.id ?? elementIndex}>
                  <select
                    value={element.type}
                    aria-label="Element type"
                    onChange={(event) => void saveSceneElements(selectedScene.id, list.map((item, i) => i === elementIndex
                      ? { ...item, type: event.target.value as SceneElement['type'] } : item))}
                  >
                    <option value="subheader">Subheader</option>
                    <option value="shot">Shot</option>
                    <option value="intercut">Intercut</option>
                  </select>
                  <input
                    defaultValue={element.text}
                    maxLength={300}
                    aria-label="Element text"
                    onBlur={(event) => {
                      const text = event.target.value.trim()
                      if (text && text !== element.text) {
                        void saveSceneElements(selectedScene.id, list.map((item, i) => i === elementIndex ? { ...item, text } : item))
                      }
                    }}
                  />
                  <button type="button" aria-label="Remove element"
                    onClick={() => void saveSceneElements(selectedScene.id, list.filter((_, i) => i !== elementIndex))}>
                    <Icon name="close" size={12} />
                  </button>
                </div>
              ))}
            </div>
            <form
              className="add-prop-form"
              onSubmit={(event) => {
                event.preventDefault()
                const text = newElementText.trim()
                if (!text) return
                void saveSceneElements(selectedScene.id, [...(selectedScene.elements ?? []), { type: newElementType, text }])
                setNewElementText('')
              }}
            >
              <select value={newElementType} aria-label="New element type" onChange={(event) => setNewElementType(event.target.value as SceneElement['type'])}>
                <option value="subheader">Subheader</option>
                <option value="shot">Shot</option>
                <option value="intercut">Intercut</option>
              </select>
              <input value={newElementText} onChange={(event) => setNewElementText(event.target.value)} placeholder="e.g. Hallway, Filbert's POV..." aria-label="New element text" />
              <button type="submit" disabled={!newElementText.trim()} aria-label="Add element"><Icon name="plus" size={17} /></button>
            </form>
          </div>

          <div className="field-label props-label">
            <div className="field-title-row">
              <span>PROPS & BUSINESS</span>
              <span className="prop-count">{selectedScene.props.length} ideas</span>
            </div>
            <div className="prop-list">
              {selectedScene.props.map((prop) => (
                <span className="prop-chip" key={prop}>
                  <span className="prop-chip-dot" />{prop}
                  <button onClick={() => removeProp(prop)} aria-label={`Remove ${prop}`}><Icon name="close" size={12} /></button>
                </span>
              ))}
              {selectedScene.props.length === 0 && <span className="empty-props">Add the objects and actions that make this moment feel real.</span>}
            </div>
            <form className="add-prop-form" onSubmit={addProp}>
              <input
                value={newProp}
                onChange={(event) => setNewProp(event.target.value)}
                placeholder="Add a prop or action..."
                aria-label="New prop or action"
              />
              <button type="submit" disabled={!newProp.trim()} aria-label="Add prop"><Icon name="plus" size={17} /></button>
            </form>
          </div>
          </fieldset>

          {canEditScript && (hasPendingChanges || isSaving) && (
            <SaveOverlay isSaving={isSaving} hasPendingChanges={hasPendingChanges} onSave={() => void saveChanges()} />
          )}

          <div className="inspector-bottom">
            <div className="tone-card"><span className="tone-orb" /><div><small>SCENE TONE</small><strong>{selectedScene.emotion}</strong></div><span className="tone-shot">{selectedScene.shot}</span></div>
            <p><Icon name="check" size={13} /> {saveMessage}</p>
          </div>
        </aside>
      )}
      {(!route.projectId || canEditScript) && (showProjects || !selectedScene) && !isStandalonePage && (hasPendingChanges || isSaving) && (
        <SaveOverlay floating isSaving={isSaving} hasPendingChanges={hasPendingChanges} onSave={() => void saveChanges()} />
      )}
      {showCreateProject && (
        <div
          className="project-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isCreatingProject) setShowCreateProject(false)
          }}
        >
          <section className="project-modal project-create-modal" role="dialog" aria-modal="true" aria-labelledby="create-project-title">
            <div className="project-modal-heading">
              <div>
                <span className="project-modal-kicker">START A STORYBOARD</span>
                <h2 id="create-project-title">New project</h2>
              </div>
              <button
                type="button"
                className="project-modal-close"
                aria-label="Close new project dialog"
                disabled={isCreatingProject}
                onClick={() => setShowCreateProject(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <form onSubmit={(event) => void createScript(event)}>
              <label className="project-modal-name">
                STORYBOARD NAME
                <input
                  autoFocus
                  required
                  maxLength={200}
                  value={newProjectTitle}
                  onChange={(event) => setNewProjectTitle(event.target.value)}
                  placeholder="Give your project a name"
                />
              </label>
              <fieldset className="project-type-picker">
                <legend>CHOOSE A FORMAT</legend>
                {projectFormatOptions.map((option) => (
                  <label key={`${option.projectType}-${option.aiVideo}`} className={`project-type-option ${newProjectType === option.projectType && newAiVideo === option.aiVideo ? 'project-type-option-selected' : ''}`}>
                    <input type="radio" name="project-type" value={projectFormatValue(option)} checked={newProjectType === option.projectType && newAiVideo === option.aiVideo} onChange={() => { setNewProjectType(option.projectType); setNewAiVideo(option.aiVideo) }} />
                    <span className="project-type-option-copy">
                      <strong>{option.label}</strong>
                      <small>{option.description}</small>
                    </span>
                    <span className="project-type-runtime">{option.runtimeLabel}</span>
                  </label>
                ))}
              </fieldset>
              {createProjectError && <p className="project-modal-error" role="alert">{createProjectError}</p>}
              <div className="project-modal-actions">
                <button
                  className="button button-outline"
                  type="button"
                  disabled={isCreatingProject}
                  onClick={() => setShowCreateProject(false)}
                >
                  Cancel
                </button>
                <button className="button button-primary" type="submit" disabled={!newProjectTitle.trim() || isCreatingProject}>
                  {isCreatingProject ? 'Creating…' : 'Create project'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {canEditScript && showCreateEpisode && (
        <div
          className="project-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isCreatingEpisode) setShowCreateEpisode(false)
          }}
        >
          <section className="project-modal" role="dialog" aria-modal="true" aria-labelledby="create-episode-title">
            <div className="project-modal-heading">
              <div>
                <span className="project-modal-kicker">DRAMA BOARD</span>
                <h2 id="create-episode-title">{script?.episodes.length === 0 ? 'Create first episode' : 'Create episode'}</h2>
              </div>
              <button
                type="button"
                className="project-modal-close"
                aria-label="Close create episode dialog"
                disabled={isCreatingEpisode}
                onClick={() => setShowCreateEpisode(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <form onSubmit={(event) => void createEpisode(event)}>
              <label className="project-modal-name">
                EPISODE SUBTITLE
                <input
                  autoFocus
                  required
                  maxLength={200}
                  value={newEpisodeSubtitle}
                  onChange={(event) => setNewEpisodeSubtitle(event.target.value)}
                  placeholder="For example, The Arrival"
                />
              </label>
              <p className="project-modal-hint">
                This will be saved as {script?.episodes.length === 0 ? 'Episode 1' : `Episode ${(script?.episodes.length ?? 0) + 1}`}.
              </p>
              {createEpisodeError && <p className="project-modal-error" role="alert">{createEpisodeError}</p>}
              <div className="project-modal-actions">
                <button
                  className="button button-outline"
                  type="button"
                  disabled={isCreatingEpisode}
                  onClick={() => setShowCreateEpisode(false)}
                >
                  Cancel
                </button>
                <button className="button button-primary" type="submit" disabled={!newEpisodeSubtitle.trim() || isCreatingEpisode}>
                  {isCreatingEpisode ? 'Creating…' : 'Create episode'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {showAssistant && (!route.projectId || canEditScript) && aiSettings?.verified && !isStandalonePage && aiContext
        && aiContext.projectId === route.projectId && aiContext.episodeId === route.episodeId
        && (!route.projectId ? (
        <AssistantPanel key="workspace" context={aiContext} onClose={() => setShowAssistant(false)} onCreateProject={createScriptFromAssistant} />
      ) : script && (
        <AssistantPanel
          key={script.id}
          context={aiContext}
          onClose={() => setShowAssistant(false)}
          onUseLogline={(text) => updateScript({ logline: text })}
          onUseTitle={(text) => updateScript({ title: text })}
          onSetSceneAction={assistantScene ? (text, mode) => updateScene(assistantScene.id, {
            action: mode === 'append' && assistantScene.action.trim() ? `${assistantScene.action.trimEnd()}\n\n${text}` : text,
          }) : undefined}
          sceneApi={{
            createScene: createSceneFromAssistant,
            updateFields: updateSceneFieldsFromAssistant,
            addDialogue: addDialogueFromAssistant,
            addVoices: addVoicesFromAssistant,
          }}
        />
      ))}
      {(!route.projectId || canEditScript) && showImport && (
        <div
          className="project-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isImporting) closeImport()
          }}
        >
          <section className="project-modal import-modal" role="dialog" aria-modal="true" aria-labelledby="import-script-title">
            <div className="project-modal-heading">
              <div>
                <span className="project-modal-kicker">SCREENPLAY</span>
                <h2 id="import-script-title">Import script</h2>
                <p className="character-modal-subtitle">{isDramaBoard ? 'Choose a screenplay file. It becomes a new episode in this drama.' : 'Choose a screenplay file. It becomes a new project.'}</p>
              </div>
              <button type="button" className="project-modal-close" aria-label="Close import dialog" disabled={isImporting} onClick={closeImport}>
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="scene-heading-grid">
              {!isDramaBoard && (
                <label className="project-modal-name">
                  PROJECT TITLE
                  <input maxLength={200} value={importTitle} disabled={isAiParsing || isImporting} onChange={(event) => setImportTitle(event.target.value)} placeholder="My screenplay" />
                </label>
              )}
              {!isDramaBoard && (
                <label className="project-modal-name">
                  TYPE
                  <select value={importType} disabled={isAiParsing || isImporting} onChange={(event) => setImportType(event.target.value as ProjectType)}>
                    <option value="movie">Movie</option>
                    <option value="reel">Reel</option>
                    <option value="drama">Drama</option>
                  </select>
                </label>
              )}
              {(isDramaBoard || importType === 'drama') && (
                <label className="project-modal-name">
                  EPISODE NAME
                  <input maxLength={200} value={importSubtitle} disabled={isAiParsing || isImporting} onChange={(event) => setImportSubtitle(event.target.value)} placeholder="Pilot" />
                </label>
              )}
            </div>
            <p className="import-summary">Import queues the extracted text for the local worker to analyze scene by scene, including non-speaking characters. A progress card appears on the dashboard. Processing can continue after you close the browser while the worker is running. Provider charges may apply. AI parse runs immediately if you want to review first.</p>
            <input
              type="file"
              accept=".pdf,.fountain,.txt,.spmd,application/pdf,text/plain"
              aria-label="Script file"
              disabled={isImporting || isAiParsing || isReadingImport}
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void readImportFile(file)
                event.target.value = ''
              }}
            />
            <p className="import-summary">PDF (up to 3 MB), Fountain, TXT, or SPMD. The server extracts PDF text only; scanned content is not read and pages without text are rejected. AI analysis supports up to {maxAiScriptScenes} scenes and 400,000 characters per scene.</p>
            {isReadingImport && <p className="import-summary" role="status">Reading file…</p>}
            {isAiParsing && aiParseProgress && <p className="import-summary" role="status">AI preview: {aiParseProgress.completed} of {aiParseProgress.total} scenes. Keep this dialog open until the preview finishes.</p>}
            {importFileName && <p className="import-summary">Selected: {importFileName}</p>}
            {importText.trim() && (
              <p className="import-summary" role="status">
                {importPreview.length === 0
                  ? 'No scenes found. Scene headings need to start with INT. or EXT.'
                  : `${aiScenes ? 'AI parsed' : 'Found'} ${importPreview.length} scene${importPreview.length === 1 ? '' : 's'}, ${importPreview.reduce((sum, scene) => sum + scene.cues.length, 0)} dialogue lines, ${importPreview.reduce((sum, scene) => sum + scene.notes.length, 0)} action notes and ${importCharacterCount} character${importCharacterCount === 1 ? '' : 's'}. They will be added in a new act.`}
              </p>
            )}
            {aiScenes && (
              <details className="import-summary">
                <summary>Review AI-detected appearances by scene</summary>
                <p>AI can miss characters or confuse names. Dialogue speakers are also assigned, including off-screen speakers. You can adjust assignments after importing.</p>
                <ul>
                  {aiScenes.map((scene, index) => (
                    <li key={index}>{scene.sceneNumber ? `${scene.sceneNumber} ` : ''}{scene.title}: {scene.characters?.join(', ') || 'No appearances detected'}</li>
                  ))}
                </ul>
              </details>
            )}
            {importError && <p className="project-modal-error" role="alert">{importError}</p>}
            <div className="project-modal-actions">
              <button type="button" className="button button-outline" disabled={isImporting} onClick={closeImport}>Cancel</button>
              <button
                type="button"
                className="button button-outline"
                disabled={isImporting || isReadingImport || isAiParsing || !importText.trim()}
                title={`Uses your configured AI connection; supports up to ${maxAiScriptScenes} scenes per script.`}
                onClick={() => void parseWithAi()}
              >
                {isAiParsing ? 'AI parsing…' : aiScenes ? 'Re-run AI parse' : 'AI parse'}
              </button>
              {aiParseFailed && (
                <button type="button" className="button button-outline" disabled={isImporting || isReadingImport || isAiParsing || localPreview.length === 0 || (isDramaBoard ? !importSubtitle.trim() : !importTitle.trim() || (importType === 'drama' && !importSubtitle.trim()))} onClick={() => void importScreenplay(false)}>
                  Import without AI
                </button>
              )}
              <button type="button" className="button button-primary" disabled={isImporting || isReadingImport || isAiParsing || importPreview.length === 0 || (isDramaBoard ? !importSubtitle.trim() : !importTitle.trim() || (importType === 'drama' && !importSubtitle.trim()))} onClick={() => void importScreenplay()}>
                {isImporting ? 'Queuing…' : isAiParsing ? 'Analyzing…' : isDramaBoard ? 'Import as new episode' : 'Import as new project'}
              </button>
            </div>
          </section>
        </div>
      )}
      {canEditScript && showCreateScene && (
        <div
          className="project-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isCreatingScene) setShowCreateScene(false)
          }}
        >
          <section className="project-modal" role="dialog" aria-modal="true" aria-labelledby="create-scene-title">
            <div className="project-modal-heading">
              <div>
                <span className="project-modal-kicker">STORYBOARD</span>
                <h2 id="create-scene-title">Add scene</h2>
              </div>
              <button
                type="button"
                className="project-modal-close"
                aria-label="Close add scene dialog"
                disabled={isCreatingScene}
                onClick={() => setShowCreateScene(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <form onSubmit={(event) => void createScene(event)}>
              <label className="project-modal-name">
                SCENE TITLE
                <input
                  autoFocus
                  required
                  maxLength={200}
                  value={newSceneTitle}
                  onChange={(event) => setNewSceneTitle(event.target.value)}
                  placeholder="Scene 01"
                />
              </label>
              <label className="project-modal-name scene-act-picker">
                ADD TO ACT
                <select
                  required
                  value={newSceneActId}
                  onChange={(event) => {
                    const previousAct = actRecords.find((act) => act.id === newSceneActId)
                    const nextAct = actRecords.find((act) => act.id === event.target.value)
                    setNewSceneActId(event.target.value)
                    if (previousAct && nextAct && newSceneTitle === nextSceneTitle(previousAct)) {
                      setNewSceneTitle(nextSceneTitle(nextAct))
                    }
                  }}
                >
                  {actRecords.map((act) => <option value={act.id} key={act.id}>{act.title}</option>)}
                </select>
              </label>
              {createSceneError && <p className="project-modal-error" role="alert">{createSceneError}</p>}
              <div className="project-modal-actions">
                <button
                  className="button button-outline"
                  type="button"
                  disabled={isCreatingScene}
                  onClick={() => setShowCreateScene(false)}
                >
                  Cancel
                </button>
                <button className="button button-primary" type="submit" disabled={!newSceneTitle.trim() || !newSceneActId || isCreatingScene}>
                  {isCreatingScene ? 'Creating…' : 'Create scene'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {isCharacterBoardOpen && script && (
        <CharacterBoardModal
          key={`${script.id}:${route.episodeId || 'board'}`}
          variant={isDramaBoard ? 'drawer' : 'modal'}
          script={script}
          readOnly={!canEditCharacters}
          episodeId={isDramaEpisodeView ? route.episodeId : undefined}
          scene={scenes.find((scene) => scene.id === characterBoardSceneId)}
          onClose={closeCharacterBoard}
          onSceneCharactersChange={updateSceneCharacterIds}
        />
      )}
      {canEditScript && dialogueEditor && dialogueEditorScene && script && (
        <DialogueCueModal
          scene={dialogueEditorScene}
          scriptId={script.id}
          episodeId={isDramaEpisodeView ? route.episodeId : undefined}
          cue={dialogueEditorCue}
          onClose={() => setDialogueEditor(null)}
          onCharacterCreated={(scene, character) => updateSceneVoice(scene, character)}
          onSave={saveDialogueCue}
          onAudioUploaded={updateDialogueCue}
        />
      )}
      {canEditScript && argumentOverlapEditor && argumentOverlapEditorScene && argumentOverlapEditorCues.length > 1 && (
        <ArgumentOverlapModal
          scene={argumentOverlapEditorScene}
          cues={argumentOverlapEditorCues}
          existingGroupId={argumentOverlapEditor.groupId}
          onClose={() => setArgumentOverlapEditor(null)}
          onSave={saveArgumentOverlap}
        />
      )}
    </div>
  )
}
