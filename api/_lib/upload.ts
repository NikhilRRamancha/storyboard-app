import type { VercelRequest } from '@vercel/node'

export const imageContentTypes: ReadonlySet<string> = new Set(['image/jpeg', 'image/png', 'image/webp'])

export class UploadRequestError extends Error {
  constructor(message: string, readonly status: 400 | 413 | 415) {
    super(message)
  }
}

export function validateUploadHeaders(
  headers: Pick<VercelRequest['headers'], 'content-type' | 'content-length'>,
  rules: { contentTypes: ReadonlySet<string>; limit: number; unsupportedMessage: string; tooLargeMessage: string },
) {
  const contentType = headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? ''
  if (!rules.contentTypes.has(contentType)) throw new UploadRequestError(rules.unsupportedMessage, 415)
  if (Number(headers['content-length'] ?? 0) > rules.limit) throw new UploadRequestError(rules.tooLargeMessage, 413)
  return contentType
}

export async function readUpload(req: VercelRequest, limit: number) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > limit) throw new UploadRequestError('The uploaded file exceeds the allowed size.', 413)
    chunks.push(buffer)
  }
  if (size === 0) throw new UploadRequestError('Choose a file to upload.', 400)
  return Buffer.concat(chunks, size)
}
