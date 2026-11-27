import type { VercelRequest, VercelResponse } from '@vercel/node'
import { ZodError } from 'zod'

export function methodNotAllowed(res: VercelResponse, methods: string[]) {
  res.setHeader('Allow', methods.join(', '))
  return res.status(405).json({ error: `Method not allowed. Use: ${methods.join(', ')}.` })
}

export function handleApiError(error: unknown, res: VercelResponse) {
  if (error instanceof ZodError) {
    return res.status(400).json({
      error: 'Request validation failed.',
      details: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    })
  }

  console.error('Storyboard API request failed.', error)
  return res.status(500).json({ error: 'The request could not be completed.' })
}

export function getStringParam(req: VercelRequest, key: string) {
  const value = req.query[key]
  return Array.isArray(value) ? value[0] : value
}
