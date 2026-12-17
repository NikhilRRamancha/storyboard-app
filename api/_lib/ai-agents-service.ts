import { AiError, type AiConfig } from './ai-config.js'
import type { AiAgentConfig, AiSkillConfig } from '../../shared/ai-agents.js'

type PlaygroundResult = { text: string; model: string }

export async function runAgentPlayground(agent: AiAgentConfig, prompt: string, providers: AiConfig[], skills: AiSkillConfig[] = []): Promise<PlaygroundResult> {
  const serviceUrl = process.env.AI_AGENTS_SERVICE_URL?.replace(/\/$/, '')
  const serviceToken = process.env.AI_AGENTS_SERVICE_TOKEN
  if (!serviceUrl || !serviceToken) {
    throw new AiError('The AI agent service is not configured. Start it and configure AI_AGENTS_SERVICE_URL and AI_AGENTS_SERVICE_TOKEN.', 503)
  }

  let url: URL
  try {
    url = new URL(serviceUrl)
  } catch {
    throw new AiError('AI_AGENTS_SERVICE_URL must be a valid HTTP(S) URL.', 500)
  }
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(url.hostname)
  const isDevelopment = process.env.NODE_ENV !== 'production' && process.env.VERCEL_ENV !== 'production'
  if (url.username || url.password || (url.protocol !== 'https:' && !(isDevelopment && isLocal && url.protocol === 'http:'))) {
    throw new AiError('AI_AGENTS_SERVICE_URL must use HTTPS outside local development and must not contain credentials.', 500)
  }

  let response: Response
  try {
    response = await fetch(`${serviceUrl}/v1/playground`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        agent,
        prompt,
        resolvedSkills: skills.map(({ name, instructions }) => ({ name, instructions })),
        providers: providers.map(({ baseUrl, apiKey, model, chatModel, provider }) => ({
          baseUrl,
          apiKey,
          model,
          chatModel,
          provider,
        })),
      }),
      signal: AbortSignal.timeout(90_000),
      redirect: 'error',
    })
  } catch {
    throw new AiError('Could not reach the AI agent service. Check that it is running and its URL is correct.', 503)
  }

  const result = await response.json().catch(() => ({})) as { detail?: unknown; text?: unknown; model?: unknown }
  if (!response.ok) {
    const message = typeof result.detail === 'string' ? result.detail : 'The AI agent service could not complete the test.'
    throw new AiError(message, response.status >= 400 && response.status < 600 ? response.status : 502)
  }
  if (typeof result.text !== 'string' || typeof result.model !== 'string') {
    throw new AiError('The AI agent service returned an invalid response.')
  }
  return { text: result.text, model: result.model }
}
