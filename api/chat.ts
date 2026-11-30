import { and, asc, desc, eq, isNull, or } from 'drizzle-orm'
import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getFullScript } from './_lib/access.js'
import { requireUserId } from './_lib/auth.js'
import { AiError, chatCompletion, getAiConfigs, notConfiguredMessage } from './_lib/ai-config.js'
import { buildPreferenceContext } from './_lib/ai-preferences.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { chatMessages, characters, scripts } from './_lib/schema.js'
import { assistantScreenDetails, assistantScreens } from '../shared/assistant-context.js'

const historyLimit = 10
const outlineLimit = 60

const postSchema = z.object({
  scriptId: z.string().uuid().optional(),
  episodeId: z.string().uuid().optional(),
  sceneId: z.string().uuid().optional(),
  screen: z.enum(assistantScreens).optional(),
  message: z.string().trim().min(1).max(4000),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(8000) })).max(historyLimit).default([]),
  draft: z.object({
    selectedLogline: z.string().max(10000),
    selectedTitle: z.string().max(200),
    projectType: z.enum(['movie', 'reel', 'drama']),
    protagonist: z.string().max(1000),
    goal: z.string().max(1000),
    opposition: z.string().max(1000),
    stakes: z.string().max(1000),
    themes: z.array(z.string().max(200)).max(20),
    acts: z.array(z.object({
      title: z.string().max(120),
      scenes: z.array(z.object({
        title: z.string().max(200),
        goal: z.string().max(1000),
        action: z.string().max(10000),
      })).max(50),
    })).max(12),
  }).optional(),
})

const systemPrompt = `You are a screenwriting partner inside a storyboard app. Help the writer with scene ideas, loglines, dialogue, and whole-script outlines.
Be concrete and concise. Use screenplay conventions (ALL-CAPS character names, present tense action).
When you propose text the writer may want to paste into the project, put each ready-to-use piece in its own fenced block tagged with one of: logline, action, dialogue, outline. Example:
\`\`\`logline
A retired safecracker must break into the prison that holds her daughter.
\`\`\`
Keep any other commentary outside the fences and short. Do not expose chain-of-thought, analysis, planning notes, or closing think tags.
When asked for several ideas, complete every requested idea and never stop partway through a fenced block.
Never invent facts that contradict the project context. Preserve established character names, relationships, motivations, locations, timeline, props, and unresolved scene outcomes.`

