import { useEffect, useRef, useState, type FormEvent } from 'react'
import { apiRequest } from '../lib/api'
import { FormTextarea } from './FormControls'
import { assistantScreenDetails, type AssistantScreen } from '../../shared/assistant-context'

type ChatMessage = { id: string; role: 'user' | 'assistant'; content: string }
type NextStep = { label: string; prompt: string }
type FollowupRequest = { screen: AssistantScreen; message: string; answer: string; answerId: string; episodeId?: string; sceneId?: string }
type SuggestionKind = 'logline' | 'action' | 'dialogue' | 'outline'
type Segment = { type: 'text'; text: string } | { type: 'suggestion'; kind: SuggestionKind; text: string }
type DraftScene = { id: string; title: string; goal: string; action: string; durationSeconds?: number }
type DraftAct = { id: string; title: string; scenes: DraftScene[] }
type AssistantDraft = {
  stage: 'idea' | 'foundation' | 'outline' | 'scenes'
  originalPrompt: string
  projectType: 'movie' | 'reel' | 'drama'
  genre: string
  tone: string
  loglines: string[]
  selectedLogline: string
  titles: string[]
  selectedTitle: string
  awaitingTitleSelection?: boolean
  protagonist: string
  goal: string
  opposition: string
  stakes: string
  themes: string[]
  acts: DraftAct[]
  messages: { role: 'user' | 'assistant'; content: string }[]
  nextSteps: NextStep[]
  chatFollowups?: { answerId: string; screen: AssistantScreen; episodeId?: string; sceneId?: string; steps: NextStep[] } | null
}
type DraftRecord = { id: string; scriptId: string | null; state: AssistantDraft }
type WorkflowResult =
  | { action: 'next-steps'; steps: { label: string; prompt: string }[] }
  | { action: 'titles' | 'logline-variants'; options: string[] }
  | { action: 'foundation'; protagonist: string; goal: string; opposition: string; stakes: string; themes: string[]; questions: string[] }
  | { action: 'outline'; acts: { title: string; purpose: string; scenes: { title: string; goal: string; durationSeconds: number }[] }[] }
  | { action: 'scene-options'; scenes: { title: string; goal: string; action: string }[] }
  | { action: 'expand-scene'; title: string; screenplayAction: string; dialogue: { speaker: string; line: string }[] }

type AssistantPanelProps = {
  scriptId?: string
  episodeId?: string
  sceneId?: string
  sceneTitle?: string
  screen: AssistantScreen
  onClose: () => void
  onUseLogline?: (text: string) => void
  onSetSceneAction?: (text: string, mode: 'replace' | 'append') => void
  onCreateProject?: (project: {
    title: string
    logline: string
    projectType: 'movie' | 'reel' | 'drama'
    withStarterPlan: boolean
    draftId?: string
    acts?: DraftAct[]
  }) => Promise<void>
}

function splitMessage(content: string): Segment[] {
  const visibleContent = content.includes('</think>')
    ? content.slice(content.indexOf('</think>') + '</think>'.length).trim()
    : content
  const segments: Segment[] = []
  const fence = /```(logline|action|dialogue|outline)\s*\n([\s\S]*?)```/g
  let last = 0
  for (const match of visibleContent.matchAll(fence)) {
    if (match.index > last) segments.push({ type: 'text', text: visibleContent.slice(last, match.index) })
    segments.push({ type: 'suggestion', kind: match[1] as SuggestionKind, text: match[2].trim() })
    last = match.index + match[0].length
  }
  if (last < visibleContent.length) segments.push({ type: 'text', text: visibleContent.slice(last) })
  return segments.filter((segment) => segment.type === 'suggestion' || segment.text.trim())
}

