export interface Conversation {
  id: string
  user_id: string
  created_at: Date
  updated_at: Date
}

export interface Message {
  id: string
  conversation_id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  sources?: { title: string; url: string }[]
  steps?: AgentStep[]
  created_at: Date
}

export interface AgentStep {
  type: 'thinking' | 'searching' | 'reading' | 'summarizing' | 'done' | 'analyzing' | 'extracting'
  message: string
}

export interface UserSession {
  id: string
  session_id: string
  user_id: string | null
  message_count: number
  is_authenticated: boolean
  expires_at: Date
  created_at: Date
  updated_at: Date
}

export interface ConversationSummary {
  id: string
  conversation_id: string
  summary: string
  message_count: number
  created_at: Date
}
