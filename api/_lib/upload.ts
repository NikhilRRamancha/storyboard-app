import type { VercelRequest } from '@vercel/node'

export class UploadRequestError extends Error {
  constructor(message: string, readonly status: 400 | 413) {
    super(message)
  }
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
