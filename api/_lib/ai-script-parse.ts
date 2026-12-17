import { z } from 'zod'
import { AiError, chatCompletion, type AiConfig } from './ai-config.js'

const text = (max: number) => z.string().trim().max(max).catch('')
const aiSceneSchema = z.object({
  sceneNumber: text(20),
  setting: text(20),
  location: text(300),
  timeOfDay: text(60),
  title: text(200),
  transitionIn: text(60),
  transitionOut: text(60),
  action: text(20000),
  emotion: text(200),
  shot: text(200),
  props: z.array(z.string().trim().min(1).max(200)).max(50).catch([]),
  characters: z.array(z.string().trim().min(1).max(120)).max(100),
  elements: z.array(z.object({
    type: z.enum(['subheader', 'shot', 'intercut']),
    text: z.string().trim().min(1).max(300),
  })).max(200).catch([]),
  cues: z.array(z.object({
    speaker: z.string().trim().min(1).max(120),
    extension: text(40),
    delivery: text(10000),
    line: z.string().trim().min(1).max(10000),
  })).max(500).catch([]),
  notes: z.array(z.object({
    afterCue: z.number().int().min(0).max(499),
    text: z.string().trim().min(1).max(5000),
  })).max(200).catch([]),
})

const systemPrompt = `You convert ONE scene of a screenplay into JSON for a storyboard app. Reply with a single JSON object only, no prose, with exactly these keys:
{
 "sceneNumber": string (printed scene number or ""),
 "setting": "INT." | "EXT." | "INT./EXT." | "",
 "location": string (place only, e.g. "KITCHEN"),
 "timeOfDay": string (e.g. "NIGHT", "DAY", "" if absent),
 "title": string (the full heading, e.g. "INT. KITCHEN - NIGHT"),
 "transitionIn": string (e.g. "FADE IN", "" if none),
 "transitionOut": string (e.g. "CUT TO", "FADE OUT", "" if none),
 "action": string (scene description that comes BEFORE the first dialogue line),
 "emotion": string (2-4 word mood of the scene),
 "shot": string (suggested camera framing, e.g. "Wide establishing"),
 "props": string[] (physical objects mentioned in the action),
 "characters": string[] (individual characters who appear or are physically present in the scene, including non-speaking characters; use [] if none),
 "elements": [{"type": "subheader"|"shot"|"intercut", "text": string}],
 "cues": [{"speaker": string, "extension": "V.O."|"O.S."|"O.C."|"CONT'D"|"", "delivery": string (the parenthetical, without brackets), "line": string}],
 "notes": [{"afterCue": number (0-based index of the dialogue cue the action follows), "text": string}]
}
Rules: keep the author's wording; do not invent dialogue or action. Use consistent character names in Title Case for characters and speakers. Read all action, including action between and after dialogue, to identify characters who actually appear, even if they do not speak. Include clearly identified individuals visible in footage, but do not add people merely mentioned, unnamed crowds, or objects. Do not invent identities or resolve uncertain aliases. Action that happens between or after dialogue goes in "notes", not "action". Sub-locations like "HALLWAY" are "subheader" elements, camera directions like "FILBERT'S POV" are "shot" elements, "INTERCUT WITH ..." are "intercut" elements.`

export function extractJson(content: string) {
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('The model did not return JSON.')
  return JSON.parse(content.slice(start, end + 1)) as unknown
}

export async function parseChunk(chunk: string, configs: AiConfig[]) {
  const content = await chatCompletion(configs, {
    purpose: 'parse',
    temperature: 0,
    maxTokens: 4000,
    json: true,
    timeoutMs: 120000,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: chunk },
    ],
  })
  let parsed: z.infer<typeof aiSceneSchema>
  try {
    parsed = aiSceneSchema.parse(extractJson(content))
  } catch {
    throw new AiError('The AI returned an answer that could not be read. Try a stronger model in Settings.')
  }
  const cueCount = parsed.cues.length
  return {
    ...parsed,
    title: parsed.title || [parsed.setting, parsed.location, parsed.timeOfDay].filter(Boolean).join(' '),
    notes: parsed.notes.filter((note) => note.afterCue < cueCount),
  }
}

