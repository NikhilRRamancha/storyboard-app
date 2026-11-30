import { splitScreenplayScenes } from '../../shared/screenplay-split'
import { maxAiScriptScenes } from '../../shared/import-jobs'
import type { ParsedScene } from './screenplay'

export { maxAiScriptScenes }
const maxSceneCharacters = 400000

export async function parseAiScript(
  source: string,
  parseScene: (text: string, signal: AbortSignal) => Promise<ParsedScene[]>,
  signal: AbortSignal,
  onProgress: (completed: number, total: number) => void,
): Promise<ParsedScene[]> {
  const chunks = splitScreenplayScenes(source)
  if (chunks.length === 0) throw new Error('No scene headings (INT./EXT.) were found.')
  if (chunks.length > maxAiScriptScenes) throw new Error(`AI parsing supports up to ${maxAiScriptScenes} scenes per script.`)
  const oversized = chunks.findIndex((chunk) => chunk.length > maxSceneCharacters)
  if (oversized !== -1) throw new Error(`Scene ${oversized + 1} exceeds the 400,000-character limit.`)

  const scenes: ParsedScene[] = []
  onProgress(0, chunks.length)
  for (const [index, chunk] of chunks.entries()) {
    signal.throwIfAborted()
    let result: ParsedScene[]
    try {
      result = await parseScene(chunk, signal)
    } catch (error) {
      signal.throwIfAborted()
      throw new Error(`Could not parse scene ${index + 1} of ${chunks.length}: ${error instanceof Error ? error.message : 'AI parsing failed.'}`)
    }
    signal.throwIfAborted()
    if (!Array.isArray(result) || result.length !== 1 || !result[0]?.title) {
      throw new Error(`AI parsing did not return scene ${index + 1} of ${chunks.length}.`)
    }
    if (!Array.isArray(result[0].characters)) {
      throw new Error(`AI parsing did not return character appearances for scene ${index + 1} of ${chunks.length}.`)
    }
    scenes.push(result[0])
    onProgress(scenes.length, chunks.length)
  }
  return scenes
}
