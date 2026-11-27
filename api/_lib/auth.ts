import type { VercelRequest, VercelResponse } from '@vercel/node'
import { auth } from './better-auth.js'

export async function requireUserId(req: VercelRequest, res: VercelResponse) {
  try {
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers.set(name, value)
      else if (Array.isArray(value)) headers.set(name, value.join(', '))
    }

    const session = await auth.api.getSession({ headers })
    if (!session) {
      res.status(401).json({ error: 'Sign in to access scripts.' })
      return null
    }

    return session.user.id
  } catch (error) {
    console.error('Could not verify the request session.', error)
    res.status(500).json({ error: 'Could not verify your session.' })
    return null
  }
}
