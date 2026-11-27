import { toNodeHandler } from 'better-auth/node'
import { auth } from './better-auth.js'

export const handleAuth = toNodeHandler(auth.handler)
