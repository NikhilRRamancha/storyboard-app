import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest } from '../lib/api'
import type { CharacterRecord, ScriptPatch, ScriptRecord, ScriptSummary, WardrobeData } from '../types/script'
import type { ImportJob } from '../../shared/import-jobs'
import type { ProductionPermissions } from '../../shared/production-permissions'

const assetRefreshInterval = 45 * 60 * 1000
// Another tab can clear a completed job before this dashboard sees it.
const dashboardRefreshInterval = 30 * 1000

export const scriptKeys = {
  all: ['scripts'] as const,
  detail: (scriptId: string, episodeId: string) => ['script', scriptId, episodeId] as const,
  details: (scriptId: string) => ['script', scriptId] as const,
}

export type ProjectAccess = {
  project: { id: string; title: string; projectType: string }
  permissions: ProductionPermissions
  canManageProject: boolean
  isOwner: boolean
}

export function useProjectAccess(projectId: string, enabled = true) {
  return useQuery({
    queryKey: ['project-access', projectId],
    queryFn: ({ signal }) => apiRequest<ProjectAccess>(`/api/project-access?scriptId=${encodeURIComponent(projectId)}`, { signal }),
    enabled: enabled && Boolean(projectId),
    staleTime: 0,
    refetchInterval: 30_000,
  })
}

export const characterKeys = {
  project: (scriptId: string) => ['characters', scriptId] as const,
  list: (scriptId: string, episodeId: string) => ['characters', scriptId, episodeId] as const,
}

export function useScripts(refreshDashboard = false, workspaceId = '') {
  return useQuery({
    queryKey: [...scriptKeys.all, workspaceId],
    queryFn: ({ signal }) => apiRequest<ScriptSummary[]>(`/api/scripts?workspaceId=${encodeURIComponent(workspaceId)}`, { signal }),
    enabled: Boolean(workspaceId),
    refetchInterval: refreshDashboard ? dashboardRefreshInterval : false,
  })
}

export const importJobsKey = ['import-jobs'] as const

export function useImportJobs() {
  return useQuery({
    queryKey: importJobsKey,
    queryFn: ({ signal }) => apiRequest<ImportJob[]>('/api/import-jobs', { signal }),
    refetchInterval: 5000,
  })
}

export function hasImportedResult(job: ImportJob, scripts: ScriptSummary[], script: ScriptRecord | null) {
  if (job.status !== 'completed' || !job.resultScriptId) return false
  if (!job.targetScriptId) return scripts.some((item) => item.id === job.resultScriptId)
  return script?.id === job.resultScriptId
    && script.id === job.targetScriptId
    && Boolean(job.resultEpisodeId && script.episodes.some((episode) => episode.id === job.resultEpisodeId))
}

export const aiSettingsKey = ['ai-settings'] as const

export function useAiSettings() {
  return useQuery({
    queryKey: aiSettingsKey,
    queryFn: ({ signal }) => apiRequest<{ configured: boolean; verified: boolean }>('/api/ai-settings', { signal }),
    staleTime: 5 * 60 * 1000,
  })
}

export function mergeScriptRefresh(current: ScriptRecord | undefined, loaded: ScriptRecord, patch?: ScriptPatch) {
  if (!current) return { ...loaded, ...patch }
  const audioUrls = new Map(loaded.acts.flatMap((act) => act.scenes.flatMap((scene) =>
    scene.dialogueCues.map((cue) => [cue.id, cue.audioUrl] as const),
  )))
  return {
    ...current,
    ...patch,
    episodes: loaded.episodes,
    acts: current.acts.map((act) => ({
      ...act,
      scenes: act.scenes.map((scene) => ({
        ...scene,
        dialogueCues: scene.dialogueCues.map((cue) =>
          audioUrls.has(cue.id) ? { ...cue, audioUrl: audioUrls.get(cue.id) ?? null } : cue),
      })),
    })),
  }
}

export function useScript(scriptId: string, episodeId: string, getPendingPatch: () => ScriptPatch | undefined) {
  const queryClient = useQueryClient()
  return useQuery<ScriptRecord>({
    queryKey: scriptKeys.detail(scriptId, episodeId),
    enabled: Boolean(scriptId),
    staleTime: assetRefreshInterval,
    refetchInterval: (query) => !episodeId && query.state.data?.projectType === 'drama'
      ? dashboardRefreshInterval
      : assetRefreshInterval,
    queryFn: async ({ signal }) => {
      const query = episodeId ? `?episodeId=${encodeURIComponent(episodeId)}` : ''
      const loaded = await apiRequest<ScriptRecord>(`/api/scripts/${encodeURIComponent(scriptId)}${query}`, { signal })
      // Refresh expiring audio URLs without replacing unsaved storyboard edits.
      return mergeScriptRefresh(queryClient.getQueryData(scriptKeys.detail(scriptId, episodeId)), loaded, getPendingPatch())
    },
  })
}

export function useCharacters(scriptId: string, episodeId = '') {
  return useQuery({
    queryKey: characterKeys.list(scriptId, episodeId),
    enabled: Boolean(scriptId),
    staleTime: assetRefreshInterval,
    refetchInterval: assetRefreshInterval,
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({ scriptId })
      if (episodeId) query.set('episodeId', episodeId)
      return apiRequest<CharacterRecord[]>(`/api/characters?${query}`, { signal })
    },
  })
}

export function useRefreshCharacters(scriptId: string) {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: characterKeys.project(scriptId) })
}

export const wardrobeKeys = {
  project: (scriptId: string) => ['wardrobe', scriptId] as const,
}

export function useWardrobe(scriptId: string) {
  return useQuery({
    queryKey: wardrobeKeys.project(scriptId),
    enabled: Boolean(scriptId),
    staleTime: assetRefreshInterval,
    refetchInterval: assetRefreshInterval,
    queryFn: ({ signal }) =>
      apiRequest<WardrobeData>(`/api/wardrobe?scriptId=${encodeURIComponent(scriptId)}`, { signal }),
  })
}

export function useRefreshWardrobe(scriptId: string) {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: wardrobeKeys.project(scriptId) })
}
