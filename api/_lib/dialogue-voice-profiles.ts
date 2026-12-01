import { v4 as uuidv4 } from 'crypto'
import { eq } from 'drizzle-orm'
import { getDatabase } from './db.js'
import { dialogueVoiceProfiles, dialogueCues } from './schema.js'

export interface DialogueVoiceProfile {
  id: string
  characterId: string
  vocabulary: string[]
  speechPatterns: string[]
  emotionalMarkers: string[]
  archetypeRoles: string[]
  dialect?: string
  age?: number
  education?: 'elementary' | 'high_school' | 'college' | 'graduate'
  socioeconomicClass?: string
  trainingNotes?: string
}

/**
 * Analyzes existing dialogue for a character to build voice profile
 */
export async function analyzeCharacterDialogue(
  characterId: string,
  existingDialogue: string[],
): Promise<Partial<DialogueVoiceProfile>> {
  const profile: Partial<DialogueVoiceProfile> = {
    vocabulary: [],
    speechPatterns: [],
    emotionalMarkers: [],
    archetypeRoles: [],
  }

  if (existingDialogue.length === 0) return profile

  // Extract vocabulary (simple approach - would be enhanced with NLP)
  const words = existingDialogue
    .flatMap((line) => line.toLowerCase().split(/\W+/).filter((w) => w.length > 3))
    .filter((w, i, arr) => arr.indexOf(w) === i)
    .slice(0, 50)

  profile.vocabulary = words

  // Detect speech patterns
  const patterns: string[] = []
  existingDialogue.forEach((line) => {
    if (line.includes("don't")) patterns.push('contraction_dont')
    if (line.includes("won't")) patterns.push('contraction_wont')
    if (line.includes("gonna")) patterns.push('colloquial_gonna')
    if (line.includes("wanna")) patterns.push('colloquial_wanna')
    if (line.includes('...')) patterns.push('ellipsis_pause')
    if (line.includes('--')) patterns.push('dash_interruption')
  })

  profile.speechPatterns = [...new Set(patterns)]

  // Detect emotional markers
  const emotionalWords = [
    'angry', 'sad', 'happy', 'confused', 'afraid',
    'excited', 'nervous', 'calm', 'frustrated', 'determined',
  ]
  const markers: string[] = []

  existingDialogue.forEach((line) => {
    emotionalWords.forEach((word) => {
      if (line.toLowerCase().includes(word)) {
        markers.push(word)
      }
    })
  })

  profile.emotionalMarkers = [...new Set(markers)]

  return profile
}

/**
 * Creates or updates a voice profile for a character
 */
export async function createOrUpdateVoiceProfile(
  characterId: string,
  profile: Partial<DialogueVoiceProfile>,
): Promise<DialogueVoiceProfile> {
  try {
    const db = getDatabase()

    // Check if profile exists
    const existing = await db.query.dialogueVoiceProfiles.findFirst({
      where: eq(dialogueVoiceProfiles.characterId, characterId),
    })

    if (existing) {
      // Update existing profile
      await db.update(dialogueVoiceProfiles).set({
        vocabulary: profile.vocabulary ?? existing.vocabulary,
        speechPatterns: profile.speechPatterns ?? existing.speechPatterns,
        emotionalMarkers: profile.emotionalMarkers ?? existing.emotionalMarkers,
        archetypeRoles: profile.archetypeRoles ?? existing.archetypeRoles,
        dialect: profile.dialect ?? existing.dialect,
        age: profile.age ?? existing.age,
        education: profile.education ?? existing.education,
        socioeconomicClass: profile.socioeconomicClass ?? existing.socioeconomicClass,
        trainingNotes: profile.trainingNotes ?? existing.trainingNotes,
        updatedAt: new Date(),
      }).where(eq(dialogueVoiceProfiles.characterId, characterId))

      return {
        ...existing,
        ...profile,
        characterId,
      } as DialogueVoiceProfile
    } else {
      // Create new profile
      const id = uuidv4()
      const newProfile: DialogueVoiceProfile = {
        id,
        characterId,
        vocabulary: profile.vocabulary ?? [],
        speechPatterns: profile.speechPatterns ?? [],
        emotionalMarkers: profile.emotionalMarkers ?? [],
        archetypeRoles: profile.archetypeRoles ?? [],
        dialect: profile.dialect ?? '',
        trainingNotes: profile.trainingNotes ?? '',
      }

      await db.insert(dialogueVoiceProfiles).values({
        id,
        characterId,
        vocabulary: newProfile.vocabulary,
        speechPatterns: newProfile.speechPatterns,
        emotionalMarkers: newProfile.emotionalMarkers,
        archetypeRoles: newProfile.archetypeRoles,
        dialect: newProfile.dialect,
        age: profile.age,
        education: profile.education,
        socioeconomicClass: profile.socioeconomicClass,
        trainingNotes: newProfile.trainingNotes,
      })

      return newProfile
    }
  } catch (error) {
    console.error('Failed to create/update voice profile:', error)
    throw error
  }
}

/**
 * Retrieves a character's voice profile
 */
export async function getVoiceProfile(characterId: string): Promise<DialogueVoiceProfile | null> {
  try {
    const db = getDatabase()
    const profile = await db.query.dialogueVoiceProfiles.findFirst({
      where: eq(dialogueVoiceProfiles.characterId, characterId),
    })

    return profile as DialogueVoiceProfile | null
  } catch (error) {
    console.error('Failed to get voice profile:', error)
    return null
  }
}

/**
 * Builds a system prompt segment for dialogue generation based on voice profile
 */
export function buildVoicePrompt(profile: DialogueVoiceProfile | null): string {
  if (!profile) {
    return 'Write natural, character-appropriate dialogue.'
  }

  const segments: string[] = []

  if (profile.vocabulary.length > 0) {
    segments.push(`Use vocabulary like: ${profile.vocabulary.slice(0, 10).join(', ')}`)
  }

  if (profile.speechPatterns.length > 0) {
    const patterns = profile.speechPatterns
      .map((p) => p.replace(/_/g, ' '))
      .join(', ')
    segments.push(`Speech patterns: ${patterns}`)
  }

  if (profile.dialect) {
    segments.push(`Dialect: ${profile.dialect}`)
  }

  if (profile.education) {
    segments.push(`Education level: ${profile.education.replace(/_/g, ' ')}`)
  }

  if (profile.socioeconomicClass) {
    segments.push(`Background: ${profile.socioeconomicClass}`)
  }

  if (profile.trainingNotes) {
    segments.push(`Character notes: ${profile.trainingNotes}`)
  }

  return `# Character Voice Guide\n${segments.map((s) => `- ${s}`).join('\n')}`
}

/**
 * Auto-builds voice profiles for all characters in a script using their existing dialogue
 */
export async function autoAnalyzeScriptCharacters(
  scriptId: string,
  characterIds: string[],
): Promise<Map<string, DialogueVoiceProfile>> {
  const profiles = new Map<string, DialogueVoiceProfile>()

  for (const characterId of characterIds) {
    try {
      // Retrieve dialogue for this character (simplified - would need actual dialogue retrieval)
      const existingDialogue: string[] = [] // Would be fetched from database

      if (existingDialogue.length > 0) {
        const analysis = await analyzeCharacterDialogue(characterId, existingDialogue)
        const profile = await createOrUpdateVoiceProfile(characterId, analysis)
        profiles.set(characterId, profile)
      }
    } catch (error) {
      console.error(`Failed to analyze character ${characterId}:`, error)
    }
  }

  return profiles
}
