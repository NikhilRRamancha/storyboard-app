import { useState, type ReactNode } from 'react'
import { parseDialogueBlock, parseListBlock, parseSceneBlock, type DialogueDraft, type SceneDraft } from '../lib/assistant-blocks'
import type { SuggestionKind } from '../lib/assistant-suggestions'

export type AssistantSceneApi = {
  createScene: (draft: SceneDraft) => Promise<{ id: string; title: string; warning?: string }>
  updateFields: (sceneId: string, patch: Partial<SceneDraft>) => void
  addDialogue: (sceneId: string, cues: DialogueDraft[]) => Promise<void>
  addVoices: (sceneId: string, names: string[]) => Promise<void>
}

export type SceneBlockKind = Extract<SuggestionKind, 'scene' | 'dialogue' | 'shot' | 'location' | 'emotion' | 'props' | 'voices'>
export const sceneBlockKinds: SceneBlockKind[] = ['scene', 'dialogue', 'shot', 'location', 'emotion', 'props', 'voices']
export const isSceneBlockKind = (kind: SuggestionKind): kind is SceneBlockKind => sceneBlockKinds.includes(kind as SceneBlockKind)

type Props = {
  kind: SceneBlockKind
  text: string
  disabled: boolean
  activeSceneId?: string
  createdSceneId?: string | null
  sceneApi: AssistantSceneApi
  onCreateScene: (draft: SceneDraft) => Promise<{ id: string; title: string; warning?: string }>
}

const fieldLabels = { shot: 'shot', location: 'location', emotion: 'emotion' } as const

export function AssistantSceneBlock({ kind, text, disabled, activeSceneId, createdSceneId, sceneApi, onCreateScene }: Props) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(createdSceneId && kind === 'scene' ? 'Scene created' : '')
  const [error, setError] = useState('')

  const run = async (label: string, action: () => Promise<string | void> | string | void) => {
    setBusy(true)
    setError('')
    try {
      const warning = await action()
      setDone(label)
      if (warning) setError(warning)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not apply this suggestion.')
    } finally {
      setBusy(false)
    }
  }

  const button = (label: string, onClick: () => void, blocked = false) => (
    <button type="button" className="assistant-suggestion-link" disabled={disabled || busy || blocked || Boolean(done)} onClick={onClick}>{label}</button>
  )

  let preview: ReactNode = <p>{text}</p>
  let actions: ReactNode = null
  const needsScene = !activeSceneId && kind !== 'scene'

  if (kind === 'scene') {
    const draft = parseSceneBlock(text)
    if (!draft) {
      preview = <><p>{text}</p><p className="project-modal-error" role="alert">This scene was not in a format I can create automatically. Ask me to resend it.</p></>
    } else {
      preview = (
        <div className="assistant-scene-preview">
          <strong>{draft.title}</strong>
          {(draft.act || draft.location || draft.timeOfDay) && <span>{[draft.act, [draft.setting, draft.location].filter(Boolean).join(' '), draft.timeOfDay].filter(Boolean).join(' · ')}</span>}
          {draft.action && <p>{draft.action}</p>}
          <small>{[
            draft.shot && `Shot: ${draft.shot}`,
            draft.emotion && `Emotion: ${draft.emotion}`,
            draft.props?.length && `${draft.props.length} props`,
            draft.voices?.length && `Voices: ${draft.voices.join(', ')}`,
            draft.dialogue?.length && `${draft.dialogue.length} dialogue lines`,
          ].filter(Boolean).join(' · ')}</small>
        </div>
      )
      actions = button('Create scene', () => void run('Scene created', async () => (await onCreateScene(draft)).warning))
    }
  } else if (kind === 'dialogue') {
    const cues = parseDialogueBlock(text)
    preview = cues.length > 0
      ? <div className="assistant-scene-preview">{cues.map((cue, index) => <p key={index}><strong>{cue.speaker}</strong>{cue.delivery ? ` (${cue.delivery})` : ''}: {cue.line}</p>)}</div>
      : <p>{text}</p>
    actions = cues.length > 0 ? button('Add to scene dialogue', () => void run('Dialogue added', () => sceneApi.addDialogue(activeSceneId!, cues)), needsScene) : null
  } else if (kind === 'voices' || kind === 'props') {
    const items = parseListBlock(text)
    preview = <p>{items.join(', ')}</p>
    actions = items.length > 0
      ? kind === 'voices'
        ? button('Add voices to scene', () => void run('Voices added', () => sceneApi.addVoices(activeSceneId!, items)), needsScene)
        : button('Add props to scene', () => void run('Props added', () => sceneApi.updateFields(activeSceneId!, { props: items })), needsScene)
      : null
  } else {
    const value = text.trim()
    actions = button(`Set scene ${fieldLabels[kind]}`, () => void run('Scene updated', () => sceneApi.updateFields(activeSceneId!, { [kind]: value })), needsScene)
  }

  return (
    <div className="assistant-suggestion">
      {preview}
      <div className="assistant-suggestion-actions">
        {actions}
        {needsScene && actions && <span className="assistant-done">Select a scene, or ask me to create one, to use this.</span>}
        {done && <span className="assistant-done" role="status">{done}</span>}
        {error && <span className="project-modal-error" role="alert">{error}</span>}
      </div>
    </div>
  )
}
