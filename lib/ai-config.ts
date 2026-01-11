export const FREE_MODEL = 'google/gemini-2.0-flash-001'

export interface Model {
  id: string
  name: string
  provider: string
  free?: boolean
}

export const MODELS: Model[] = [
  { id: 'google/gemini-2.0-flash-001', name: 'Gemini 2.0 Flash', provider: 'Google', free: true },
  { id: 'openai/gpt-5.1', name: 'GPT-5.1', provider: 'OpenAI' },
  { id: 'amazon/nova-premier-v1', name: 'Nova Premier', provider: 'Amazon' },
  { id: 'anthropic/claude-haiku-4.5', name: 'Claude Haiku 4.5', provider: 'Anthropic' },
]
