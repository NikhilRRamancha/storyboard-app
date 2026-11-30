export const headingLine = /^\s*(?:\d+[A-Z]*\s+)?(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?)\s+\S/i

export function splitScreenplayScenes(source: string): string[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const chunks: string[][] = []
  const preface: string[] = []
  for (const line of lines) {
    if (headingLine.test(line)) chunks.push([line])
    else if (chunks.length === 0) preface.push(line)
    else chunks[chunks.length - 1].push(line)
  }
  if (chunks.length > 0 && preface.some((line) => line.trim())) {
    chunks[0] = [...preface.filter((line) => line.trim()).slice(-3), '', ...chunks[0]]
  }
  return chunks.map((chunk) => chunk.join('\n').trim()).filter(Boolean)
}
