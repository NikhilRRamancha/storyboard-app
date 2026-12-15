import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { getDatabase } from './db.js'
import { userAiSettings } from './schema.js'

export type AiConfig = {
  baseUrl: string
  apiKey: string
  model: string
  chatModel: string
  provider?: string
  source: 'user' | 'server'
  allowLocal?: boolean
}

export class AiError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message)
  }
}

const isLocalDev = process.env.VERCEL_ENV
  ? process.env.VERCEL_ENV === 'development'
  : process.env.NODE_ENV !== 'production'

function encryptionKey() {
  const secret = process.env.AI_SETTINGS_SECRET ?? process.env.BETTER_AUTH_SECRET
  if (!secret) throw new Error('BETTER_AUTH_SECRET must be set to store AI keys.')
  return createHash('sha256').update(secret).digest()
}

export function encryptSecret(value: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64')).join('.')
}

export function decryptSecret(payload: string) {
  const [iv, tag, encrypted] = payload.split('.').map((part) => Buffer.from(part, 'base64'))
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
}

const privateHost = /^(localhost|.*\.localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i

function isPrivateAddress(host: string) {
  const bare = host.replace(/^\[|\]$/g, '')
  if (bare.includes(':')) return /^(::1?|f[cd][0-9a-f]{2}:|fe80:|::ffff:)/i.test(bare)
  const parts = bare.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) return false
  const [a, b] = parts
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

// Returns an error message when a user-supplied provider URL must not be called from the server.
export function validateProviderUrl(value: string, allowLocal = isLocalDev) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return 'Enter a valid URL, for example https://api.openai.com/v1.'
  }
  if (url.username || url.password) return 'The URL must not contain credentials.'
  if (allowLocal) return url.protocol === 'https:' || url.protocol === 'http:' ? null : 'The URL must start with http:// or https://.'
  if (url.protocol !== 'https:') return 'The URL must start with https://.'
  if (privateHost.test(url.hostname) || isPrivateAddress(url.hostname)) return 'Private and local addresses are not allowed on the hosted app.'
  return null
}

// Verified connections in priority order; unverified ones are only used when none are verified.
export async function getAiConfigs(userId: string): Promise<AiConfig[]> {
  const rows = await getDatabase().select().from(userAiSettings)
    .where(eq(userAiSettings.userId, userId)).orderBy(asc(userAiSettings.priority), asc(userAiSettings.createdAt))
  if (rows.length > 0) {
    const verified = rows.filter((row) => row.verifiedAt)
    return (verified.length > 0 ? verified : rows).map((row) => ({
      baseUrl: row.baseUrl.replace(/\/$/, ''),
      apiKey: row.apiKeyEncrypted ? decryptSecret(row.apiKeyEncrypted) : '',
      model: row.model,
      chatModel: row.chatModel || row.model,
      provider: row.provider,
      source: 'user' as const,
    }))
  }
  return []
}

export const notConfiguredMessage = 'AI is not set up. Add your provider and API key in Settings.'

type ChatMessage = {
  role: string
  content: string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[]
}

type CompletionOptions = {
  purpose: 'parse' | 'chat'
  messages: ChatMessage[]
  temperature: number
  maxTokens: number
  json?: boolean
  imageInput?: boolean
  timeoutMs: number
  signal?: AbortSignal
}

// Tries the user's connections in priority order, moving on when one fails (bad key, no credit, unreachable).
export async function chatCompletion(configs: AiConfig[], options: CompletionOptions) {
  let lastError: AiError | null = null
  for (const config of configs) {
    options.signal?.throwIfAborted()
    try {
      return await completeWith(config, options)
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      lastError = error
    }
  }
  throw lastError ?? new AiError(notConfiguredMessage, 503)
}

async function completeWith(config: AiConfig, options: CompletionOptions) {
  if (config.source === 'user') {
    const problem = validateProviderUrl(config.baseUrl, config.allowLocal)
    if (problem) throw new AiError(problem, 400)
  }
  const send = (json: boolean) => fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: options.purpose === 'chat' ? config.chatModel : config.model,
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      ...(config.provider === 'ollama' ? { reasoning_effort: 'none' } : {}),
      ...(json ? { response_format: { type: 'json_object' } } : {}),
      messages: options.messages,
    }),
    signal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs)])
      : AbortSignal.timeout(options.timeoutMs),
    redirect: 'error',
  })

  let response: Response
  try {
    response = await send(Boolean(options.json))
    if (response.status === 400 && options.json && !options.imageInput) response = await send(false)
  } catch {
    options.signal?.throwIfAborted()
    throw new AiError('Could not reach the AI provider. Check the URL in Settings.')
  }
  if (response.status === 401 || response.status === 403) throw new AiError('The AI provider rejected the API key.')
  if (options.imageInput && [400, 415, 422].includes(response.status)) {
    throw new AiError('The configured AI model may not support image input. Choose a vision-capable model in Settings and try again.', 422)
  }
  if (response.status === 404) throw new AiError('The AI provider did not recognise the model or URL. Check Settings.')
  if (response.status === 402 || response.status === 429) {
    const detail = (await response.text().catch(() => '')).toLowerCase()
    if (response.status === 402 || /quota|credit|billing|balance|insufficient/.test(detail)) {
      throw new AiError('Your AI provider reports no credit or quota left. Top up your account with the provider.', 402)
    }
    throw new AiError('The AI provider is rate limiting requests. Try again in a moment.', 429)
  }
  if (!response.ok) throw new AiError(`The AI provider returned ${response.status}.`)
  const body = await response.json() as { choices?: { message?: { content?: string } }[] }
  const rawContent = body.choices?.[0]?.message?.content?.trim()
  const content = rawContent?.includes('</think>')
    ? rawContent.slice(rawContent.indexOf('</think>') + '</think>'.length).trim()
    : rawContent
  if (!content) throw new AiError('The AI provider returned an empty answer.')
  return content
}
