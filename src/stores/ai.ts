import { create } from 'zustand'
import { apiRequest } from '../lib/api'
import type { CharacterRecord, SceneRecord, ScriptRecord } from '../types/script'
import type { AssistantScreen } from '../../shared/assistant-context'

export type ChatMessage = { id: string; role: 'user' | 'assistant'; content: string; createdSceneId?: string | null }
export type AiContext = {
  screen: AssistantScreen
  projectId: string
  episodeId: string
  project: ScriptRecord | null
  characters: CharacterRecord[]
  scene: SceneRecord | null
}

type Conversation = { messages: ChatMessage[]; input: string; isSending: boolean }
const emptyConversation: Conversation = { messages: [], input: '', isSending: false }

type AiState = {
  context: AiContext | null
  conversations: Record<string, Conversation>
  generation: number
  setContext: (context: AiContext | null) => void
  setMessages: (scope: string, generation: number, update: ChatMessage[] | ((messages: ChatMessage[]) => ChatMessage[])) => void
  setInput: (scope: string, generation: number, input: string) => void
  setSending: (scope: string, generation: number, isSending: boolean) => void
  sendChat: (context: AiContext, generation: number, message: string, draft?: object) => Promise<ChatMessage[]>
  reset: () => void
}

export const aiScope = (projectId: string) => projectId || 'workspace'
export const getConversation = (state: AiState, scope: string) => state.conversations[scope] ?? emptyConversation

export const useAiStore = create<AiState>((set, get) => ({
  context: null,
  conversations: {},
  generation: 0,
  setContext: (context) => set((state) => {
    if (!context) return { context: null }
    const scope = aiScope(context.projectId)
    return {
      context,
      conversations: state.conversations[scope]
        ? state.conversations
        : { ...state.conversations, [scope]: { messages: [], input: '', isSending: false } },
    }
  }),
  setMessages: (scope, generation, update) => set((state) => {
    const conversation = state.conversations[scope]
    if (!conversation || state.generation !== generation) return state
    const messages = typeof update === 'function' ? update(conversation.messages) : update
    return { conversations: { ...state.conversations, [scope]: { ...conversation, messages } } }
  }),
  setInput: (scope, generation, input) => set((state) => {
    const conversation = state.conversations[scope]
    if (!conversation || state.generation !== generation) return state
    return { conversations: { ...state.conversations, [scope]: { ...conversation, input } } }
  }),
  setSending: (scope, generation, isSending) => set((state) => {
    const conversation = state.conversations[scope]
    if (!conversation || state.generation !== generation) return state
    return { conversations: { ...state.conversations, [scope]: { ...conversation, isSending } } }
  }),
  sendChat: async (context, generation, message, draft) => {
    const scope = aiScope(context.projectId)
    const state = get()
    if (state.generation !== generation || !state.conversations[scope]) throw new Error('The assistant workspace is no longer available.')
    const { project, scene } = context
    const added = await apiRequest<ChatMessage[]>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        message,
        ...(context.projectId ? { scriptId: context.projectId } : {
          history: state.conversations[scope].messages.slice(-10).map(({ role, content }) => ({ role, content })),
        }),
        ...(context.episodeId ? { episodeId: context.episodeId } : {}),
        ...(scene ? { sceneId: scene.id } : {}),
        screen: context.screen,
        ...(draft ? { draft } : {}),
        ...(project ? {
          liveContext: {
            title: project.title.slice(0, 200),
            logline: project.logline.slice(0, 10000),
            ...(scene ? {
              scene: {
                id: scene.id,
                title: scene.title.slice(0, 200),
                location: scene.location.slice(0, 500),
                locationDescription: scene.locationDescription.slice(0, 1000),
                action: scene.action.slice(0, 1500),
                emotion: scene.emotion.slice(0, 300),
                shot: scene.shot.slice(0, 500),
                props: scene.props.slice(0, 30).map((prop) => prop.slice(0, 200)),
                ...(project.aiVideo ? {
                  camera: scene.camera ?? '',
                  visualBlueprint: scene.visualBlueprint ?? {},
                } : {}),
                dialogue: scene.dialogueCues.slice(0, 40).map((cue) => ({
                  speaker: cue.speaker.slice(0, 120),
                  line: cue.line.slice(0, 200),
                  delivery: cue.delivery.slice(0, 200),
                  extension: (cue.extension ?? '').slice(0, 100),
                })),
              },
            } : {}),
          },
        } : {}),
      }),
    })
    if (get().generation !== generation) throw new Error('The assistant workspace is no longer available.')
    get().setMessages(scope, generation, (messages) => [...messages, ...added])
    return added
  },
  reset: () => set((state) => ({ context: null, conversations: {}, generation: state.generation + 1 })),
}))
