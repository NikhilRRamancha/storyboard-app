import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { previsMessageSchema, previsOperationResultSchema, type PrevisGeneration, type PrevisMessage, type SavedPrevisResponse } from '../../shared/previs'
import { apiRequest } from '../lib/api'
import { authClient } from '../lib/auth-client'
import { resolvePrevisUrl, toPrevisScene } from '../lib/previs'
import type { CharacterRecord, SceneView, ScriptRecord } from '../types/script'
import { Icon } from './StoryboardPrimitives'
import { directionAction, directionEndpoint } from '../lib/scene-direction-api'

export function ScenePreviewDialog({
  scene, script, characters, episodeId, generation, saved, cloudError, savedMode, generating, generationError, onRetryGeneration, onClose,
}: {
  scene: SceneView
  script: ScriptRecord
  characters: CharacterRecord[]
  episodeId: string
  generation?: PrevisGeneration
  saved?: SavedPrevisResponse
  cloudError: string
  savedMode: boolean
  generating: boolean
  generationError: string
  onRetryGeneration: () => void
  onClose: () => void
}) {
  const { data: session } = authClient.useSession()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const readyFrameRef = useRef<Window | null>(null)
  const editorStateRef = useRef({ dirty: false, busy: false })
  const requestsRef = useRef(new Map<string, { controller: AbortController; ai: boolean }>())
  const close = useCallback(() => {
    const { dirty, busy } = editorStateRef.current
    const aiRunning = generating || [...requestsRef.current.values()].some((request) => request.ai)
    const warnings = [
      ...(aiRunning ? ['AI generation is running. Close and request cancellation? The provider may still finish or charge for work already started.'] : []),
      ...(busy && !aiRunning ? ['A save or export may still finish after closing.'] : []),
      ...(dirty ? ['Unsaved 3D preview or shape changes will be discarded.'] : []),
    ]
    if (warnings.length && !window.confirm(warnings.join('\n\n'))) return
    onClose()
  }, [generating, onClose])
  const [attempt, setAttempt] = useState(() => ({ key: 0, sessionId: crypto.randomUUID() }))
  const [connectionState, setConnectionState] = useState({ sessionId: '', status: '', error: '' })
  const connection = useMemo(() => {
    try {
      if (!generation && !saved) return { error: '' }
      if (!session?.user.id) throw new Error('Your session must be available before opening the scene preview.')
      const url = resolvePrevisUrl(import.meta.env.VITE_SCENE_PREVIEW_URL, window.location.origin, import.meta.env.DEV)
      url.searchParams.set('hostOrigin', window.location.origin)
      const message: PrevisMessage = {
        type: 'previs:load', version: 1, sessionId: attempt.sessionId,
        storageScope: `${session.user.id}:${script.id}:${episodeId}:${scene.id}`,
        scene: toPrevisScene(scene, script, characters),
        initialDocument: generation?.document, notes: generation?.notes,
        saved, cloudError,
      }
      return { url, message, error: '' }
    } catch (connectionError) {
      return { error: connectionError instanceof Error ? connectionError.message : 'The scene preview could not be configured.' }
    }
  }, [scene, script, characters, episodeId, session?.user.id, attempt.sessionId, generation, saved, cloudError])
  const currentState = connectionState.sessionId === connection.message?.sessionId ? connectionState : null
  const status = currentState?.status || 'Connecting to the 3D editor...'
  const error = currentState?.error || ''

  useEffect(() => {
    const dialog = dialogRef.current
    const previousFocus = document.activeElement
    dialog?.showModal()
    return () => {
      dialog?.close()
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [])
  useEffect(() => {
    const requests = requestsRef.current
    return () => { requests.forEach(({ controller }) => controller.abort()); requests.clear() }
  }, [attempt.sessionId])
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!generating && ![...requestsRef.current.values()].some((request) => request.ai)) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [generating])

  useEffect(() => {
    const { url, message: loadMessage } = connection
    if (!url || !loadMessage) return
    let loaded = false
    const requests = requestsRef.current
    const sendScene = () => frameRef.current?.contentWindow?.postMessage(loadMessage, url.origin)
    const receive = async (event: MessageEvent<unknown>) => {
      if (event.source !== frameRef.current?.contentWindow || event.origin !== url.origin) return
      const parsed = previsMessageSchema.safeParse(event.data)
      if (!parsed.success) return
      const message = parsed.data
      if (message.type === 'previs:ready') {
        readyFrameRef.current = frameRef.current?.contentWindow ?? null
        sendScene()
      }
      else if ('sessionId' in message && message.sessionId === loadMessage.sessionId) {
        if (message.type === 'previs:loaded' && message.sceneId === scene?.id) {
          loaded = true
          setConnectionState({ sessionId: loadMessage.sessionId, status: '3D editor ready · Save scene to Cloudflare R2 to keep editable blocking across devices.', error: '' })
        } else if (message.type === 'previs:error') {
          loaded = true
          setConnectionState({ sessionId: loadMessage.sessionId, status: '', error: message.message })
        } else if (message.type === 'previs:state') editorStateRef.current = { dirty: message.dirty, busy: message.busy }
        else if (message.type === 'previs:close') close()
        else if (message.type === 'previs:cancel-request') {
          requests.get(message.requestId)?.controller.abort()
        } else if (message.type === 'previs:request') {
          if (requests.has(message.requestId)) return
          const controller = new AbortController()
          const ai = message.operation.action === 'ai-edit' || message.operation.action === 'ai-shape-edit' || message.operation.action === 'propose-direction'
          requests.set(message.requestId, { controller, ai })
          const respond = (response: PrevisMessage) => {
            if (!controller.signal.aborted) frameRef.current?.contentWindow?.postMessage(response, url.origin)
          }
          const common = { version: 1 as const, sessionId: loadMessage.sessionId, requestId: message.requestId }
          try {
            const operation = message.operation
            if (operation.action === 'propose-direction') {
              const proposal = await directionAction(directionEndpoint(script.id, scene.id, episodeId || undefined), {
                action: 'revise', jobId: operation.jobId, version: operation.version, beatId: operation.beatId, prompt: operation.prompt,
              }, controller.signal)
              if (proposal.kind !== 'job') throw new Error('The directing service returned an invalid draft.')
              respond({ ...common, type: 'previs:response', result: { kind: 'direction-proposed', jobId: proposal.job.id } })
              return
            }
            const aiEdit = ai
            let path = aiEdit ? '/api/ai-previs-edit' : '/api/scene-previews'
            let method = 'POST'
            let body: string | undefined
            if (operation.action === 'list-shapes') {
              path = '/api/previs-shapes'
              method = 'GET'
            } else if (operation.action === 'save-shape') {
              path = '/api/previs-shapes'
              method = operation.shape.id ? 'PUT' : 'POST'
              body = JSON.stringify(operation.shape)
            } else if (operation.action === 'delete-shape') {
              path = `/api/previs-shapes?id=${encodeURIComponent(operation.id)}`
              method = 'DELETE'
            } else {
              body = JSON.stringify({
                scriptId: script.id, sceneId: scene.id, episodeId: episodeId || undefined,
                ...(aiEdit ? { scene: loadMessage.scene } : {}),
                operation,
              })
            }
            const raw = await apiRequest<unknown>(path, {
              method, signal: controller.signal, ...(body ? { body } : {}),
            })
            respond({ ...common, type: 'previs:response', result: previsOperationResultSchema.parse(raw) })
          } catch (requestError) {
            respond({ ...common, type: 'previs:request-error', message: requestError instanceof Error ? requestError.message.slice(0, 2000) : 'The cloud request failed.' })
          } finally { requests.delete(message.requestId) }
        }
      }
    }
    window.addEventListener('message', receive)
    if (readyFrameRef.current && readyFrameRef.current === frameRef.current?.contentWindow) sendScene()
    const timeout = window.setTimeout(() => {
      if (!loaded) setConnectionState({ sessionId: loadMessage.sessionId, status: '', error: 'The 3D editor did not respond. Start npm run dev:previs on port 3001, then retry.' })
    }, 10000)
    return () => {
      window.removeEventListener('message', receive)
      window.clearTimeout(timeout)
    }
  }, [connection, scene.id, script.id, episodeId, close])

  return <dialog
    ref={dialogRef}
    className="scene-writing-mode scene-preview-mode"
    aria-labelledby="scene-preview-title"
    onCancel={(event) => { event.preventDefault(); close() }}
    onKeyDown={(event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
    }}
  >
    <header className="scene-writing-header">
      <div><span className="timeline-eyebrow">AI 3D SCENE PREVIEW</span><h2 id="scene-preview-title">{scene.title}</h2></div>
      <button className="button button-outline" type="button" onClick={close}><Icon name="close" size={16} /> Close preview</button>
    </header>
    <div className="scene-preview-connection">
      <p role={generationError || error || connection.error ? 'alert' : 'status'}>
        {generationError || connection.error || error || (generation || saved ? status : savedMode ? 'Loading the saved 3D preview from Cloudflare R2...' : 'AI is translating this scene’s script into cast movement, prop blocking, and camera keyframes...')}
      </p>
      {generationError && <button className="button button-outline" type="button" onClick={onRetryGeneration}>{savedMode ? 'Generate AI draft' : 'Retry AI translation'}</button>}
      {error && <button className="button button-outline" type="button" onClick={() => setAttempt((current) => ({ key: current.key + 1, sessionId: crypto.randomUUID() }))}>Retry connection</button>}
    </div>
    {connection.url && <iframe
      key={attempt.key}
      ref={frameRef}
      className="scene-preview-frame"
      src={connection.url.href}
      title={`3D editor for ${scene?.title}`}
      sandbox="allow-scripts allow-same-origin allow-modals allow-downloads allow-forms"
      referrerPolicy="no-referrer"
    />}
  </dialog>
}
