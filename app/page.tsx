"use client"

import { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useUser, SignOutButton } from '@clerk/nextjs'
import { Button } from '@/components/ui/button'
import { ThemeToggle } from '@/components/theme-toggle'
import { Card } from '@/components/ui/card'
import { Loader2, Globe, Search, FileText, CheckCircle } from 'lucide-react'
import { PromptBox } from '@/components/ui/prompt-box'
import type { Model } from '@/lib/ai-config'
import ReactMarkdown from 'react-markdown'
import { getRemainingMessages } from '@/lib/session'

interface AgentStep {
  type: 'thinking' | 'searching' | 'reading' | 'summarizing' | 'done' | 'analyzing' | 'extracting'
  message: string
}

interface Message {
  role: 'user' | 'assistant'
  content: string
  sources?: { title: string; url: string }[]
  steps?: AgentStep[]
}

const DEFAULT_MODEL: Model = {
  id: 'google/gemini-2.0-flash-001',
  name: 'Gemini 2.0 Flash',
  provider: 'Google',
  free: true,
}

export default function ChatPage() {
  const { user, isLoaded } = useUser()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [currentSteps, setCurrentSteps] = useState<AgentStep[]>([])
  const [selectedModel, setSelectedModel] = useState<Model>(DEFAULT_MODEL)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [remainingMessages, setRemainingMessages] = useState<number | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, currentSteps])

  useEffect(() => {
    if (isLoaded && !user) {
      // Allow unauthenticated access, but track message count
      updateRemainingMessages()
    }
  }, [isLoaded, user])

  const updateRemainingMessages = async () => {
    try {
      const response = await fetch('/api/session/remaining')
      if (response.ok) {
        const data = await response.json()
        setRemainingMessages(data.remaining)
      }
    } catch (e) {
      console.error('Failed to get remaining messages:', e)
    }
  }

  const sendMessage = async () => {
    if (!input.trim() || loading) return

    const userMessage = input.trim()
    setInput('')
    setMessages(prev => [...prev, { role: 'user', content: userMessage }])
    setLoading(true)
    setCurrentSteps([])

    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMessage,
          conversationId,
          model: selectedModel.id,
        }),
      })

      const reader = response.body?.getReader()
      const decoder = new TextDecoder()

      if (!reader) throw new Error('No response body')

      let finalResponse = ''
      let sources: { title: string; url: string }[] = []
      let steps: AgentStep[] = []

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        const chunk = decoder.decode(value)
        const lines = chunk.split('\n').filter(line => line.startsWith('data: '))

        for (const line of lines) {
          try {
            const data = JSON.parse(line.slice(6))
            
            if (data.type === 'step') {
              const step: AgentStep = { type: data.step, message: data.message }
              steps.push(step)
              setCurrentSteps([...steps])
            } else if (data.type === 'sources') {
              sources = data.sources
            } else if (data.type === 'response') {
              finalResponse = data.content
              if (data.conversationId) {
                setConversationId(data.conversationId)
              }
            } else if (data.type === 'error') {
              if (data.message.includes('Message limit reached')) {
                router.push('/sign-in')
                return
              }
              finalResponse = `Error: ${data.message}`
            }
          } catch (e) {
            // Not JSON, skip
          }
        }
      }

      setMessages(prev => [...prev, {
        role: 'assistant',
        content: finalResponse,
        sources,
        steps,
      }])
      setCurrentSteps([])
      
      if (!user) {
        await updateRemainingMessages()
      }
    } catch (error: any) {
      setMessages(prev => [...prev, { role: 'assistant', content: `Error: ${error.message}` }])
      setCurrentSteps([])
    } finally {
      setLoading(false)
    }
  }

  const StepIcon = ({ type }: { type: AgentStep['type'] }) => {
    switch (type) {
      case 'thinking': return <div className="h-3 w-3 rounded-full bg-foreground/20" />
      case 'searching': return <Search className="h-3 w-3" />
      case 'reading': return <FileText className="h-3 w-3" />
      case 'summarizing': return <FileText className="h-3 w-3" />
      case 'analyzing': return <Search className="h-3 w-3" />
      case 'extracting': return <FileText className="h-3 w-3" />
      case 'done': return <CheckCircle className="h-3 w-3" />
    }
  }

  const canSendMessage = user ? true : (remainingMessages === null || remainingMessages > 0)

  return (
    <div className="h-screen bg-background flex flex-col overflow-hidden">
      {/* Fixed Header */}
      <nav className="border-b shrink-0">
        <div className="container mx-auto flex h-14 items-center justify-between px-4 max-w-3xl">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-lg font-medium tracking-tight">AI Chat</span>
            </div>
            {!user && remainingMessages !== null && (
              <>
                <div className="h-4 w-px bg-border" />
                <span className="text-sm text-muted-foreground">
                  {remainingMessages} messages left
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-3">
            {user ? (
              <>
                <span className="text-sm text-muted-foreground">{user.emailAddresses[0]?.emailAddress}</span>
                <SignOutButton>
                  <Button variant="ghost" size="sm">Sign Out</Button>
                </SignOutButton>
              </>
            ) : (
              <>
                <Button variant="outline" size="sm" onClick={() => router.push('/sign-in')}>
                  Sign In
                </Button>
                <Button variant="outline" size="sm" onClick={() => router.push('/sign-up')}>
                  Sign Up
                </Button>
              </>
            )}
            <ThemeToggle />
          </div>
        </div>
      </nav>

      {/* Scrollable Messages Area */}
      <main className="flex-1 overflow-hidden flex flex-col">
        <div className="flex-1 overflow-y-auto">
          <div className="container mx-auto px-4 py-4 max-w-3xl space-y-3">
          {messages.length === 0 && (
            <div className="text-center py-20">
              <h2 className="text-2xl font-light mb-2">
                Here to research
              </h2>
              <p className="text-sm text-muted-foreground">
                Ask anything and I'll find the answers
              </p>
              {!user && remainingMessages !== null && (
                <p className="text-xs text-muted-foreground mt-2">
                  {remainingMessages} free messages remaining. Sign in for unlimited messages.
                </p>
              )}
            </div>
          )}

          {messages.map((message, i) => (
            <div
              key={i}
              className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div className={`max-w-[85%]`}>
                {/* Agent steps */}
                {message.role === 'assistant' && message.steps && message.steps.length > 0 && (
                  <div className="mb-1.5 text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                    {message.steps.filter(s => s.type !== 'done').map((step, j) => (
                      <span key={j} className="flex items-center gap-1 opacity-60">
                        <StepIcon type={step.type} />
                        {step.type}
                      </span>
                    ))}
                  </div>
                )}

                <Card className={`p-3 ${
                  message.role === 'user'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted/50 dark:bg-[#303030]'
                }`}>
                  {message.role === 'user' ? (
                    <div className="text-sm whitespace-pre-wrap break-words overflow-hidden">
                      {message.content}
                    </div>
                  ) : (
                    <div className="text-sm prose prose-sm dark:prose-invert max-w-none prose-p:my-2 prose-headings:my-3 prose-headings:mt-4 prose-ul:my-2 prose-li:my-1 prose-strong:text-foreground leading-relaxed">
                      <ReactMarkdown>{message.content}</ReactMarkdown>
                    </div>
                  )}
                </Card>

                {/* Sources */}
                {message.sources && message.sources.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {message.sources.slice(0, 3).map((source, j) => (
                      <a
                        key={j}
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 bg-muted/30 dark:bg-[#404040] px-2 py-0.5 rounded"
                      >
                        <Globe className="h-2.5 w-2.5" />
                        {source.title.substring(0, 25)}...
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Current agent steps (live) */}
          {loading && currentSteps.length > 0 && (
            <div className="flex justify-start">
              <div className="max-w-[85%]">
                <Card className="p-3 bg-muted/50 dark:bg-[#303030]">
                  <div className="space-y-1.5">
                    {currentSteps.map((step, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs text-muted-foreground">
                        {i === currentSteps.length - 1 && step.type !== 'done' ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <CheckCircle className="h-3 w-3 text-orange-500" />
                        )}
                        <span>{step.message}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            </div>
          )}

          {loading && currentSteps.length === 0 && (
            <div className="flex justify-start">
              <Card className="p-3 bg-muted/50 dark:bg-[#303030]">
                <Loader2 className="h-4 w-4 animate-spin" />
              </Card>
            </div>
          )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Fixed Input at Bottom */}
        <div className="shrink-0 border-t bg-background">
          <div className="container mx-auto px-4 py-3 max-w-3xl">
            {!canSendMessage ? (
              <div className="text-center py-4">
                <p className="text-sm text-muted-foreground mb-2">
                  You've reached the message limit. Sign in to continue chatting.
                </p>
                <Button onClick={() => router.push('/sign-in')}>Sign In</Button>
              </div>
            ) : (
              <PromptBox
                value={input}
                onChange={setInput}
                onSubmit={sendMessage}
                disabled={loading}
                selectedModel={selectedModel}
                onModelChange={setSelectedModel}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  )
}
