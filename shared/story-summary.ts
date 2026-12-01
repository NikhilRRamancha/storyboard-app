export type StorySummaryScene = {
  id: string
  act: string
  title: string
  location: string
  setting: string
  timeOfDay: string
  action: string
  emotion: string
  shot: string
  voices: string[]
  dialogue: { speaker: string; line: string }[]
}

function clip(value: string, max: number) {
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

type Detail = 'full' | 'brief' | 'title'

function describe(scene: StorySummaryScene, index: number, detail: Detail, marker: string) {
  const heading = `${index + 1}. [${scene.act}] ${scene.title}${scene.location ? ` @ ${scene.location}` : ''}${[scene.setting, scene.timeOfDay].some(Boolean) ? ` (${[scene.setting, scene.timeOfDay].filter(Boolean).join(' ')})` : ''}${marker}`
  if (detail === 'title') return heading
  const full = detail === 'full'
  const lines = [heading]
  if (scene.action) lines.push(`   Action: ${clip(scene.action, full ? 700 : 200)}`)
  if (full && scene.emotion) lines.push(`   Emotion: ${clip(scene.emotion, 120)}`)
  if (full && scene.shot) lines.push(`   Shot: ${clip(scene.shot, 120)}`)
  if (scene.voices.length > 0) lines.push(`   Voices: ${scene.voices.join(', ')}`)
  if (scene.dialogue.length > 0) {
    const shown = scene.dialogue.slice(full ? -14 : -4)
    if (shown.length < scene.dialogue.length) lines.push(`   (${scene.dialogue.length - shown.length} earlier lines omitted)`)
    lines.push(...shown.map((cue) => `   ${cue.speaker}: ${clip(cue.line, full ? 200 : 100)}`))
  }
  return lines.join('\n')
}

/**
 * Builds a scene-by-scene story-so-far. Scenes near the focus scene get full detail,
 * the rest are brief, and the oldest degrade to title-only when over budget.
 */
export function buildStorySummary(
  scenes: StorySummaryScene[],
  options: { focusSceneId?: string; lastCreatedSceneId?: string; budget?: number } = {},
) {
  const budget = options.budget ?? 14000
  const focusIndex = scenes.findIndex((scene) => scene.id === (options.focusSceneId ?? options.lastCreatedSceneId))
  const detail: Detail[] = scenes.map((_, index) =>
    focusIndex >= 0 && index >= focusIndex - 2 && index <= focusIndex + 1 ? 'full' : 'brief')
  const markers = scenes.map((scene) => scene.id === options.focusSceneId ? '  <- selected scene'
    : scene.id === options.lastCreatedSceneId ? '  <- scene you most recently created' : '')
  const render = () => scenes.map((scene, index) => describe(scene, index, detail[index], markers[index]))
  let blocks = render()
  const total = () => blocks.reduce((sum, block) => sum + block.length + 1, 0)

  for (const target of ['brief', 'full'] as const) {
    for (let index = 0; index < scenes.length && total() > budget; index += 1) {
      if (detail[index] === target && index !== focusIndex) {
        detail[index] = 'title'
        blocks[index] = describe(scenes[index], index, 'title', markers[index])
      }
    }
  }
  if (total() > budget) {
    blocks = blocks.map((block, index) => index === focusIndex ? block : describe(scenes[index], index, 'title', markers[index]))
  }
  return blocks.join('\n')
}
