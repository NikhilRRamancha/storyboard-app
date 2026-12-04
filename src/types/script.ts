import type { ProjectType } from '../../shared/project-formats'
import type { VisualBlueprint } from '../../shared/visual-blueprint'

export type { ProjectType } from '../../shared/project-formats'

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
  extension?: string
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
  camera: string
  props: string[]
  visualBlueprint?: Partial<VisualBlueprint>
  imageUrl: string
  characterIds?: string[]
  sceneNumber?: string
  setting?: string
  timeOfDay?: string
  transitionIn?: string
  transitionOut?: string
  elements?: SceneElement[]
  actions?: SceneAction[]
  dialogueCues: DialogueCueRecord[]
}

export type SceneElement = { id?: string; type: 'subheader' | 'shot' | 'intercut'; text: string }

export type SceneAction = { id?: string; afterCueId: string | null; text: string }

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

export type WardrobeItem = {
  id: string
  scriptId: string
  name: string
  description: string
  imageUrl: string | null
}

export type WardrobeOutfit = {
  id: string
  sceneId: string
  name: string
  wardrobeIds: string[]
}

export type WardrobeAssignment = {
  sceneId: string
  characterId: string
  wardrobeId: string
}

export type WardrobeData = {
  items: WardrobeItem[]
  assignments: WardrobeAssignment[]
  sceneItems: { sceneId: string; wardrobeId: string }[]
  outfits: WardrobeOutfit[]
  sceneReferences: { id: string; name: string }[]
  characterReferences: { id: string; name: string }[]
}

export type ActRecord = {
  id: string
  scriptId: string
  episodeId: string | null
  title: string
  position: number
  scenes: SceneRecord[]
}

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
  workspaceId?: string
  title: string
  logline: string
  projectType: ProjectType
  aiVideo?: boolean
  runtimeSeconds: number
  camera: string
  lens: string
  pictureFormat: string
  episodes: EpisodeRecord[]
  acts: ActRecord[]
}

export type ScriptSummary = Pick<ScriptRecord, 'id' | 'title' | 'logline' | 'projectType' | 'aiVideo' | 'runtimeSeconds'> & {
  isOwner?: boolean
  canViewWardrobe?: boolean
  canViewProject?: boolean
  canManageProject?: boolean
}

export type ScriptPatch = Partial<Pick<ScriptRecord, 'title' | 'logline' | 'runtimeSeconds' | 'camera' | 'lens' | 'pictureFormat'>>

export type SceneView = SceneRecord & {
  act: string
}
