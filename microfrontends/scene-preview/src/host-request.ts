import { previsMessageSchema, type PrevisMessage, type PrevisOperation, type PrevisOperationResult } from '../../../shared/previs'

export function requestHost(
  source: { origin?: string; sessionId?: string }, operation: PrevisOperation, signal: AbortSignal,
): Promise<PrevisOperationResult> {
  const { origin, sessionId } = source
  if (!origin || !sessionId) return Promise.reject(new Error('Open this editor from Storyboard Studio to save to Cloudflare R2.'))
  if (signal.aborted) return Promise.reject(new DOMException('Request cancelled.', 'AbortError'))
  const requestId = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.removeEventListener('message', receive)
      signal.removeEventListener('abort', abort)
      clearTimeout(timeout)
    }
    const abort = () => { cleanup(); reject(new DOMException('Request cancelled.', 'AbortError')) }
    const receive = (event: MessageEvent<unknown>) => {
      if (event.source !== window.parent || event.origin !== origin) return
      const parsed = previsMessageSchema.safeParse(event.data)
      if (!parsed.success) return
      const response = parsed.data
      if (!('requestId' in response) || response.sessionId !== sessionId || response.requestId !== requestId) return
      if (response.type === 'previs:request-error') { cleanup(); reject(new Error(response.message)) }
      else if (response.type === 'previs:response') {
        cleanup()
        if ((operation.action === 'upload') !== (response.result.kind === 'upload')) reject(new Error('The host returned the wrong cloud response.'))
        else resolve(response.result)
      }
    }
    const timeout = setTimeout(() => { cleanup(); reject(new Error('The cloud request timed out. Reopen the saved preview to check its state.')) }, 120000)
    window.addEventListener('message', receive)
    signal.addEventListener('abort', abort, { once: true })
    window.parent.postMessage({ type: 'previs:request', version: 1, sessionId, requestId, operation } satisfies PrevisMessage, origin)
  })
}
