import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { betterAuth } from 'better-auth'
import { getDatabase } from './db.js'
import { accounts, sessions, users, verifications } from './schema.js'

const secret = process.env.BETTER_AUTH_SECRET
if (!secret || secret.length < 32) {
  throw new Error('BETTER_AUTH_SECRET must be set to a random value of at least 32 characters.')
}

if (process.env.NODE_ENV === 'production' && !process.env.BETTER_AUTH_URL) {
  throw new Error('BETTER_AUTH_URL must be set to the deployed app origin in production.')
}

const trustedOrigins = process.env.BETTER_AUTH_TRUSTED_ORIGINS
  ?.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean) ?? ['http://localhost:3000']

if (trustedOrigins.length === 0) {
  throw new Error('Set BETTER_AUTH_TRUSTED_ORIGINS to at least one trusted app origin.')
}

export const auth = betterAuth({
  appName: 'Storyboard Studio',
  baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
  secret,
  trustedOrigins,
  database: drizzleAdapter(getDatabase(), {
    provider: 'pg',
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
    },
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
  },
})
