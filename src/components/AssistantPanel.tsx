import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { apiRequest } from '../lib/api'
import { FormSelect, FormTextarea } from './FormControls'
import { assistantScreenDetails, type AssistantScreen } from '../../shared/assistant-context'
import { assistantScopeRefusal } from '../../shared/assistant-scope'
import { projectFormatFromValue, projectFormatOptions, projectFormatValue, type ProjectType } from '../../shared/project-formats'
import { aiScope, getConversation, useAiStore, type AiContext, type ChatMessage } from '../stores/ai'
import { isTitleRequest, removeTitleSuggestions, splitAssistantMessage, type SuggestionKind } from '../lib/assistant-suggestions'
import type { SceneDraft } from '../lib/assistant-blocks'
import { AssistantSceneBlock, isSceneBlockKind, type AssistantSceneApi } from './AssistantSceneBlock'

type NextStep = { label: string; prompt: string }
type DraftScene = { id: string; title: string; goal: string; action: string; durationSeconds?: number }
type DraftAct = { id: string; title: string; scenes: DraftScene[] }
type AssistantDraft = {
  stage: 'idea' | 'foundation' | 'outline' | 'scenes'
  originalPrompt: string
  projectType: ProjectType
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
  | { action: 'titles' | 'logline-variants'; options: string[] }
  | { action: 'foundation'; protagonist: string; goal: string; opposition: string; stakes: string; themes: string[]; questions: string[] }
  | { action: 'outline'; acts: { title: string; purpose: string; scenes: { title: string; goal: string; durationSeconds: number }[] }[] }
  | { action: 'scene-options'; scenes: { title: string; goal: string; action: string }[] }
  | { action: 'expand-scene'; title: string; screenplayAction: string; dialogue: { speaker: string; line: string }[] }

type AssistantPanelProps = {
  context: AiContext
  onClose: () => void
  onUseLogline?: (text: string) => void
  onUseTitle?: (text: string) => void
  onSetSceneAction?: (text: string, mode: 'replace' | 'append') => void
  sceneApi?: AssistantSceneApi
  onCreateProject?: (project: {
    title: string
    logline: string
    projectType: ProjectType
    aiVideo: boolean
    withStarterPlan: boolean
    draftId?: string
    acts?: DraftAct[]
  }) => Promise<void>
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

function Suggestion({ kind, text, disabled, onUseLogline, onUseTitle, onSetSceneAction, onSelectLogline, onSelectTitle }: {
  kind: SuggestionKind
  text: string
  disabled: boolean
} & Pick<AssistantPanelProps, 'onUseLogline' | 'onUseTitle' | 'onSetSceneAction'> & {
  onSelectLogline?: (logline: string) => void
  onSelectTitle?: (title: string) => void
}) {
  const [done, setDone] = useState('')
  const [selectionError, setSelectionError] = useState('')

  const apply = (label: string, run: () => void) => {
    run()
    setDone(label)
  }
  const chooseTitle = (select: (title: string) => void) => {
    const title = text.trim()
    if (!title || title.length > 200) {
      setSelectionError('A title must be between 1 and 200 characters.')
      return
    }
    setSelectionError('')
    select(title)
  }
  const copySuggestion = async () => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard access is unavailable.')
      await navigator.clipboard.writeText(text)
      setSelectionError('')
      setDone('Copied')
    } catch (error) {
      setSelectionError(error instanceof Error ? error.message : 'Could not copy the suggestion.')
    }
  }

  return (
    <div className="assistant-suggestion">
      <p>{text}</p>
      <div className="assistant-suggestion-actions">
        {kind === 'logline' && onUseLogline && (
          <button type="button" className="assistant-suggestion-link" disabled={disabled} onClick={() => apply('Logline selected', () => onUseLogline(text))}>Select this option</button>
        )}
        {kind === 'title' && onUseTitle && (
          <button type="button" className="assistant-suggestion-link" disabled={disabled} onClick={() => chooseTitle((title) => apply('Title selected', () => onUseTitle(title)))}>Select this option</button>
        )}
        {kind !== 'logline' && kind !== 'title' && onSetSceneAction && (
          <>
            <button type="button" className="assistant-suggestion-link" disabled={disabled} onClick={() => apply('Added to scene action', () => onSetSceneAction(text, 'append'))}>Add to scene action</button>
            <button type="button" className="assistant-suggestion-link" disabled={disabled} onClick={() => apply('Scene action replaced', () => onSetSceneAction(text, 'replace'))}>Replace action</button>
          </>
        )}
        {kind !== 'logline' && kind !== 'title' && <button type="button" className="assistant-suggestion-link" onClick={() => void copySuggestion()}>Copy</button>}
        {kind === 'logline' && onSelectLogline && (
          <button type="button" className="assistant-suggestion-link" disabled={disabled} onClick={() => onSelectLogline(text)}>Select this option</button>
        )}
        {kind === 'title' && onSelectTitle && (
          <button type="button" className="assistant-suggestion-link" disabled={disabled} onClick={() => chooseTitle(onSelectTitle)}>Select this option</button>
        )}
        {done && <span className="assistant-done" role="status">{done}</span>}
        {selectionError && <span className="project-modal-error" role="alert">{selectionError}</span>}
      </div>
    </div>
  )
}

