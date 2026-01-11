import { sql } from './db'
import type { UserSession } from './types'

const MAX_UNAUTHENTICATED_MESSAGES = 10

export async function getOrCreateSession(sessionId: string, userId?: string | null): Promise<UserSession> {
  const existing = await sql`
    SELECT * FROM user_sessions
    WHERE session_id = ${sessionId}
    LIMIT 1
  `
  
  if (existing.length > 0) {
    const session = existing[0] as UserSession
    // Update user_id if provided and session doesn't have one
    if (userId && !session.user_id) {
      await sql`
        UPDATE user_sessions
        SET user_id = ${userId}, is_authenticated = true
        WHERE session_id = ${sessionId}
      `
      return { ...session, user_id: userId, is_authenticated: true } as UserSession
    }
    return session
  }
  
  // Create new session
  const result = await sql`
    INSERT INTO user_sessions (session_id, user_id, is_authenticated)
    VALUES (${sessionId}, ${userId || null}, ${!!userId})
    RETURNING *
  `
  return result[0] as UserSession
}

export async function incrementMessageCount(sessionId: string): Promise<UserSession> {
  const result = await sql`
    UPDATE user_sessions
    SET message_count = message_count + 1, updated_at = NOW()
    WHERE session_id = ${sessionId}
    RETURNING *
  `
  return result[0] as UserSession
}

export async function getMessageCount(sessionId: string): Promise<number> {
  const result = await sql`
    SELECT message_count FROM user_sessions
    WHERE session_id = ${sessionId}
    LIMIT 1
  `
  return result.length > 0 ? (result[0] as { message_count: number }).message_count : 0
}

export async function canSendMessage(sessionId: string, userId?: string | null): Promise<boolean> {
  if (userId) {
    // Authenticated users have unlimited messages
    return true
  }
  
  const session = await getOrCreateSession(sessionId)
  return session.message_count < MAX_UNAUTHENTICATED_MESSAGES
}

export async function getRemainingMessages(sessionId: string, userId?: string | null): Promise<number> {
  if (userId) {
    // Authenticated users have unlimited messages
    return Infinity
  }
  
  if (!sessionId) {
    return MAX_UNAUTHENTICATED_MESSAGES
  }
  
  const session = await getOrCreateSession(sessionId)
  return Math.max(0, MAX_UNAUTHENTICATED_MESSAGES - session.message_count)
}