function clip(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

async function buildWorkspaceContext(userId: string) {
  const projects = await getDatabase().select({ title: scripts.title, type: scripts.projectType, logline: scripts.logline })
    .from(scripts).where(eq(scripts.ownerUserId, userId)).orderBy(desc(scripts.updatedAt)).limit(30)
  return [
    'The writer is on the all-projects page and has not opened a project. Help them find new project ideas, loglines and premises.',
    `Existing projects (${projects.length}):`,
    ...projects.map((project) => `- ${project.title} [${project.type}]${project.logline ? `: ${clip(project.logline, 160)}` : ''}`),
  ].join('\n')
}

async function buildContext(userId: string, scriptId: string, episodeId?: string, sceneId?: string) {
  const script = await getFullScript(userId, scriptId, episodeId)
  if (!script) return null
  const db = getDatabase()
  const cast = await db.select({ name: characters.name, category: characters.category, description: characters.description })
    .from(characters).where(episodeId
      ? and(eq(characters.scriptId, scriptId), or(isNull(characters.episodeId), eq(characters.episodeId, episodeId)))
      : eq(characters.scriptId, scriptId)).orderBy(asc(characters.position))
  const scenes = script.acts.flatMap((act) => act.scenes.map((scene) => ({ act: act.title, scene })))
  const current = scenes.find(({ scene }) => scene.id === sceneId)?.scene
  if (sceneId && !current) return null
  const episode = script.episodes.find((item) => item.id === episodeId)
  const lines = [
    'Story bible:',
    `Title: ${script.title}`,
    `Type: ${script.projectType}`,
    ...(episode ? [`Episode: ${episode.title}${episode.subtitle ? ` — ${episode.subtitle}` : ''}`] : []),
    ...(script.projectType === 'drama' && !episodeId
      ? [`Episodes: ${script.episodes.map((item) => `${item.title}${item.subtitle ? ` — ${item.subtitle}` : ''}`).join('; ') || '(none)'}`]
      : []),
    `Logline: ${script.logline || '(none yet)'}`,
    `Characters (${cast.length}): ${cast.map((c) => `${c.name} (${c.category}${c.description ? `: ${clip(c.description, 120)}` : ''})`).join('; ') || '(none)'}`,
    `Outline (${scenes.length} scenes):`,
    ...scenes.slice(0, outlineLimit).map(({ act, scene }, index) => `${index + 1}. [${act}] ${scene.title}${scene.location ? ` @ ${scene.location}` : ''}${scene.setting || scene.timeOfDay ? ` (${[scene.setting, scene.timeOfDay].filter(Boolean).join(' ')})` : ''}${scene.action ? ` — ${clip(scene.action, 140)}` : ''}`),
    ...(scenes.length > outlineLimit ? [`…and ${scenes.length - outlineLimit} more scenes`] : []),
  ]
  if (current) {
    lines.push(
      '',
      `Currently selected scene: ${current.title}`,
      `Action: ${clip(current.action, 1500) || '(empty)'}`,
      'Dialogue:',
      ...current.dialogueCues.slice(0, 40).map((cue) => `${cue.speaker}${cue.extension ? ` (${cue.extension})` : ''}: ${cue.delivery ? `${cue.delivery} ` : ''}${clip(cue.line, 200)}`),
    )
  }
  return lines.join('\n')
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const db = getDatabase()
    if (req.method === 'GET' || req.method === 'DELETE') {
      const scriptId = getStringParam(req, 'scriptId')
      if (!scriptId) return res.status(400).json({ error: 'A script ID is required.' })
      const script = await getFullScript(userId, scriptId)
      if (!script) return res.status(404).json({ error: 'Script not found.' })
      if (req.method === 'DELETE') {
        await db.delete(chatMessages).where(eq(chatMessages.scriptId, scriptId))
        return res.status(204).end()
      }
      const rows = await db.select().from(chatMessages).where(eq(chatMessages.scriptId, scriptId))
        .orderBy(desc(chatMessages.createdAt)).limit(100)
      return res.status(200).json(rows.reverse().map((row) => ({ id: row.id, role: row.role, content: row.content })))
    }
    if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST', 'DELETE'])
    const configs = await getAiConfigs(userId)
    if (configs.length === 0) return res.status(503).json({ error: notConfiguredMessage })

    const { scriptId, episodeId, sceneId, screen, message, history: clientHistory, draft } = postSchema.parse(req.body)
    if (!scriptId && (episodeId || sceneId)) return res.status(400).json({ error: 'A script ID is required for an episode or scene.' })
    const context = scriptId ? await buildContext(userId, scriptId, episodeId, sceneId) : `${await buildWorkspaceContext(userId)}${draft
      ? `\n\nActive idea draft:\nSelected title: ${draft.selectedTitle || '(open)'}\nSelected logline: ${draft.selectedLogline}\nFormat: ${draft.projectType}\nProtagonist: ${draft.protagonist || '(open)'}\nGoal: ${draft.goal || '(open)'}\nOpposition: ${draft.opposition || '(open)'}\nStakes: ${draft.stakes || '(open)'}\nThemes: ${draft.themes.join(', ') || '(open)'}\nOutline: ${JSON.stringify(draft.acts)}`
      : ''}`
    if (!context) return res.status(404).json({ error: 'Script, episode, or scene not found.' })

    const history = scriptId
      ? (await db.select().from(chatMessages).where(eq(chatMessages.scriptId, scriptId))
        .orderBy(desc(chatMessages.createdAt)).limit(historyLimit)).reverse()
      : clientHistory
    const learned = await buildPreferenceContext(userId)

    const reply = await chatCompletion(configs, {
      purpose: 'chat',
      temperature: 0.8,
      maxTokens: 1400,
      timeoutMs: 55000,
      messages: [
        { role: 'system', content: `${systemPrompt}${screen ? `\n\nCurrent screen: ${assistantScreenDetails[screen].instruction}` : ''}\n\nProject context:\n${context}${learned}` },
        ...history.map((row) => ({ role: row.role, content: row.content })),
        { role: 'user', content: message },
      ],
    })

    if (!scriptId) {
      return res.status(200).json([
        { id: crypto.randomUUID(), role: 'user', content: message },
        { id: crypto.randomUUID(), role: 'assistant', content: reply },
      ])
    }
    const [userRow, assistantRow] = await db.insert(chatMessages).values([
      { scriptId, role: 'user', content: message },
      { scriptId, role: 'assistant', content: reply, createdAt: new Date(Date.now() + 1) },
    ]).returning()
    return res.status(200).json([
      { id: userRow.id, role: userRow.role, content: userRow.content },
      { id: assistantRow.id, role: assistantRow.role, content: assistantRow.content },
    ])
  } catch (error) {
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  }
}
