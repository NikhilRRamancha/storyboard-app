import type { VercelRequest, VercelResponse } from '@vercel/node'
import { handleAuth } from '../_lib/auth-handler.js'

export const config = { api: { bodyParser: false } }

export default function authHandler(req: VercelRequest, res: VercelResponse) {
  const forwardedProto = req.headers['x-forwarded-proto']
  const firstForwardedProto = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto
  const headers = { ...req.headers }

  if (firstForwardedProto) {
    const protocol = firstForwardedProto.split(',')[0].trim().toLowerCase()
    if (protocol === 'http' || protocol === 'https') {
      headers['x-forwarded-proto'] = protocol
    }
  }

  const normalizedRequest = new Proxy(req, {
    get(target, property) {
      if (property === 'headers') return headers
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

  return handleAuth(normalizedRequest, res)
}
