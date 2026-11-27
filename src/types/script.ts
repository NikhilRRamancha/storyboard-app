export type DialogueCueRecord = {
  id: string
  sceneId: string
  position: number
  timecode: string
  seconds: number
  speaker: string
  line: string
  delivery: string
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
  dialogueCues: DialogueCueRecord[]
}

export type ActRecord = {
  id: string
  scriptId: string
  title: string
  position: number
  scenes: SceneRecord[]
}

export type ScriptRecord = {
  id: string
  ownerUserId: string
  title: string
  logline: string
  runtimeSeconds: number
  acts: ActRecord[]
}

export type ScriptSummary = Pick<ScriptRecord, 'id' | 'title' | 'logline' | 'runtimeSeconds'>

export type SceneView = SceneRecord & {
  act: string
}
