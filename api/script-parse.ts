import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { AiError, chatCompletion, getAiConfigs, notConfiguredMessage, type AiConfig } from './_lib/ai-config.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'

const maxScenes = 60
const headingLine = /^\s*(?:\d+[A-Z]?\s+)?(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?)\s+\S/i

const requestSchema = z.object({ text: z.string().min(1).max(400000) })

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
 "elements": [{"type": "subheader"|"shot"|"intercut", "text": string}],
 "cues": [{"speaker": string, "extension": "V.O."|"O.S."|"O.C."|"CONT'D"|"", "delivery": string (the parenthetical, without brackets), "line": string}],
 "notes": [{"afterCue": number (0-based index of the dialogue cue the action follows), "text": string}]
}
Rules: keep the author's wording; do not invent dialogue or action. Speaker names in Title Case. Action that happens between or after dialogue goes in "notes", not "action". Sub-locations like "HALLWAY" are "subheader" elements, camera directions like "FILBERT'S POV" are "shot" elements, "INTERCUT WITH ..." are "intercut" elements.`

function splitScenes(source: string) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const chunks: string[][] = []
  const preface: string[] = []
  for (const line of lines) {
    if (headingLine.test(line)) chunks.push([line])
    else if (chunks.length === 0) preface.push(line)
    else chunks[chunks.length - 1].push(line)
  }
  if (chunks.length > 0 && preface.some((line) => line.trim())) {
    // Text before the first heading is usually "FADE IN:" – hand it to the first scene.
    chunks[0] = [...preface.filter((line) => line.trim()).slice(-3), '', ...chunks[0]]
  }
  return chunks.map((chunk) => chunk.join('\n').trim()).filter(Boolean)
}

const castCandidate = /^(?=.*[A-Z])[A-Z0-9][A-Z0-9 .'#()\-]{0,38}$/
const transitionLine = /^(?:FADE (?:IN|OUT)\b.*|.*\bTO:)$/
const headingParts = /^\s*(?:(\d+[A-Z]?)\s+)?(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?)\s+(.+?)\s*(?:\d+[A-Z]?)?\s*$/i

// Scenes with no character cue need no model: the built-in rules give the same result for free.
function parseWithoutDialogue(chunk: string) {
  const lines = chunk.split('\n')
  const headingIndex = lines.findIndex((line) => headingLine.test(line))
  const heading = headingParts.exec(lines[headingIndex] ?? '')
  if (!heading) return null
  const body = lines.slice(headingIndex + 1)
  const hasCue = body.some((line, index) => {
    const trimmed = line.trim()
    return castCandidate.test(trimmed) && !transitionLine.test(trimmed) && Boolean(body[index + 1]?.trim())
  })
  if (hasCue) return null

  const before = lines.slice(0, headingIndex).map((line) => line.trim()).filter(Boolean)
  const transitionIn = before.find((line) => transitionLine.test(line))?.replace(/[:.]$/, '') ?? ''
  const paragraphs = body.map((line) => line.trim())
  const outIndex = paragraphs.findLastIndex((line) => transitionLine.test(line))
  const transitionOut = outIndex >= 0 ? paragraphs[outIndex].replace(/[:.]$/, '') : ''
  if (outIndex >= 0) paragraphs.splice(outIndex, 1)

  const place = heading[3].split(/\s+-\s+/)
  const timeOfDay = place.length > 1 ? place[place.length - 1].trim().toUpperCase() : ''
  const location = (place.length > 1 ? place.slice(0, -1).join(' - ') : place[0]).trim().toUpperCase()
  const setting = heading[2].toUpperCase().replace(/^I\/E\.?$/, 'INT./EXT.').replace(/([^.])$/, '$1.')
  return {
    sceneNumber: heading[1] ?? '',
    setting,
    location,
    timeOfDay,
    title: `${setting} ${heading[3].trim().toUpperCase()}`,
    transitionIn,
    transitionOut,
    action: paragraphs.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000),
    emotion: '',
    shot: '',
    props: [] as string[],
    elements: [] as { type: 'subheader' | 'shot' | 'intercut'; text: string }[],
    cues: [] as { speaker: string; extension: string; delivery: string; line: string }[],
    notes: [] as { afterCue: number; text: string }[],
  }
}

function extractJson(content: string) {
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('The model did not return JSON.')
  return JSON.parse(content.slice(start, end + 1)) as unknown
}

async function parseChunk(chunk: string, configs: AiConfig[]) {
  const local = parseWithoutDialogue(chunk)
  if (local) return local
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
    const configs = await getAiConfigs(userId)
    if (configs.length === 0) return res.status(503).json({ error: notConfiguredMessage })
    const { text: source } = requestSchema.parse(req.body)
    const chunks = splitScenes(source)
    if (chunks.length === 0) return res.status(422).json({ error: 'No scene headings (INT./EXT.) were found.' })
    if (chunks.length > maxScenes) return res.status(422).json({ error: `AI parsing supports up to ${maxScenes} scenes at a time.` })

    const scenes = []
    for (const chunk of chunks) {
      const scene = await parseChunk(chunk, configs)
      if (scene.title) scenes.push(scene)
    }
    return res.status(200).json({ scenes })
  } catch (error) {
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  }
}
