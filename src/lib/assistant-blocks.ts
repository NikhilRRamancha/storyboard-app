export type DialogueDraft = { speaker: string; line: string; delivery: string }
export type SceneDraft = {
  title: string
  act?: string
  location?: string
  setting?: string
  timeOfDay?: string
  action?: string
  emotion?: string
  shot?: string
  props?: string[]
  voices?: string[]
  dialogue?: DialogueDraft[]
}

const text = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const list = (value: unknown, max: number) => Array.isArray(value)
  ? [...new Set(value.flatMap((item) => typeof item === 'string' && item.trim() ? [item.trim().slice(0, max)] : []))].slice(0, 30)
  : []

export function parseDialogueBlock(block: string): DialogueDraft[] {
  const cues: DialogueDraft[] = []
  for (const raw of block.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const match = /^([^:()\n]{1,60}?)\s*(?:\(([^)]*)\))?\s*:\s*(.+)$/.exec(line)
    if (match && match[1].trim()) {
      cues.push({ speaker: match[1].trim().replace(/^\*+|\*+$/g, '').slice(0, 120), delivery: (match[2] ?? '').trim().slice(0, 200), line: match[3].trim() })
    } else if (cues.length > 0) {
      cues[cues.length - 1].line += ` ${line}`
    }
  }
  return cues.filter((cue) => cue.speaker && cue.line).map((cue) => ({ ...cue, line: cue.line.slice(0, 10000) }))
}

export function parseListBlock(block: string) {
  return list(block.split(/[\n,]/).map((item) => item.replace(/^[-*•\s]+/, '')), 300)
}

export function parseSceneBlock(block: string): SceneDraft | null {
  let data: unknown
  try { data = JSON.parse(block) } catch { return null }
  if (!data || typeof data !== 'object') return null
  const record = data as Record<string, unknown>
  const title = text(record.title, 200)
  if (!title) return null
  const dialogue = Array.isArray(record.dialogue)
    ? record.dialogue.flatMap((cue) => {
      if (!cue || typeof cue !== 'object') return []
      const { speaker, line, delivery } = cue as Record<string, unknown>
      const parsed = { speaker: text(speaker, 120), line: text(line, 10000), delivery: text(delivery, 200) }
      return parsed.speaker && parsed.line ? [parsed] : []
    })
    : []
  return {
    title,
    act: text(record.act, 120) || undefined,
    location: text(record.location, 300),
    setting: text(record.setting, 20),
    timeOfDay: text(record.timeOfDay, 60),
    action: text(record.action, 10000),
    emotion: text(record.emotion, 200),
    shot: text(record.shot, 200),
    props: list(record.props, 300),
    voices: list(record.voices, 120),
    dialogue,
  }
}