const emptyDraft = (): AssistantDraft => ({
  stage: 'idea',
  originalPrompt: '',
  projectType: 'movie',
  genre: '',
  tone: '',
  loglines: [],
  selectedLogline: '',
  titles: [],
  selectedTitle: '',
  awaitingTitleSelection: false,
  protagonist: '',
  goal: '',
  opposition: '',
  stakes: '',
  themes: [],
  acts: [],
  messages: [],
  nextSteps: [],
  chatFollowups: null,
})

function Suggestion({ kind, text, disabled, onUseLogline, onSetSceneAction, onSelectLogline }: {
  kind: SuggestionKind
  text: string
  disabled: boolean
} & Pick<AssistantPanelProps, 'onUseLogline' | 'onSetSceneAction'> & {
  onSelectLogline?: (logline: string) => void
}) {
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
      <FormTextarea
        value={draft}
        rows={Math.min(10, Math.max(2, draft.split('\n').length + 1))}
        aria-label={`Suggested ${kind}`}
        onChange={(event) => { setDraft(event.target.value); setDone('') }}
      />
      <div className="assistant-suggestion-actions">
        {kind === 'logline' && onUseLogline && (
          <button type="button" className="button button-primary" onClick={() => {
            apply('Logline selected', () => onUseLogline(draft))
          }}>Select logline</button>
        )}
        {kind !== 'logline' && onSetSceneAction && (
          <>
            <button type="button" className="button button-outline" onClick={() => apply('Added to scene action', () => onSetSceneAction(draft, 'append'))}>Add to scene action</button>
            <button type="button" className="button button-outline" onClick={() => apply('Scene action replaced', () => onSetSceneAction(draft, 'replace'))}>Replace action</button>
          </>
        )}
        {kind !== 'logline' && <button type="button" className="button button-outline" onClick={() => apply('Copied', () => void navigator.clipboard?.writeText(draft))}>Copy</button>}
        {kind === 'logline' && onSelectLogline && (
          <button type="button" className="button button-primary" disabled={disabled} onClick={() => onSelectLogline(draft)}>Select this idea</button>
        )}
        {done && <span className="assistant-done" role="status">{done}</span>}
      </div>
    </div>
  )
}