export function AssistantPanel({ context, onClose, onUseLogline, onUseTitle, onSetSceneAction, onCreateProject, sceneApi }: AssistantPanelProps) {
  const { screen } = context
  const scriptId = context.projectId || undefined
  const sceneId = context.scene?.id
  const sceneTitle = context.scene?.title
  const scope = aiScope(context.projectId)
  const generation = useAiStore((state) => state.generation)
  const { messages, input, isSending } = useAiStore((state) => getConversation(state, scope))
  const setMessages = useCallback((update: ChatMessage[] | ((messages: ChatMessage[]) => ChatMessage[])) =>
    useAiStore.getState().setMessages(scope, generation, update), [scope, generation])
  const setInput = (value: string) => useAiStore.getState().setInput(scope, generation, value)
  const setIsSending = (value: boolean) => useAiStore.getState().setSending(scope, generation, value)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<AssistantDraft>(emptyDraft)
  const [draftId, setDraftId] = useState('')
  const [draftLoaded, setDraftLoaded] = useState(false)
  const [historyLoaded, setHistoryLoaded] = useState(!scriptId)
  const draftRef = useRef(draft)
  const draftIdRef = useRef(draftId)
  const [workflowBusy, setWorkflowBusy] = useState(false)
  const [isCreatingProject, setIsCreatingProject] = useState(false)
  const [choosingFormat, setChoosingFormat] = useState(false)
  const [formatChoice, setFormatChoice] = useState('')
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
          if (!scriptId && !getConversation(useAiStore.getState(), scope).isSending) {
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
  }, [scriptId, scope, setMessages])

  useEffect(() => {
    if (!scriptId) return
    let cancelled = false
    apiRequest<ChatMessage[]>(`/api/chat?scriptId=${scriptId}`)
      .then((history) => {
        if (!cancelled) {
          if (!getConversation(useAiStore.getState(), scope).isSending) setMessages(history)
          setHistoryLoaded(true)
        }
      })
      .catch((requestError) => { if (!cancelled) setError(requestError instanceof Error ? requestError.message : 'Could not load the chat.') })
    return () => { cancelled = true }
  }, [scriptId, scope, setMessages])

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

  const runWorkflow = async (
    action: 'titles' | 'foundation' | 'outline' | 'scene-options' | 'expand-scene' | 'logline-variants',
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
    try {
      const next = {
        ...draft,
        selectedLogline: logline,
        loglines: Array.from(new Set([...draft.loglines, logline])),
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
        content: `Selected idea:\n\n“${logline}”\n\nAsk me what you would like to develop next.`,
      }
      const nextMessages = [...messages.filter((message) => message.role === 'user').slice(-1), selectedMessage]
        .slice(-50)
      setMessages(nextMessages)
      setInput('')
      await commitDraft({ ...next, messages: nextMessages.map(({ role, content }) => ({ role, content })), nextSteps: [] })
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
      const selectedMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `Selected title:\n\n“${title}”\n\nAsk me what you would like to develop next.`,
      }
      const nextMessages = [...removeTitleSuggestions(messages), selectedMessage].slice(-50)
      setMessages(nextMessages)
      setInput('')
      await commitDraft({ ...next, messages: nextMessages.map(({ role, content }) => ({ role, content })), nextSteps: [] })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not select the title.')
    } finally {
      setIsSending(false)
    }
  }

  const developFoundation = async (note?: string) => {
    const result = await runWorkflow('foundation', draft, { note })
    if (result.action !== 'foundation') return
    await commitDraft({
      stage: 'foundation',
      protagonist: result.protagonist,
      goal: result.goal,
      opposition: result.opposition,
      stakes: result.stakes,
      themes: result.themes,
    })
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
    await commitDraft({ stage: 'outline', acts })
  }

  const createProject = async (withStarterPlan: boolean) => {
    const format = projectFormatFromValue(formatChoice)
    if (!onCreateProject || !draft.selectedTitle || !draft.selectedLogline || !format || workflowBusy) return
    setWorkflowBusy(true)
    setIsCreatingProject(true)
    setWorkflowError('')
    try {
      const selectedDraft = { ...draft, projectType: format.projectType }
      const saved = await persistDraft(selectedDraft)
      draftRef.current = selectedDraft
      setDraft(selectedDraft)
      await onCreateProject({
        title: draft.selectedTitle,
        logline: draft.selectedLogline,
        projectType: format.projectType,
        aiVideo: format.aiVideo,
        withStarterPlan,
        draftId: saved.id,
        acts: draft.acts,
      })
    } catch (requestError) {
      setWorkflowError(requestError instanceof Error ? requestError.message : 'Could not create the project.')
    } finally {
      setWorkflowBusy(false)
      setIsCreatingProject(false)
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
    try {
      if (!scriptId) {
        const lower = message.toLowerCase()
        if (isTitleRequest(message)) {
          const result = await runWorkflow('titles', draft, { note: message })
          if (result.action === 'titles') {
            await commitDraft({ titles: result.options, awaitingTitleSelection: true, nextSteps: [] })
            await recordWorkflowMessages(message, draft.selectedLogline
              ? 'Here are title directions for the selected idea. Choose one or ask for a different style.'
              : 'Here are title ideas. Choose one or ask for a different style.')
          }
          setInput('')
          return
        }
        if (draft.selectedLogline && /\b(scene|scenes|outline|acts)\b/.test(lower)) {
          await developOutline(message)
          await recordWorkflowMessages(message, 'I created a scene plan from your direction. You can review it below, ask me to change the count or runtime, or create the project when it feels right.')
          setInput('')
          return
        }
        if (draft.selectedLogline && /\b(foundation|protagonist|stakes|story|conflict|motivation)\b/.test(lower)) {
          await developFoundation(message)
          await recordWorkflowMessages(message, 'I shaped the protagonist, goal, opposition, stakes, and themes. Tell me how you would like to develop them or structure the scenes.')
          setInput('')
          return
        }
      }
      const added = await useAiStore.getState().sendChat(
        context, generation, message, !scriptId && (draft.selectedLogline || draft.selectedTitle) ? draft : undefined,
      )
      setInput('')
      if (!scriptId) {
        const nextMessages = [...messages, ...added].slice(-50).map(({ role, content }) => ({ role, content }))
        await commitDraft({
          originalPrompt: draft.originalPrompt || (added.some((item) => item.content === assistantScopeRefusal) ? '' : message),
          messages: nextMessages,
          nextSteps: [],
        })
      }
      if (!added.some((item) => item.role === 'assistant')) throw new Error('The assistant did not return an answer.')
    } catch (requestError) {
      if (requestError instanceof Error && requestError.message === assistantScopeRefusal && !scriptId) {
        setWorkflowError('')
        setChoosingFormat(false)
        setFormatChoice('')
        try {
          await recordWorkflowMessages(message, assistantScopeRefusal)
          setInput('')
        } catch (saveError) {
          setError(saveError instanceof Error ? saveError.message : 'Could not save the conversation.')
        }
        return
      }
      setError(requestError instanceof Error ? requestError.message : 'Could not reach the assistant.')
    } finally {
      setIsSending(false)
    }
  }

  const createSceneFromMessage = async (messageId: string, sceneDraft: SceneDraft, api: AssistantSceneApi) => {
    const result = await api.createScene(sceneDraft)
    setMessages((current) => current.map((item) => item.id === messageId ? { ...item, createdSceneId: result.id } : item))
    try {
      await apiRequest(`/api/chat?id=${encodeURIComponent(messageId)}`, { method: 'PATCH', body: JSON.stringify({ createdSceneId: result.id }) })
    } catch {
      return { ...result, warning: [result.warning, 'The scene was created, but I could not save it to my memory.'].filter(Boolean).join(' ') }
    }
    return result
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void send(input)
  }

  const clear = async () => {
    try {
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
      setInput('')
      setError('')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not clear the chat.')
    }
  }

  const showTitleOptions = draft.titles.length > 0 && (draft.awaitingTitleSelection ?? !draft.selectedTitle)
  const showFoundation = Boolean(draft.protagonist || draft.goal || draft.opposition || draft.stakes || draft.themes.length > 0)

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
        {messages.map((message, messageIndex) => (
          <div key={message.id} className={`assistant-message assistant-${message.role}`}>
            {message.role === 'user'
              ? <p>{message.content}</p>
              : splitAssistantMessage(message.content, messages.slice(0, messageIndex).findLast((item) => item.role === 'user')?.content).map((segment, index) => segment.type === 'text'
                ? <p key={index}>{segment.text.trim()}</p>
                : segment.type === 'suggestion' && sceneApi && isSceneBlockKind(segment.kind)
                  ? <AssistantSceneBlock key={index} kind={segment.kind} text={segment.text} disabled={isSending || workflowBusy || !historyLoaded} activeSceneId={sceneId} createdSceneId={message.createdSceneId} sceneApi={sceneApi} onCreateScene={(sceneDraft) => createSceneFromMessage(message.id, sceneDraft, sceneApi)} />
                  : <Suggestion key={index} kind={segment.kind} text={segment.text} disabled={isSending || workflowBusy || !draftLoaded || !historyLoaded} onUseLogline={onUseLogline} onUseTitle={onUseTitle} onSetSceneAction={sceneId ? onSetSceneAction : undefined} onSelectLogline={scriptId ? undefined : (logline) => void selectLogline(logline)} onSelectTitle={scriptId ? undefined : (title) => void selectTitle(title)} />)}
          </div>
        ))}
        {isSending && <div className="assistant-message assistant-assistant"><p>Thinking…</p></div>}
        {(showTitleOptions || showFoundation || draft.acts.length > 0) && (
          <div className="assistant-message assistant-assistant assistant-development">
            {showTitleOptions && (
              <div className="assistant-options">
                <span>Title suggestions</span>
                {draft.titles.slice(0, 5).map((title) => (
                  <Suggestion key={title} kind="title" text={title} disabled={workflowBusy || isSending} onSelectTitle={(value) => void selectTitle(value)} />
                ))}
              </div>
            )}
            {showFoundation && (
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
          </div>
        )}
          {!isSending && messages.length === 0 && (
            <div className="assistant-empty" aria-label="Suggestions for this page">
              {assistantScreenDetails[screen].starters.map((starter) => (
                <button key={starter} type="button" className="assistant-starter" disabled={workflowBusy || !draftLoaded || !historyLoaded} onClick={() => void send(starter)}>{starter}</button>
              ))}
            </div>
          )}
        <div ref={endRef} />
      </div>
      {error && <p className="project-modal-error" role="alert">{error}</p>}
      {workflowError && <p className="project-modal-error" role="alert">{workflowError}</p>}
      {onCreateProject && (draft.selectedTitle || draft.selectedLogline) && (
        <div className="assistant-create-project">
          {(!draft.selectedTitle || !draft.selectedLogline) && <span>Select a title and logline to create a project.</span>}
          {choosingFormat ? (
            <>
              <label className="assistant-format-choice">
                Which project format would you like to create?
                <FormSelect value={formatChoice} disabled={workflowBusy} onChange={(event) => setFormatChoice(event.target.value)} autoFocus>
                  <option value="">Select a format</option>
                  {projectFormatOptions.map((option) => (
                    <option key={projectFormatValue(option)} value={projectFormatValue(option)}>{option.label}</option>
                  ))}
                </FormSelect>
              </label>
              <button type="button" className="button button-outline" disabled={workflowBusy} onClick={() => { setChoosingFormat(false); setWorkflowError('') }}>Cancel</button>
              <button type="button" className="button button-primary" disabled={isSending || workflowBusy || !formatChoice} onClick={() => void createProject(draft.acts.length > 0)}>
                {isCreatingProject ? 'Creating…' : 'Create project'}
              </button>
            </>
          ) : (
            <button type="button" className="button button-primary" disabled={isSending || workflowBusy || !draftLoaded || !historyLoaded || !draft.selectedTitle || !draft.selectedLogline} onClick={() => { setFormatChoice(''); setWorkflowError(''); setChoosingFormat(true) }}>
              Create project
            </button>
          )}
        </div>
      )}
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
        <button type="submit" className="button button-primary" disabled={isSending || workflowBusy || !draftLoaded || !historyLoaded || !input.trim()} aria-busy={isSending}>{isSending ? 'Thinking…' : 'Send'}</button>
      </form>
    </aside>
  )
}
