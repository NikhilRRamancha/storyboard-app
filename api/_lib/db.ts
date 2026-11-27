import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { schema } from './schema.js'

let database: ReturnType<typeof drizzle> | undefined

export function getDatabase() {
  if (database) return database

  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured.')
  }

  database = drizzle(postgres(connectionString, { max: 1, prepare: false }), { schema })
  return database
}
