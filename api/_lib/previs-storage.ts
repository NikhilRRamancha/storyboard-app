import { randomUUID } from 'node:crypto'
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import {
  savedPrevisSchema, type PrevisOperation, type SavedPrevis, type SavedPrevisResponse,
} from '../../shared/previs.js'

export class PreviewStorageError extends Error {
  constructor(message: string, readonly status = 502) { super(message) }
}

export function previewObjectPrefix(userId: string, scriptId: string, sceneId: string, episodeId?: string) {
  return `previs/${encodeURIComponent(userId)}/${scriptId}/${episodeId || 'project'}/${sceneId}`
}

function storageFailure(error: unknown): never {
  const status = typeof error === 'object' && error !== null && '$metadata' in error
    && typeof error.$metadata === 'object' && error.$metadata !== null && 'httpStatusCode' in error.$metadata
    ? error.$metadata.httpStatusCode : undefined
  if (status === 412 || status === 409) throw new PreviewStorageError('This preview changed in another window. Reopen the saved preview before saving again; your changes remain available for JSON export.', 409)
  console.error('Scene preview R2 request failed.', { status, name: error instanceof Error ? error.name : 'UnknownError' })
  throw new PreviewStorageError('Cloudflare R2 could not complete the request. Check the bucket, credentials, and connection.')
}

export class PreviewStore {
  constructor(private readonly client: S3Client, private readonly bucket: string) {}

  async read(prefix: string): Promise<SavedPrevisResponse | null> {
    let response
    try {
      response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: `${prefix}/scene.json` }), { abortSignal: AbortSignal.timeout(30000) })
    } catch (error) {
      if (error instanceof Error && error.name === 'NoSuchKey') return null
      storageFailure(error)
    }
    if (!response.Body || !response.ETag || response.ContentLength === undefined || response.ContentLength > 2 * 1024 * 1024) {
      throw new PreviewStorageError('The stored scene preview is incomplete or exceeds the 2 MB JSON limit.', 422)
    }
    let preview: SavedPrevis
    try { preview = savedPrevisSchema.parse(JSON.parse(await response.Body.transformToString())) }
    catch { throw new PreviewStorageError('The stored scene preview could not be read. It has not been overwritten.', 422) }
    if (preview.video && !this.isVideoKey(prefix, preview.video.key)) {
      throw new PreviewStorageError('The saved video does not belong to this scene.', 422)
    }
    return this.result(preview, response.ETag)
  }

  private isVideoKey(prefix: string, key: string) {
    return key.startsWith(`${prefix}/exports/`) && /^[0-9a-f-]{36}\.mp4$/i.test(key.slice(`${prefix}/exports/`.length))
  }

  private async result(preview: SavedPrevis, etag: string): Promise<SavedPrevisResponse> {
    return {
      kind: 'saved', preview, etag,
      ...(preview.video ? { videoUrl: await getSignedUrl(this.client, new GetObjectCommand({
        Bucket: this.bucket, Key: preview.video.key, ResponseContentDisposition: 'attachment; filename="scene-preview.mp4"',
      }), { expiresIn: 3600 }) } : {}),
    }
  }

  private async write(prefix: string, preview: SavedPrevis, expectedETag: string | null) {
    const body = JSON.stringify(savedPrevisSchema.parse(preview))
    if (Buffer.byteLength(body) > 2 * 1024 * 1024) throw new PreviewStorageError('Scene preview JSON must be under 2 MB.', 413)
    let response
    try {
      response = await this.client.send(new PutObjectCommand({
        Bucket: this.bucket, Key: `${prefix}/scene.json`, Body: body, ContentType: 'application/json',
        ...(expectedETag ? { IfMatch: expectedETag } : { IfNoneMatch: '*' }),
      }), { abortSignal: AbortSignal.timeout(30000) })
    } catch (error) { storageFailure(error) }
    if (!response.ETag) throw new PreviewStorageError('R2 did not confirm the saved revision. Reopen the preview to check its state.')
    return this.result(preview, response.ETag)
  }

  async operate(prefix: string, operation: PrevisOperation) {
    const previous = await this.read(prefix)
    if (operation.action === 'complete' && previous?.preview.video?.key === operation.key
      && previous.preview.video.size === operation.size && previous.preview.video.duration === operation.duration) return previous
    if ((previous?.etag ?? null) !== operation.expectedETag) {
      throw new PreviewStorageError('This preview changed in another window. Reopen it before saving or exporting again.', 409)
    }
    if (operation.action === 'save') {
      return this.write(prefix, {
        version: 1, document: operation.document, notes: operation.notes, savedAt: new Date().toISOString(),
        ...(previous?.preview.video && JSON.stringify(previous.preview.document) === JSON.stringify(operation.document)
          ? { video: previous.preview.video } : {}),
      }, operation.expectedETag)
    }
    if (!previous || operation.duration !== previous.preview.document.duration) {
      throw new PreviewStorageError('Save the current scene before exporting its camera view.', 409)
    }
    if (operation.action === 'upload') {
      const key = `${prefix}/exports/${randomUUID()}.mp4`
      const url = await getSignedUrl(this.client, new PutObjectCommand({
        Bucket: this.bucket, Key: key, ContentType: 'video/mp4', ContentLength: operation.size, IfNoneMatch: '*',
      }), { expiresIn: 300 })
      return { kind: 'upload' as const, key, url }
    }
    if (!this.isVideoKey(prefix, operation.key)) throw new PreviewStorageError('The export does not belong to this scene.', 400)
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: operation.key }), { abortSignal: AbortSignal.timeout(30000) })
      if (head.ContentLength !== operation.size || head.ContentType !== 'video/mp4') {
        throw new PreviewStorageError('The uploaded MP4 has an unexpected size or type.', 422)
      }
      const header = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: operation.key, Range: 'bytes=0-31' }), { abortSignal: AbortSignal.timeout(30000) })
      const bytes = await header.Body?.transformToByteArray()
      if (!bytes || Buffer.from(bytes).toString('ascii', 4, 8) !== 'ftyp') {
        throw new PreviewStorageError('The exported file is not an MP4 container.', 422)
      }
    } catch (error) {
      if (error instanceof PreviewStorageError) throw error
      storageFailure(error)
    }
    return this.write(prefix, {
      ...previous.preview, savedAt: new Date().toISOString(),
      video: { key: operation.key, size: operation.size, duration: operation.duration, createdAt: new Date().toISOString() },
    }, operation.expectedETag)
  }
}

let store: PreviewStore | undefined
export function getPreviewStore() {
  if (store) return store
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME } = process.env
  if (!R2_ACCOUNT_ID || !/^[0-9a-f]{32}$/i.test(R2_ACCOUNT_ID) || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET_NAME) {
    throw new PreviewStorageError('Cloudflare R2 is not configured. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME to the server environment.', 503)
  }
  store = new PreviewStore(new S3Client({
    region: 'auto', endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, forcePathStyle: true,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  }), R2_BUCKET_NAME)
  return store
}
