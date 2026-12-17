import { previsSceneSchema, type PrevisScene } from '../../shared/previs'
import { getSceneCharacters, characterMatchesCue } from './sceneCharacters'
import type { CharacterRecord, SceneView, ScriptRecord } from '../types/script'

export function resolvePrevisUrl(configuredUrl: string | undefined, hostOrigin: string, development: boolean) {
  if (!configuredUrl && !development) throw new Error('Set VITE_SCENE_PREVIEW_URL to the deployed scene-preview app.')
  const fallback = new URL(hostOrigin)
  fallback.port = '3001'
  const url = new URL(configuredUrl || fallback.origin)
  if (url.username || url.password || (url.protocol !== 'https:' && !(development && url.protocol === 'http:'))) {
    throw new Error('The scene-preview URL must use HTTPS outside development and must not contain credentials.')
  }
  return url
}

export function toPrevisScene(scene: SceneView, script: ScriptRecord, characters: CharacterRecord[]): PrevisScene {
  const duration = Math.max(1, Math.min(7200, scene.durationSeconds || 240))
  const focalLength = Number(script.lens.match(/(\d+(?:\.\d+)?)\s*mm/i)?.[1] ?? 35)
  const ratio = script.pictureFormat.match(/\((\d+(?:\.\d+)?):(\d+(?:\.\d+)?)\)/)
  const sceneCharacters = getSceneCharacters(scene, characters)
  const cast: PrevisScene['cast'] = sceneCharacters.map(({ id, name, description, gender, age, height, build, mannerisms }) => ({
    id, name, description, appearance: [gender, age, height, build, mannerisms].filter(Boolean).join(', '),
  }))
  for (const cue of scene.dialogueCues) {
    if (!sceneCharacters.some((character) => characterMatchesCue(character, cue))
      && !cast.some((character) => character.id === cue.characterId || character.name === cue.speaker)) {
      cast.push({ id: cue.characterId ?? `speaker-${cue.speaker}`, name: cue.speaker })
    }
  }
  const cues = [...scene.dialogueCues].sort((left, right) => left.position - right.position)
  const hasTiming = cues.some((cue) => cue.seconds > scene.startSeconds)
  const totalWeight = cues.reduce((sum, cue) => sum + cue.line.length + 20, 0)
  let elapsedWeight = 0
  return previsSceneSchema.parse({
    id: scene.id, title: scene.title, location: scene.location, action: scene.action,
    shot: scene.shot, emotion: scene.emotion,
    locationDescription: scene.locationDescription,
    visualBlueprint: scene.visualBlueprint,
    setting: scene.setting, timeOfDay: scene.timeOfDay,
    transitionIn: scene.transitionIn, transitionOut: scene.transitionOut,
    elements: scene.elements, actions: scene.actions,
    duration, cameraLabel: scene.camera || script.camera, lensLabel: script.lens,
    focalLength, aspect: ratio ? Number(ratio[1]) / Number(ratio[2]) : 16 / 9,
    cast, props: scene.props,
    dialogue: cues.map((cue) => {
      const time = hasTiming ? Math.max(0, Math.min(duration, cue.seconds - scene.startSeconds)) : duration * elapsedWeight / totalWeight
      elapsedWeight += cue.line.length + 20
      const matches = sceneCharacters.filter((character) => characterMatchesCue(character, cue))
      if (matches.length > 1) throw new Error(`More than one character matches "${cue.speaker}". Link the dialogue to a character before generating a preview.`)
      const characterId = matches[0]?.id ?? cast.find((character) => character.id === cue.characterId || character.name === cue.speaker)?.id
      return {
        id: cue.id, speaker: cue.speaker, characterId, line: cue.line, delivery: cue.delivery, extension: cue.extension,
        overlapGroupId: cue.overlapGroupId, overlapStart: cue.overlapStart, time,
      }
    }),
  })
}
