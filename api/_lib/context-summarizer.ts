import { v4 as uuidv4 } from 'crypto'
import { eq } from 'drizzle-orm'
import { getDatabase } from './db.js'
import { chatContextSnapshots, chatMessagesExtended } from './schema.js'

export interface ProjectContext {
  title: string
  logline: string
  genre?: string
  characters?: Record<string, { name: string; role: string }>
  scenes?: Array<{ id: string; title: string }>
}

interface ConversationMessage {
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
}

/**
 * Summarizes a conversation history using the LLM
 * This is used to compress long conversations while preserving key context
 */
export async function summarizeConversation(
  messages: ConversationMessage[],
  chatCompletionFn: (prompt: string) => Promise<string>,
): Promise<string> {
  if (messages.length === 0) return ''

  const conversationText = messages
    .map((msg) => `${msg.role.toUpperCase()}: ${msg.content}`)
    .join('\n\n')

  const prompt = `Summarize this screenplay development conversation concisely, preserving key decisions, character details, scene ideas, and plot points. Keep it to 500 words max:

${conversationText}

Summary:
`

  try {
    return await chatCompletionFn(prompt)
  } catch (error) {
    console.error('Failed to summarize conversation:', error)
    return conversationText.substring(0, 1000) // Fallback to truncation
  }
}

/**
 * Creates a snapshot of the conversation context
 * This helps maintain coherence across long chat sessions
 */
export async function createContextSnapshot(
  chatSessionId: string,
  messages: ConversationMessage[],
  projectContext: ProjectContext,
  summarizeFn: (messages: ConversationMessage[]) => Promise<string>,
): Promise<string> {
  try {
    const summarizedHistory = await summarizeFn(messages)

    const db = getDatabase()
    const snapshotId = uuidv4()

    await db.insert(chatContextSnapshots).values({
      id: snapshotId,
      chatSessionId,
      snapshotAt: new Date(),
      projectContext,
      summarizedHistory,
    })

    return snapshotId
  } catch (error) {
    console.error('Failed to create context snapshot:', error)
    throw error
  }
}

/**
 * Retrieves the most recent context snapshot for a chat session
 * Returns the compressed history to inject into the context window
 */
export async function getLatestContextSnapshot(chatSessionId: string): Promise<{ history: string; context: ProjectContext } | null> {
  try {
    const db = getDatabase()
    const snapshot = await db.query.chatContextSnapshots.findFirst({
      where: eq(chatContextSnapshots.chatSessionId, chatSessionId),
      orderBy: (table) => table.createdAt,
      limit: 1,
    })

    if (!snapshot) return null

    return {
      history: snapshot.summarizedHistory,
      context: snapshot.projectContext as ProjectContext,
    }
  } catch (error) {
    console.error('Failed to get context snapshot:', error)
    return null
  }
}

/**
 * Builds context injection prompt for the LLM
 * This is prepended to new user messages to maintain conversation coherence
 */
export function buildContextInjection(snapshot: { history: string; context: ProjectContext }): string {
  const { history, context } = snapshot

  return `# Previous Conversation Summary
${history}

# Current Project Context
- Title: ${context.title}
- Logline: ${context.logline}
${context.genre ? `- Genre: ${context.genre}` : ''}
${context.characters ? `- Key Characters: ${Object.values(context.characters).map((c) => c.name).join(', ')}` : ''}

---

`
}

/**
 * Checks if a conversation needs summarization
 * Typically done every 15-20 messages to manage context window
 */
export function shouldCreateSnapshot(messageCount: number, lastSnapshotMessageCount?: number): boolean {
  const SNAPSHOT_INTERVAL = 15
  const baselineCount = lastSnapshotMessageCount ?? 0
  return messageCount - baselineCount >= SNAPSHOT_INTERVAL
}

/**
 * Retrieves recent message history for a chat session
 * Used to build context for new requests
 */
export async function getRecentChatHistory(
  chatSessionId: string,
  limit: number = 20,
): Promise<Array<{ role: 'user' | 'assistant'; content: string; createdAt: Date }>> {
  try {
    const db = getDatabase()
    const messages = await db.query.chatMessagesExtended.findMany({
      where: eq(chatMessagesExtended.chatSessionId, chatSessionId),
      orderBy: (table) => table.createdAt,
      limit,
    })

    return messages.map((msg) => ({
      role: msg.role as 'user' | 'assistant',
      content: msg.content,
      createdAt: msg.createdAt,
    }))
  } catch (error) {
    console.error('Failed to get chat history:', error)
    return []
  }
}

/**
 * Stores a message in the extended chat history with metadata
 */
export async function storeChatMessage(
  chatSessionId: string,
  role: 'user' | 'assistant',
  content: string,
  metadata?: {
    intent?: string
    suggestions?: string[]
    generatedEntityIds?: string[]
    intentConfidence?: number
  },
  tokens?: number,
): Promise<string> {
  try {
    const db = getDatabase()
    const messageId = uuidv4()

    await db.insert(chatMessagesExtended).values({
      id: messageId,
      chatSessionId,
      role,
      content,
      tokens,
      metadata: metadata ?? {},
    })

    return messageId
  } catch (error) {
    console.error('Failed to store chat message:', error)
    throw error
  }
}
