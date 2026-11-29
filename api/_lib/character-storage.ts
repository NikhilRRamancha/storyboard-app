import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { characters, dialogueCues, wardrobeItems } from './schema.js'

export const characterAssetsBucket = 'storyboard-character-assets'

type CharacterRow = typeof characters.$inferSelect
type DialogueCueRow = typeof dialogueCues.$inferSelect

let client: S3Client | undefined

function getStorageClient() {
  if (client) return client
  const { AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, AWS_REGION } = process.env
  if (!AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY || !AWS_ENDPOINT_URL_S3 || !AWS_REGION) {
    throw new Error('Character uploads require the AWS storage environment variables for the configured Neon bucket.')
  }

  client = new S3Client({
    region: AWS_REGION,
    endpoint: AWS_ENDPOINT_URL_S3,
    credentials: {
      accessKeyId: AWS_ACCESS_KEY_ID,
      secretAccessKey: AWS_SECRET_ACCESS_KEY,
    },
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
  })
  return client
}

export async function uploadCharacterAsset(key: string, body: Buffer, contentType: string) {
  await getStorageClient().send(new PutObjectCommand({
    Bucket: characterAssetsBucket,
    Key: key,
    Body: body,
    ContentType: contentType,
  }))
}

export async function uploadDialogueAudio(key: string, body: Buffer) {
  await uploadCharacterAsset(key, body, 'audio/mpeg')
}

async function signAssetUrl(key: string) {
  return getSignedUrl(
    getStorageClient(),
    new GetObjectCommand({ Bucket: characterAssetsBucket, Key: key }),
    { expiresIn: 3600 },
  )
}

export async function toCharacterRecord(character: CharacterRow) {
  const [photoUrl, voiceUrl] = await Promise.all([
    character.photoKey ? signAssetUrl(character.photoKey) : null,
    character.voiceKey ? signAssetUrl(character.voiceKey) : null,
  ])
  return {
    id: character.id,
    scriptId: character.scriptId,
    episodeId: character.episodeId,
    position: character.position,
    name: character.name,
    category: character.category,
    aliases: character.aliases,
    gender: character.gender,
    age: character.age,
    description: character.description,
    height: character.height,
    build: character.build,
    mannerisms: character.mannerisms,
    photoUrl,
    voiceUrl,
  }
}

export async function toWardrobeRecord(item: typeof wardrobeItems.$inferSelect) {
  return {
    id: item.id,
    scriptId: item.scriptId,
    name: item.name,
    description: item.description,
    imageUrl: item.imageKey ? await signAssetUrl(item.imageKey) : null,
  }
}

export async function toDialogueRecord(cue: DialogueCueRow) {
  const audioUrl = cue.audioKey ? await signAssetUrl(cue.audioKey) : null
  return {
    id: cue.id,
    sceneId: cue.sceneId,
    characterId: cue.characterId,
    position: cue.position,
    timecode: cue.timecode,
    seconds: cue.seconds,
    speaker: cue.speaker,
    line: cue.line,
    delivery: cue.delivery,
    extension: cue.extension,
    audioUrl,
    overlapGroupId: cue.overlapGroupId,
    overlapStart: cue.overlapStart,
  }
}
