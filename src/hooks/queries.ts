import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest } from '../lib/api'
import type { CharacterRecord, ScriptRecord, ScriptSummary, WardrobeData } from '../types/script'

type ScriptPatch = Partial<Pick<ScriptRecord, 'title' | 'logline' | 'runtimeSeconds'>>
const assetRefreshInterval = 45 * 60 * 1000

export const scriptKeys = {
  all: ['scripts'] as const,
  detail: (scriptId: string, episodeId: string) => ['script', scriptId, episodeId] as const,
  details: (scriptId: string) => ['script', scriptId] as const,
}

export const characterKeys = {
  project: (scriptId: string) => ['characters', scriptId] as const,
  list: (scriptId: string, episodeId: string) => ['characters', scriptId, episodeId] as const,
}

export function useScripts() {
  return useQuery({
    queryKey: scriptKeys.all,
    queryFn: ({ signal }) => apiRequest<ScriptSummary[]>('/api/scripts', { signal }),
  })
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
  return useQuery({
    queryKey: scriptKeys.detail(scriptId, episodeId),
    enabled: Boolean(scriptId),
    staleTime: assetRefreshInterval,
    refetchInterval: assetRefreshInterval,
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
