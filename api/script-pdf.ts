import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { requireUserId } from './_lib/auth.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'
import { extractPdfText, PdfTextError } from './_lib/pdf.js'

export const config = {
  api: { bodyParser: { sizeLimit: '4.5mb' } },
}

const pdfLimit = 3 * 1024 * 1024
const uploadSchema = z.object({
  base64: z.string().min(4).max(Math.ceil(pdfLimit / 3) * 4).regex(/^[A-Za-z0-9+/]*={0,2}$/),
})

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
    const input = uploadSchema.safeParse(req.body)
    if (!input.success || input.data.base64.length % 4 !== 0) {
      return res.status(400).json({ error: 'Provide a valid PDF of at most 3 MB.' })
    }
    const body = Buffer.from(input.data.base64, 'base64')
    if (body.length > pdfLimit) return res.status(413).json({ error: 'The PDF must be 3 MB or smaller.' })
    if (body.toString('base64') !== input.data.base64) {
      return res.status(400).json({ error: 'The PDF upload is not valid base64.' })
    }
    const text = await extractPdfText(new Uint8Array(body))
    return res.status(200).json({ text })
  } catch (error) {
    if (error instanceof PdfTextError) return res.status(422).json({ error: error.message })
    return handleApiError(error, res)
  }
}
