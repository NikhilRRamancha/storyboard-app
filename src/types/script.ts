export type DialogueCueRecord = {
  id: string
  sceneId: string
  position: number
  timecode: string
  seconds: number
  speaker: string
  characterId: string | null
  line: string
  delivery: string
  audioUrl: string | null
  overlapGroupId: string | null
  overlapStart: number | null
}

export type SceneRecord = {
  id: string
  actId: string
  position: number
  startSeconds: number
  durationSeconds: number
  title: string
  location: string
  locationDescription: string
  action: string
  emotion: string
  shot: string
  props: string[]
  imageUrl: string
  characterIds?: string[]
  dialogueCues: DialogueCueRecord[]
}

export type CharacterRecord = {
  id: string
  scriptId: string
  episodeId: string | null
  position: number
  name: string
  aliases: string[]
  category: CharacterCategory
  gender: string
  age: string
  description: string
  height: string
  build: string
  mannerisms: string
  photoUrl: string | null
  voiceUrl: string | null
}

export type CharacterCategory = 'main' | 'supporting' | 'background'

export type ActRecord = {
  id: string
  scriptId: string
  episodeId: string | null
  title: string
  position: number
  scenes: SceneRecord[]
}

export type ProjectType = 'movie' | 'reel' | 'drama'

export type EpisodeRecord = {
  id: string
  scriptId: string
  title: string
  subtitle: string
  position: number
  createdAt?: string
  updatedAt?: string
}

export type ScriptRecord = {
  id: string
  ownerUserId: string
  title: string
  logline: string
  projectType: ProjectType
  runtimeSeconds: number
  episodes: EpisodeRecord[]
  acts: ActRecord[]
}

export type ScriptSummary = Pick<ScriptRecord, 'id' | 'title' | 'logline' | 'projectType' | 'runtimeSeconds'>

export type SceneView = SceneRecord & {
  act: string
}
