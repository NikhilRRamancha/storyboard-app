export type ImportJobStatus = 'queued' | 'running' | 'failed' | 'completed'

export type ImportJob = {
  id: string
  targetScriptId: string | null
  projectTitle: string
  projectType: 'movie' | 'reel' | 'drama'
  episodeSubtitle: string
  status: ImportJobStatus
  totalScenes: number
  completedScenes: number
  error: string
  resultScriptId: string | null
  resultEpisodeId: string | null
}

export const maxAiScriptScenes = 200
