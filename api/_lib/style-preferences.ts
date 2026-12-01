import { v4 as uuidv4 } from 'crypto'
import { and, eq } from 'drizzle-orm'
import { getDatabase } from './db.js'
import { writingStylePresets } from './schema.js'

export interface TonePreferences {
  formal: number // 0-1: 0=casual, 1=formal
  emotional: number // 0-1
  comedic: number // 0-1
  philosophical: number // 0-1
  violent: number // 0-1
  romantic: number // 0-1
  descriptive: number // 0-1: 0=sparse, 1=detailed
  humor_type?: string // dark, witty, slapstick, absurd, etc.
}

export interface PacingPreferences {
  scene_length: 'short' | 'medium' | 'long'
  dialogue_ratio: number // 0-1: dialogue vs action
  action_density: number // 0-1: how much action per scene
  description_detail: number // 0-1: how detailed descriptions are
  beat_frequency: 'fast' | 'medium' | 'slow' | 'varied'
}

export interface NarrativeVoice {
  perspective: string // first-person, third-person, omniscient, etc.
  focusCharacter?: string
  thirdPerson?: boolean
}

export interface WritingStylePreset {
  id: string
  userId: string
  scriptId?: string
  name: string
  description: string
  tonePreferences: TonePreferences
  pacingPreferences: PacingPreferences
  narrativeVoice: NarrativeVoice
  characterVoiceDefaults: Record<string, unknown>
  isPublic: boolean
  createdAt: Date
  updatedAt: Date
}

// Built-in style templates for common screenwriting styles
export const BUILT_IN_STYLES: Record<string, Omit<WritingStylePreset, 'id' | 'userId' | 'createdAt' | 'updatedAt'>> = {
  nolan: {
    name: 'Nolan Style',
    description: 'Complex, intellectually challenging narratives with minimal dialogue and emphasis on visual storytelling',
    scriptId: undefined,
    tonePreferences: {
      formal: 0.8,
      emotional: 0.5,
      comedic: 0.1,
      philosophical: 0.9,
      violent: 0.4,
      romantic: 0.3,
      descriptive: 0.7,
      humor_type: 'dark',
    },
    pacingPreferences: {
      scene_length: 'long',
      dialogue_ratio: 0.2,
      action_density: 0.6,
      description_detail: 0.8,
      beat_frequency: 'slow',
    },
    narrativeVoice: {
      perspective: 'third-person',
      thirdPerson: true,
    },
    characterVoiceDefaults: {
      vocabulary_complexity: 'high',
      formality: 'formal',
    },
    isPublic: true,
  },

  marvel: {
    name: 'Marvel/MCU Style',
    description: 'Fast-paced action with witty dialogue, humor, and clear character moments',
    scriptId: undefined,
    tonePreferences: {
      formal: 0.4,
      emotional: 0.6,
      comedic: 0.8,
      philosophical: 0.2,
      violent: 0.7,
      romantic: 0.4,
      descriptive: 0.5,
      humor_type: 'witty',
    },
    pacingPreferences: {
      scene_length: 'short',
      dialogue_ratio: 0.5,
      action_density: 0.8,
      description_detail: 0.4,
      beat_frequency: 'fast',
    },
    narrativeVoice: {
      perspective: 'third-person',
      thirdPerson: true,
    },
    characterVoiceDefaults: {
      vocabulary_complexity: 'medium',
      formality: 'casual',
      humor_level: 'high',
    },
    isPublic: true,
  },

  indie: {
    name: 'Indie Drama',
    description: 'Character-driven with naturalistic dialogue, minimal action, emotional depth',
    scriptId: undefined,
    tonePreferences: {
      formal: 0.3,
      emotional: 0.9,
      comedic: 0.2,
      philosophical: 0.6,
      violent: 0.1,
      romantic: 0.5,
      descriptive: 0.4,
      humor_type: 'dark',
    },
    pacingPreferences: {
      scene_length: 'medium',
      dialogue_ratio: 0.7,
      action_density: 0.2,
      description_detail: 0.3,
      beat_frequency: 'varied',
    },
    narrativeVoice: {
      perspective: 'third-person',
      thirdPerson: true,
    },
    characterVoiceDefaults: {
      vocabulary_complexity: 'medium',
      formality: 'casual',
      authenticity: 'high',
    },
    isPublic: true,
  },

  horror: {
    name: 'Horror/Thriller',
    description: 'Tension-driven with atmospheric descriptions and visceral reactions',
    scriptId: undefined,
    tonePreferences: {
      formal: 0.2,
      emotional: 0.8,
      comedic: 0.0,
      philosophical: 0.3,
      violent: 0.9,
      romantic: 0.1,
      descriptive: 0.9,
      humor_type: 'none',
    },
    pacingPreferences: {
      scene_length: 'medium',
      dialogue_ratio: 0.3,
      action_density: 0.7,
      description_detail: 0.9,
      beat_frequency: 'varied',
    },
    narrativeVoice: {
      perspective: 'third-person',
      thirdPerson: true,
    },
    characterVoiceDefaults: {
      vocabulary_complexity: 'medium',
      formality: 'casual',
      fear_level: 'high',
    },
    isPublic: true,
  },

  romantic_comedy: {
    name: 'Romantic Comedy',
    description: 'Light-hearted with snappy banter, witty dialogue, and emotional beats',
    scriptId: undefined,
    tonePreferences: {
      formal: 0.3,
      emotional: 0.7,
      comedic: 0.9,
      philosophical: 0.1,
      violent: 0.0,
      romantic: 0.9,
      descriptive: 0.4,
      humor_type: 'witty',
    },
    pacingPreferences: {
      scene_length: 'short',
      dialogue_ratio: 0.8,
      action_density: 0.2,
      description_detail: 0.2,
      beat_frequency: 'fast',
    },
    narrativeVoice: {
      perspective: 'third-person',
      thirdPerson: true,
    },
    characterVoiceDefaults: {
      vocabulary_complexity: 'medium',
      formality: 'casual',
      humor_level: 'high',
      charm: 'high',
    },
    isPublic: true,
  },
}

