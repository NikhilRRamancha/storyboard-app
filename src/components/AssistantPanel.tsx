import { useEffect, useRef, useState, type FormEvent } from 'react'
import { apiRequest } from '../lib/api'

type ChatMessage = { id: string; role: 'user' | 'assistant'; content: string }
type SuggestionKind = 'logline' | 'action' | 'dialogue' | 'outline'
type Segment = { type: 'text'; text: string } | { type: 'suggestion'; kind: SuggestionKind; text: string }

type AssistantPanelProps = {
  scriptId?: string
  sceneId?: string
  sceneTitle?: string
  onClose: () => void
  onUseLogline?: (text: string) => void
  onSetSceneAction?: (text: string, mode: 'replace' | 'append') => void
}

const workspaceStarters = [
  'Pitch 5 new movie ideas with loglines',
  'Suggest a drama series premise',
  'Give me a logline for a heist story',
]

const starters = [
  'Suggest 5 loglines for this story',
  'What could happen in the next scene?',
  'Make the selected scene more tense',
  'Outline a three-act structure for this script',
]

function splitMessage(content: string): Segment[] {
  const segments: Segment[] = []
  const fence = /```(logline|action|dialogue|outline)\s*\n([\s\S]*?)```/g
  let last = 0
  for (const match of content.matchAll(fence)) {
    if (match.index > last) segments.push({ type: 'text', text: content.slice(last, match.index) })
    segments.push({ type: 'suggestion', kind: match[1] as SuggestionKind, text: match[2].trim() })
    last = match.index + match[0].length
  }
  if (last < content.length) segments.push({ type: 'text', text: content.slice(last) })
  return segments.filter((segment) => segment.type === 'suggestion' || segment.text.trim())
}

function Suggestion({ kind, text, onUseLogline, onSetSceneAction }: {
  kind: SuggestionKind
  text: string
} & Pick<AssistantPanelProps, 'onUseLogline' | 'onSetSceneAction'>) {
  const [draft, setDraft] = useState(text)
  const [done, setDone] = useState('')

  const apply = (label: string, run: () => void) => {
    run()
    if (draft.trim() !== text.trim()) {
      void apiRequest('/api/ai-corrections', { method: 'POST', body: JSON.stringify({ kind, original: text, final: draft }) }).catch(() => undefined)
    }
    setDone(label)
  }

  return (
    <div className="assistant-suggestion">
      <span className="assistant-suggestion-kind">{kind}</span>
      <textarea
        value={draft}
        rows={Math.min(10, Math.max(2, draft.split('\n').length + 1))}
        aria-label={`Suggested ${kind}`}
        onChange={(event) => { setDraft(event.target.value); setDone('') }}
      />
      <div className="assistant-suggestion-actions">
        {kind === 'logline' && onUseLogline && (
          <button type="button" className="button button-outline" onClick={() => apply('Logline updated', () => onUseLogline(draft))}>Use as logline</button>
        )}
        {kind !== 'logline' && onSetSceneAction && (
          <>
            <button type="button" className="button button-outline" onClick={() => apply('Added to scene action', () => onSetSceneAction(draft, 'append'))}>Add to scene action</button>
            <button type="button" className="button button-outline" onClick={() => apply('Scene action replaced', () => onSetSceneAction(draft, 'replace'))}>Replace action</button>
          </>
        )}
        <button type="button" className="button button-outline" onClick={() => apply('Copied', () => void navigator.clipboard?.writeText(draft))}>Copy</button>
        {done && <span className="assistant-done" role="status">{done}</span>}
      </div>
    </div>
  )
}

export function AssistantPanel({ scriptId, sceneId, sceneTitle, onClose, onUseLogline, onSetSceneAction }: AssistantPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [error, setError] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!scriptId) return
    let cancelled = false
    apiRequest<ChatMessage[]>(`/api/chat?scriptId=${scriptId}`)
      .then((history) => { if (!cancelled) setMessages(history) })
      .catch((requestError) => { if (!cancelled) setError(requestError instanceof Error ? requestError.message : 'Could not load the chat.') })
    return () => { cancelled = true }
  }, [scriptId])

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [messages, isSending])

  const send = async (text: string) => {
    const message = text.trim()
    if (!message || isSending) return
    setIsSending(true)
    setError('')
    try {
      const added = await apiRequest<ChatMessage[]>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          message,
          ...(scriptId ? { scriptId } : { history: messages.slice(-10).map(({ role, content }) => ({ role, content })) }),
          ...(sceneId ? { sceneId } : {}),
        }),
      })
      setMessages((current) => [...current, ...added])
      setInput('')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not reach the assistant.')
    } finally {
      setIsSending(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void send(input)
  }

  const clear = async () => {
    if (scriptId) await apiRequest(`/api/chat?scriptId=${scriptId}`, { method: 'DELETE' })
    setMessages([])
  }

  return (
    <aside className="assistant-panel" aria-label="Writing assistant">
      <header className="assistant-header">
        <div>
          <strong>Writing assistant</strong>
          <span>{sceneTitle ? `Scene: ${sceneTitle}` : scriptId ? 'Whole project' : 'All projects'}</span>
        </div>
        <div className="assistant-header-actions">
          {messages.length > 0 && <button type="button" className="button button-outline" onClick={() => void clear()}>Clear</button>}
          <button type="button" className="project-modal-close" aria-label="Close assistant" onClick={onClose}>×</button>
        </div>
      </header>
      <div className="assistant-messages">
        {messages.length === 0 && (
          <div className="assistant-empty">
            <p>{scriptId
              ? 'Ask for ideas, loglines, scene rewrites or a script outline. I can see your characters, outline and the selected scene.'
              : 'Ask for new project ideas, loglines or premises. I can see your existing projects.'}</p>
            {(scriptId ? starters : workspaceStarters).map((starter) => (
              <button key={starter} type="button" className="assistant-starter" disabled={isSending} onClick={() => void send(starter)}>{starter}</button>
            ))}
          </div>
        )}
        {messages.map((message) => (
          <div key={message.id} className={`assistant-message assistant-${message.role}`}>
            {message.role === 'user'
              ? <p>{message.content}</p>
              : splitMessage(message.content).map((segment, index) => segment.type === 'text'
                ? <p key={index}>{segment.text.trim()}</p>
                : <Suggestion key={index} kind={segment.kind} text={segment.text} onUseLogline={onUseLogline} onSetSceneAction={sceneId ? onSetSceneAction : undefined} />)}
          </div>
        ))}
        {isSending && <div className="assistant-message assistant-assistant"><p>Thinking…</p></div>}
        <div ref={endRef} />
      </div>
      {error && <p className="project-modal-error" role="alert">{error}</p>}
      <form className="assistant-form" onSubmit={submit}>
        <textarea
          value={input}
          rows={2}
          placeholder="Ask for an idea…"
          aria-label="Message the assistant"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(input) }
          }}
        />
        <button type="submit" className="button button-primary" disabled={isSending || !input.trim()}>Send</button>
      </form>
    </aside>
  )
}