export function AssistantPanel({ scriptId, episodeId, sceneId, sceneTitle, screen, onClose, onUseLogline, onSetSceneAction, onCreateProject }: AssistantPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<AssistantDraft>(emptyDraft)
  const [draftId, setDraftId] = useState('')
  const [draftLoaded, setDraftLoaded] = useState(false)
  const [historyLoaded, setHistoryLoaded] = useState(!scriptId)
  const draftRef = useRef(draft)
  const draftIdRef = useRef(draftId)
  const [followupError, setFollowupError] = useState('')
  const [followupRequest, setFollowupRequest] = useState<FollowupRequest | null>(null)
  const [workflowBusy, setWorkflowBusy] = useState(false)
  const [workflowError, setWorkflowError] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    apiRequest<DraftRecord | null>(`/api/ai-drafts${scriptId ? `?scriptId=${encodeURIComponent(scriptId)}` : ''}`)
      .then((record) => {
        if (!active) return
        if (record) {
          draftIdRef.current = record.id
          setDraftId(record.id)
          const loaded = { ...record.state, nextSteps: record.state.nextSteps ?? [] }
          draftRef.current = loaded
          setDraft(loaded)
          if (!scriptId) {
            setMessages(record.state.messages.map((message, index) => ({
              id: `draft-${index}`,
              ...message,
            })))
          }
        }
        setDraftLoaded(true)
      })
      .catch((requestError) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Could not load the development draft.')
      })
    return () => { active = false }
  }, [scriptId])

  useEffect(() => {
    if (!scriptId) return
    let cancelled = false
    apiRequest<ChatMessage[]>(`/api/chat?scriptId=${scriptId}`)
      .then((history) => {
        if (!cancelled) {
          setMessages(history)
          setHistoryLoaded(true)
        }
      })
      .catch((requestError) => { if (!cancelled) setError(requestError instanceof Error ? requestError.message : 'Could not load the chat.') })
    return () => { cancelled = true }
  }, [scriptId])

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [messages, isSending])

  const persistDraft = async (next: AssistantDraft) => {
    const saved = draftIdRef.current
      ? await apiRequest<DraftRecord>(`/api/ai-drafts?id=${encodeURIComponent(draftIdRef.current)}`, {
        method: 'PATCH',
        body: JSON.stringify({ state: next }),
      })
      : await apiRequest<DraftRecord>('/api/ai-drafts', {
        method: 'POST',
        body: JSON.stringify({ state: next, ...(scriptId ? { scriptId } : {}) }),
      })
    draftIdRef.current = saved.id
    setDraftId(saved.id)
    return saved
  }

  const commitDraft = async (patch: Partial<AssistantDraft>) => {
    const next = { ...draftRef.current, ...patch }
    draftRef.current = next
    setDraft(next)
    if (draftLoaded) await persistDraft(next)
    return next
  }

  const generateFollowups = async (request: FollowupRequest) => {
    setFollowupError('')
    setFollowupRequest(request)
    try {
      const result = await apiRequest<{ action: 'next-steps'; steps: NextStep[] }>('/api/ai-followups', {
        method: 'POST',
        body: JSON.stringify({ screen: request.screen, message: request.message, answer: request.answer }),
      })
      if (scriptId) await commitDraft({ chatFollowups: {
        answerId: request.answerId,
        screen: request.screen,
        episodeId: request.episodeId,
        sceneId: request.sceneId,
        steps: result.steps,
      } })
      else await commitDraft({ nextSteps: result.steps })
      setFollowupRequest(null)
    } catch (requestError) {
      setFollowupError(requestError instanceof Error ? requestError.message : 'Could not generate follow-up suggestions.')
    }
  }

  const runWorkflow = async (
    action: 'titles' | 'foundation' | 'outline' | 'scene-options' | 'expand-scene' | 'logline-variants' | 'next-steps',
    currentDraft = draft,
    options: { note?: string; scene?: DraftScene } = {},
  ) => {
    setWorkflowBusy(true)
    setWorkflowError('')
    try {
      return await apiRequest<WorkflowResult>('/api/ai-workflow', {
        method: 'POST',
        body: JSON.stringify({ action, draft: currentDraft, ...options }),
      })
    } catch (requestError) {
      setWorkflowError(requestError instanceof Error ? requestError.message : 'Could not develop the idea.')
      throw requestError
    } finally {
      setWorkflowBusy(false)
    }
  }

  const selectLogline = async (logline: string) => {
    if (isSending || workflowBusy) return
    setIsSending(true)
    setError('')
    setFollowupError('')
    setFollowupRequest(null)
    try {
      const next = {
        ...draft,
        selectedLogline: logline,
        loglines: Array.from(new Set([...draft.loglines, logline])),
        titles: [],
        selectedTitle: '',
        awaitingTitleSelection: false,
        protagonist: '',
        goal: '',
        opposition: '',
        stakes: '',
        themes: [],
        acts: [],
        originalPrompt: draft.originalPrompt || messages.find((message) => message.role === 'user')?.content || '',
        stage: 'idea' as const,
      }
      const selectedMessage: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: `Selected idea:\n\n“${logline}”\n\nWhat would you like to develop next? Choose a suggestion below or type your own direction.`,
      }
      const nextMessages = [...messages.filter((message) => message.role === 'user').slice(-1), selectedMessage]
        .slice(-50)
      setMessages(nextMessages)
      setInput('')
      await commitDraft({ ...next, messages: nextMessages.map(({ role, content }) => ({ role, content })), nextSteps: [] })
      const result = await runWorkflow('next-steps', next)
      if (result.action === 'next-steps') await commitDraft({ nextSteps: result.steps })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not select the idea.')
    } finally {
      setIsSending(false)
    }
  }

  const selectTitle = async (title: string) => {
    if (isSending || workflowBusy) return
    setIsSending(true)
    setError('')
    try {
      const next = { ...draft, selectedTitle: title, awaitingTitleSelection: false, titles: Array.from(new Set([...draft.titles, title])) }
      const saved = await commitDraft(next)
      const result = await runWorkflow('next-steps', saved)
      if (result.action === 'next-steps') await commitDraft({ nextSteps: result.steps })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not select the title.')
    } finally {
      setIsSending(false)
    }
  }

  const developFoundation = async () => {
    const result = await runWorkflow('foundation')
    if (result.action !== 'foundation') return
    const next = await commitDraft({
      stage: 'foundation',
      protagonist: result.protagonist,
      goal: result.goal,
      opposition: result.opposition,
      stakes: result.stakes,
      themes: result.themes,
    })
    const nextResult = await runWorkflow('next-steps', next)
    if (nextResult.action === 'next-steps') await commitDraft({ nextSteps: nextResult.steps })
  }

  const developOutline = async (note?: string) => {
    const result = await runWorkflow('outline', draft, { note })
    if (result.action !== 'outline') return
    const acts: DraftAct[] = result.acts.map((act, actIndex) => ({
      id: `draft-act-${actIndex}`,
      title: act.title,
      scenes: act.scenes.map((scene, sceneIndex) => ({
        id: `draft-scene-${actIndex}-${sceneIndex}`,
        title: scene.title,
        goal: scene.goal,
        action: '',
        durationSeconds: scene.durationSeconds,
      })),
    }))
    const next = await commitDraft({ stage: 'outline', acts })
    const nextResult = await runWorkflow('next-steps', next)
    if (nextResult.action === 'next-steps') await commitDraft({ nextSteps: nextResult.steps })
  }

  const createProject = async (withStarterPlan: boolean) => {
    if (!onCreateProject || !draft.selectedTitle || !draft.selectedLogline) return
    setWorkflowBusy(true)
    setWorkflowError('')
    try {
      await onCreateProject({
        title: draft.selectedTitle,
        logline: draft.selectedLogline,
        projectType: draft.projectType,
        withStarterPlan,
        draftId: draftId || undefined,
        acts: draft.acts,
      })
    } catch (requestError) {
      setWorkflowError(requestError instanceof Error ? requestError.message : 'Could not create the project.')
    } finally {
      setWorkflowBusy(false)
    }
  }

  const recordWorkflowMessages = async (message: string, answer: string) => {
    const added: ChatMessage[] = [
      { id: crypto.randomUUID(), role: 'user', content: message },
      { id: crypto.randomUUID(), role: 'assistant', content: answer },
    ]
    const nextMessages = [...messages, ...added].slice(-50)
    setMessages(nextMessages)
    await commitDraft({ messages: nextMessages.map(({ role, content }) => ({ role, content })) })
  }

  const send = async (text: string) => {
    const message = text.trim()
    if (!message || isSending || workflowBusy || !draftLoaded || !historyLoaded) return
    setIsSending(true)
    setError('')
    setFollowupError('')
    setFollowupRequest(null)
    try {
      if (!scriptId && draft.selectedLogline) {
        const lower = message.toLowerCase()
        if (/\b(title|titles|name)\b/.test(lower) && /\b(suggest|give|create|generate|brainstorm|want)\b/.test(lower)) {
          const result = await runWorkflow('titles', draft, { note: message })
          if (result.action === 'titles') {
            const next = await commitDraft({ titles: result.options, awaitingTitleSelection: true })
            const nextResult = await runWorkflow('next-steps', next)
            if (nextResult.action === 'next-steps') await commitDraft({ nextSteps: nextResult.steps })
            await recordWorkflowMessages(message, 'Here are title directions for the selected idea. Choose one or ask for a different style.')
          }
          setInput('')
          return
        }
        if (/\b(scene|scenes|outline|acts)\b/.test(lower)) {
          await developOutline(message)
          await recordWorkflowMessages(message, 'I created a scene plan from your direction. You can review it below, ask me to change the count or runtime, or create the project when it feels right.')
          setInput('')
          return
        }
        if (/\b(foundation|protagonist|stakes|story|conflict|motivation)\b/.test(lower)) {
          await developFoundation()
          await recordWorkflowMessages(message, 'I shaped the protagonist, goal, opposition, stakes, and themes. Tell me how you would like to develop them or structure the scenes.')
          setInput('')
          return
        }
      }
      const added = await apiRequest<ChatMessage[]>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          message,
          ...(scriptId ? { scriptId } : { history: messages.slice(-10).map(({ role, content }) => ({ role, content })) }),
          ...(episodeId ? { episodeId } : {}),
          ...(sceneId ? { sceneId } : {}),
          screen,
          ...(!scriptId && draft.selectedLogline ? { draft } : {}),
        }),
      })
      setMessages((current) => [...current, ...added])
      setInput('')
      if (!scriptId) {
        const nextMessages = [...messages, ...added].slice(-50).map(({ role, content }) => ({ role, content }))
        await commitDraft({
          originalPrompt: draft.originalPrompt || message,
          messages: nextMessages,
          nextSteps: [],
        })
      }
      const answer = added.findLast((item) => item.role === 'assistant')
      if (!answer) throw new Error('The assistant did not return an answer.')
      await generateFollowups({ screen, message, answer: answer.content, answerId: answer.id, episodeId, sceneId })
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
    else if (draftId) {
      await apiRequest(`/api/ai-drafts?id=${encodeURIComponent(draftId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: true }),
      })
      setDraftId('')
      draftIdRef.current = ''
      const next = emptyDraft()
      draftRef.current = next
      setDraft(next)
      setWorkflowError('')
    }
    setMessages([])
    setFollowupError('')
    setFollowupRequest(null)
    setInput('')
  }

  const projectFollowups = draft.chatFollowups
  const nextSteps = scriptId
    ? projectFollowups && projectFollowups.answerId === messages.at(-1)?.id && projectFollowups.screen === screen
      && projectFollowups.episodeId === episodeId && projectFollowups.sceneId === sceneId ? projectFollowups.steps : []
    : draft.nextSteps

  return (
    <aside className="assistant-panel" aria-label="Writing assistant">
      <header className="assistant-header">
        <div>
          <strong>Writing assistant</strong>
          <span>{assistantScreenDetails[screen].label}{sceneTitle ? ` · Scene: ${sceneTitle}` : ''}</span>
        </div>
        <div className="assistant-header-actions">
          {messages.length > 0 && <button type="button" className="button button-outline" disabled={isSending || workflowBusy} onClick={() => void clear()}>Clear</button>}
          <button type="button" className="project-modal-close" aria-label="Close assistant" onClick={onClose}>×</button>
        </div>
      </header>
      <div className="assistant-messages">
        {messages.length === 0 && (
          <div className="assistant-empty">
            <p>{scriptId
              ? 'Ask about your story. The suggestions below are tailored to this page.'
              : 'Ask for new project ideas, loglines or premises. I can see your existing projects.'}</p>
          </div>
        )}
        {messages.map((message) => (
          <div key={message.id} className={`assistant-message assistant-${message.role}`}>
            {message.role === 'user'
              ? <p>{message.content}</p>
              : splitMessage(message.content).map((segment, index) => segment.type === 'text'
                ? <p key={index}>{segment.text.trim()}</p>
                  : <Suggestion key={index} kind={segment.kind} text={segment.text} disabled={isSending || workflowBusy || !draftLoaded || !historyLoaded} onUseLogline={onUseLogline} onSetSceneAction={sceneId ? onSetSceneAction : undefined} onSelectLogline={scriptId ? undefined : (logline) => void selectLogline(logline)} />)}
          </div>
        ))}
        {isSending && <div className="assistant-message assistant-assistant"><p>Thinking…</p></div>}
        {draft.selectedLogline && (
          <div className="assistant-message assistant-assistant assistant-development">
            {draft.titles.length > 0 && (draft.awaitingTitleSelection ?? !draft.selectedTitle) && (
              <div className="assistant-options">
                <span>Title suggestions</span>
                {draft.titles.map((title) => (
                  <button key={title} type="button" className="assistant-option" disabled={workflowBusy || isSending} onClick={() => void selectTitle(title)}>
                    {title}
                  </button>
                ))}
              </div>
            )}
            {draft.selectedTitle && (
              <p className="assistant-selected-title"><span>Selected title</span> {draft.selectedTitle}</p>
            )}
            {(draft.protagonist || draft.goal || draft.opposition || draft.stakes || draft.themes.length > 0) && (
              <div className="assistant-foundation">
                <span>Story foundation</span>
                {draft.protagonist && <p><strong>Protagonist:</strong> {draft.protagonist}</p>}
                {draft.goal && <p><strong>Goal:</strong> {draft.goal}</p>}
                {draft.opposition && <p><strong>Opposition:</strong> {draft.opposition}</p>}
                {draft.stakes && <p><strong>Stakes:</strong> {draft.stakes}</p>}
                {draft.themes.length > 0 && <p><strong>Themes:</strong> {draft.themes.join(', ')}</p>}
              </div>
            )}
            {draft.acts.length > 0 && (
              <div className="assistant-outline">
                {draft.acts.map((act) => (
                  <div key={act.id} className="assistant-outline-act">
                    <strong>{act.title}</strong>
                    {act.scenes.map((scene) => (
                      <div key={scene.id} className="assistant-outline-scene">
                        <b>{scene.title}</b>
                        <span>{scene.goal}</span>
                        {scene.durationSeconds && <span>{Math.round(scene.durationSeconds / 60)} min</span>}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
            {workflowError && <p className="project-modal-error" role="alert">{workflowError}</p>}
            {draft.selectedTitle && onCreateProject && (
              <button type="button" className="button button-primary" disabled={workflowBusy} onClick={() => void createProject(draft.acts.length > 0)}>
                {draft.acts.length ? 'Create project with outline' : 'Create project now'}
              </button>
            )}
          </div>
        )}
          {!isSending && messages.length === 0 && (
            <div className="assistant-empty" aria-label="Suggestions for this page">
              {assistantScreenDetails[screen].starters.map((starter) => (
                <button key={starter} type="button" className="assistant-starter" disabled={workflowBusy || !draftLoaded || !historyLoaded} onClick={() => void send(starter)}>{starter}</button>
              ))}
            </div>
          )}
          {!isSending && nextSteps.length > 0 && (
            <div className="assistant-next-options" aria-label="Suggested next steps">
              {nextSteps.map((step) => (
                <button key={`${step.label}:${step.prompt}`} type="button" className="assistant-starter" disabled={workflowBusy || !draftLoaded || !historyLoaded} onClick={() => void send(step.prompt)}>{step.label}</button>
              ))}
            </div>
          )}
          {followupError && <p className="project-modal-error" role="alert">{followupError}{followupRequest && (
            <button type="button" className="button button-outline" disabled={isSending} onClick={() => {
              setIsSending(true)
              void generateFollowups(followupRequest).finally(() => setIsSending(false))
            }}>Retry suggestions</button>
          )}</p>}
        <div ref={endRef} />
      </div>
      {error && <p className="project-modal-error" role="alert">{error}</p>}
      <form className="assistant-form" onSubmit={submit}>
        <FormTextarea
          value={input}
          rows={2}
          placeholder="Ask for an idea…"
          aria-label="Message the assistant"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(input) }
          }}
        />
        <button type="submit" className="button button-primary" disabled={isSending || workflowBusy || !draftLoaded || !historyLoaded || !input.trim()}>Send</button>
      </form>
    </aside>
  )
}