/**
 * Creates a writing style preset
 */
export async function createStylePreset(
  userId: string,
  preset: Omit<WritingStylePreset, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
): Promise<WritingStylePreset> {
  try {
    const db = getDatabase()
    const id = uuidv4()
    const now = new Date()

    const newPreset: WritingStylePreset = {
      ...preset,
      id,
      userId,
      createdAt: now,
      updatedAt: now,
    }

    await db.insert(writingStylePresets).values({
      id,
      userId,
      scriptId: preset.scriptId,
      name: preset.name,
      description: preset.description,
      tonePreferences: preset.tonePreferences,
      pacingPreferences: preset.pacingPreferences,
      narrativeVoice: preset.narrativeVoice,
      characterVoiceDefaults: preset.characterVoiceDefaults,
      isPublic: preset.isPublic,
    })

    return newPreset
  } catch (error) {
    console.error('Failed to create style preset:', error)
    throw error
  }
}

/**
 * Gets a style preset by ID
 */
export async function getStylePreset(presetId: string, userId?: string): Promise<WritingStylePreset | null> {
  try {
    const db = getDatabase()

    const conditions = [eq(writingStylePresets.id, presetId)]
    if (userId) {
      conditions.push(eq(writingStylePresets.userId, userId))
    }

    const preset = await db.query.writingStylePresets.findFirst({
      where: and(...(conditions as [any])),
    })

    return preset as WritingStylePreset | null
  } catch (error) {
    console.error('Failed to get style preset:', error)
    return null
  }
}

/**
 * Lists all style presets for a user
 */
