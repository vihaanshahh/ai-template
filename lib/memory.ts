import { sql } from './db'
import { FREE_MODEL } from './ai-config'
import type { ConversationSummary } from './types'

const MAX_CONTEXT_CHARS = 8000

export async function summarizeHistory(
  messages: Array<{ role: string; content: string }>,
  apiKey: string
): Promise<string> {
  if (messages.length === 0) return ''
  
  try {
    const historyText = messages
      .map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n\n')

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: FREE_MODEL,
        messages: [
          {
            role: 'system',
            content: 'Summarize this conversation into key points. Be concise.'
          },
          {
            role: 'user',
            content: historyText.substring(0, 6000)
          }
        ],
        max_tokens: 400,
        temperature: 0.3,
      }),
    })

    if (response.ok) {
      const data = await response.json()
      return data.choices?.[0]?.message?.content || ''
    }
  } catch (e) {
    console.log('[summarizeHistory] Error:', e)
  }
  return ''
}

export async function summarizeContext(
  context: string,
  query: string,
  apiKey: string
): Promise<string> {
  if (context.length <= MAX_CONTEXT_CHARS) return context
  
  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: FREE_MODEL,
        messages: [
          {
            role: 'system',
            content: 'Extract and summarize key facts relevant to the query. Be concise and factual.'
          },
          {
            role: 'user',
            content: `Query: ${query}\n\nResults:\n${context.substring(0, 6000)}`
          }
        ],
        max_tokens: 600,
        temperature: 0.3,
      }),
    })

    if (response.ok) {
      const data = await response.json()
      return data.choices?.[0]?.message?.content || context.substring(0, 2000)
    }
  } catch (e) {
    console.log('[summarizeContext] Error:', e)
  }
  return context.substring(0, 2000)
}

export async function saveConversationSummary(
  conversationId: string,
  summary: string,
  messageCount: number
): Promise<ConversationSummary> {
  const result = await sql`
    INSERT INTO conversation_summaries (conversation_id, summary, message_count)
    VALUES (${conversationId}, ${summary}, ${messageCount})
    RETURNING *
  `
  return result[0] as ConversationSummary
}

export async function getConversationSummary(conversationId: string): Promise<ConversationSummary | null> {
  const result = await sql`
    SELECT * FROM conversation_summaries
    WHERE conversation_id = ${conversationId}
    ORDER BY created_at DESC
    LIMIT 1
  `
  return result.length > 0 ? (result[0] as ConversationSummary) : null
}
