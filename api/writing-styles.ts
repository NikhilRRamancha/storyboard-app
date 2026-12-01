import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import {
  createStylePreset,
  listUserStylePresets,
  getStylePreset,
  updateStylePreset,
  deleteStylePreset,
  getBuiltInStyle,
  listBuiltInStyles,
} from './_lib/style-preferences.js'

const tonePreferencesSchema = z.object({
  formal: z.number().min(0).max(1),
  emotional: z.number().min(0).max(1),
  comedic: z.number().min(0).max(1),
  philosophical: z.number().min(0).max(1),
  violent: z.number().min(0).max(1),
  romantic: z.number().min(0).max(1),
  descriptive: z.number().min(0).max(1),
  humor_type: z.string().max(50).optional(),
})

const pacingPreferencesSchema = z.object({
  scene_length: z.enum(['short', 'medium', 'long']),
  dialogue_ratio: z.number().min(0).max(1),
  action_density: z.number().min(0).max(1),
  description_detail: z.number().min(0).max(1),
  beat_frequency: z.enum(['fast', 'medium', 'slow', 'varied']),
})

const createPresetSchema = z.object({
  name: z.string().max(120),
  description: z.string().max(500).optional(),
  scriptId: z.string().uuid().optional(),
  tonePreferences: tonePreferencesSchema,
  pacingPreferences: pacingPreferencesSchema,
  narrativeVoice: z.object({
    perspective: z.string(),
    focusCharacter: z.string().optional(),
    thirdPerson: z.boolean().optional(),
  }).optional(),
  characterVoiceDefaults: z.record(z.unknown()).optional(),
  isPublic: z.boolean().optional(),
}).strict()

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const action = getStringParam(req, 'action')
    const presetId = getStringParam(req, 'id')

    if (req.method === 'GET') {
      if (action === 'templates') {
        return res.status(200).json(listBuiltInStyles())
      }

      if (action === 'templates-get' && presetId) {
        const template = getBuiltInStyle(presetId)
        return template
          ? res.status(200).json(template)
          : res.status(404).json({ error: 'Template not found' })
      }

      if (action === 'list') {
        const scriptId = getStringParam(req, 'scriptId')
        const presets = await listUserStylePresets(userId, scriptId)
        return res.status(200).json(presets)
      }

      if (action === 'get' && presetId) {
        const preset = await getStylePreset(presetId, userId)
        return preset
          ? res.status(200).json(preset)
          : res.status(404).json({ error: 'Preset not found' })
      }

      return res.status(400).json({ error: 'Invalid action parameter.' })
    }

    if (req.method === 'POST') {
      const body = createPresetSchema.parse(req.body)

      const preset = await createStylePreset(userId, {
        name: body.name,
        description: body.description ?? '',
        scriptId: body.scriptId,
        tonePreferences: body.tonePreferences,
        pacingPreferences: body.pacingPreferences,
        narrativeVoice: body.narrativeVoice ?? {
          perspective: 'third-person',
          thirdPerson: true,
        },
        characterVoiceDefaults: body.characterVoiceDefaults ?? {},
        isPublic: body.isPublic ?? false,
      })

      return res.status(201).json(preset)
    }

    if (req.method === 'PUT') {
      if (!presetId) {
        return res.status(400).json({ error: 'Preset ID is required' })
      }

      const body = createPresetSchema.partial().parse(req.body)
      const updated = await updateStylePreset(presetId, userId, body)

      return updated
        ? res.status(200).json(updated)
        : res.status(404).json({ error: 'Preset not found or not authorized' })
    }

    if (req.method === 'DELETE') {
      if (!presetId) {
        return res.status(400).json({ error: 'Preset ID is required' })
      }

      const success = await deleteStylePreset(presetId, userId)
      return success
        ? res.status(204).end()
        : res.status(404).json({ error: 'Preset not found or not authorized' })
    }

    methodNotAllowed(req, res)
  } catch (error) {
    handleApiError(error, res)
  }
}