export async function listUserStylePresets(userId: string, scriptId?: string): Promise<WritingStylePreset[]> {
  try {
    const db = getDatabase()

    const conditions = [eq(writingStylePresets.userId, userId)]
    if (scriptId) {
      conditions.push(eq(writingStylePresets.scriptId, scriptId))
    }

    const presets = await db.query.writingStylePresets.findMany({
      where: and(...(conditions as [any])),
    })

    return presets as WritingStylePreset[]
  } catch (error) {
    console.error('Failed to list style presets:', error)
    return []
  }
}

/**
 * Updates a style preset
 */
export async function updateStylePreset(
  presetId: string,
  userId: string,
  updates: Partial<WritingStylePreset>,
): Promise<WritingStylePreset | null> {
  try {
    const db = getDatabase()

    await db.update(writingStylePresets).set({
      name: updates.name,
      description: updates.description,
      tonePreferences: updates.tonePreferences,
      pacingPreferences: updates.pacingPreferences,
      narrativeVoice: updates.narrativeVoice,
      characterVoiceDefaults: updates.characterVoiceDefaults,
      isPublic: updates.isPublic,
      updatedAt: new Date(),
    }).where(and(
      eq(writingStylePresets.id, presetId),
      eq(writingStylePresets.userId, userId),
    ))

    return getStylePreset(presetId, userId)
  } catch (error) {
    console.error('Failed to update style preset:', error)
    return null
  }
}

/**
 * Deletes a style preset
 */
export async function deleteStylePreset(presetId: string, userId: string): Promise<boolean> {
  try {
    const db = getDatabase()
    const result = await db.delete(writingStylePresets).where(
      and(
        eq(writingStylePresets.id, presetId),
        eq(writingStylePresets.userId, userId),
      ),
    )

    return true
  } catch (error) {
    console.error('Failed to delete style preset:', error)
    return false
  }
}

/**
 * Builds a system prompt segment from style preferences
 */
export function buildStylePrompt(preset: WritingStylePreset): string {
  const tone = preset.tonePreferences
  const pacing = preset.pacingPreferences

  const toneDescriptions: string[] = []

  if (tone.formal > 0.6) toneDescriptions.push('formal language')
  else if (tone.formal < 0.3) toneDescriptions.push('casual, conversational language')

  if (tone.emotional > 0.6) toneDescriptions.push('emotionally resonant')
  if (tone.comedic > 0.6) toneDescriptions.push('humorous (keep it witty)')
  if (tone.philosophical > 0.6) toneDescriptions.push('philosophically engaging')
  if (tone.violent > 0.6) toneDescriptions.push('visceral action sequences')
  if (tone.romantic > 0.6) toneDescriptions.push('romantic tension and chemistry')
  if (tone.descriptive > 0.6) toneDescriptions.push('detailed, vivid descriptions')

  const pacingDesc = pacing.beat_frequency === 'fast' ? 'quick, snappy pacing'
    : pacing.beat_frequency === 'slow' ? 'deliberate, measured pacing'
      : 'varied pacing with contrasting beats'

  const dialogueDesc = pacing.dialogue_ratio > 0.6 ? 'dialogue-heavy' : 'action-focused'

  const sceneLength = pacing.scene_length === 'short' ? 'keep scenes brief and punchy'
    : pacing.scene_length === 'long' ? 'allow scenes to breathe and develop'
      : 'moderate scene length'

  return `# Writing Style: ${preset.name}
${toneDescriptions.join(', ')}
${pacingDesc}
${dialogueDesc} storytelling
${sceneLength}
`
}

/**
 * Gets a built-in style template
 */
export function getBuiltInStyle(styleName: string): Omit<WritingStylePreset, 'id' | 'userId' | 'createdAt' | 'updatedAt'> | null {
  return BUILT_IN_STYLES[styleName.toLowerCase()] ?? null
}

/**
 * Lists all available built-in styles
 */
export function listBuiltInStyles(): Array<{ name: string; description: string }> {
  return Object.entries(BUILT_IN_STYLES).map(([_, style]) => ({
    name: style.name,
    description: style.description,
  }))
}
