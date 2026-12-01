import type { SceneRecord, ScriptRecord } from '../types/script'

export function updateScriptScene(
  script: ScriptRecord | null,
  sceneId: string,
  update: (scene: SceneRecord) => SceneRecord,
): ScriptRecord | null {
  if (!script) return null
  return {
    ...script,
    acts: script.acts.map((act) => ({
      ...act,
      scenes: act.scenes.map((scene) => scene.id === sceneId ? update(scene) : scene),
    })),
  }
}
