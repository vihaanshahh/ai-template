import { sql } from './db'
import type { Conversation, Message } from './types'

const MAX_HISTORY_CHARS = 4000

export async function createConversation(userId: string): Promise<Conversation> {
  const result = await sql`
    INSERT INTO conversations (user_id)
    VALUES (${userId})
    RETURNING *
  `
  return result[0] as Conversation
}

export async function getOrCreateConversation(userId: string, conversationId?: string): Promise<Conversation> {
  if (conversationId) {
    const result = await sql`
      SELECT * FROM conversations
      WHERE id = ${conversationId} AND user_id = ${userId}
      LIMIT 1
    `
    if (result.length > 0) {
      return result[0] as Conversation
    }
  }

  return createConversation(userId)
}

export async function getConversation(conversationId: string, userId: string): Promise<Conversation | null> {
  const result = await sql`
    SELECT * FROM conversations
    WHERE id = ${conversationId} AND user_id = ${userId}
    LIMIT 1
  `
  return result.length > 0 ? (result[0] as Conversation) : null
}

export async function getUserConversations(userId: string, limit: number = 10): Promise<Conversation[]> {
  const result = await sql`
    SELECT * FROM conversations
    WHERE user_id = ${userId}
    ORDER BY updated_at DESC
    LIMIT ${limit}
  `
  return result as Conversation[]
}

export async function saveMessage(
  conversationId: string,
  role: 'user' | 'assistant' | 'system',
  content: string,
  sources?: { title: string; url: string }[],
  steps?: Array<{ type: string; message: string }>
): Promise<Message> {
  const result = await sql`
    INSERT INTO messages (conversation_id, role, content, sources, steps)
    VALUES (
      ${conversationId},
      ${role},
      ${content},
      ${sources ? JSON.stringify(sources) : null},
      ${steps ? JSON.stringify(steps) : null}
    )
    RETURNING *
  `
  
  // Update conversation updated_at
  await sql`
    UPDATE conversations
    SET updated_at = NOW()
    WHERE id = ${conversationId}
  `
  
  return result[0] as Message
}

export async function getMessages(conversationId: string, limit: number = 50): Promise<Message[]> {
  const result = await sql`
    SELECT * FROM messages
    WHERE conversation_id = ${conversationId}
    ORDER BY created_at ASC
    LIMIT ${limit}
  `
  return result.map((m: any) => ({
    ...m,
    sources: m.sources ? JSON.parse(m.sources) : undefined,
    steps: m.steps ? JSON.parse(m.steps) : undefined,
  })) as Message[]
}

export async function getRecentMessages(conversationId: string, count: number = 6): Promise<Message[]> {
  const messages = await getMessages(conversationId, count * 2)
  return messages.slice(-count)
}

export function getHistoryLength(messages: Message[]): number {
  return messages.reduce((acc, m) => acc + (m.content?.length || 0), 0)
}

export function prepareHistoryForAI(messages: Message[], maxChars: number = MAX_HISTORY_CHARS): Message[] {
  let totalChars = 0
  const result: Message[] = []
  
  // Start from the end and work backwards
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    const messageChars = message.content?.length || 0
    
    if (totalChars + messageChars > maxChars && result.length > 0) {
      break
    }
    
    result.unshift(message)
    totalChars += messageChars
  }
  
  return result
}
