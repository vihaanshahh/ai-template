import { NextRequest } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { cookies } from 'next/headers'
import { FREE_MODEL } from '@/lib/ai-config'
import { getOrCreateConversation, saveMessage, getRecentMessages, prepareHistoryForAI, getHistoryLength } from '@/lib/conversation'
import { summarizeHistory, summarizeContext } from '@/lib/memory'
import { getOrCreateSession, incrementMessageCount, canSendMessage } from '@/lib/session'

const MAX_CONTEXT_CHARS = 8000
const MAX_HISTORY_CHARS = 4000

export async function POST(request: NextRequest) {
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      let isClosed = false
      
      const send = (data: any) => {
        if (isClosed) return
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
        } catch (e) {
          isClosed = true
        }
      }
      
      const closeStream = () => {
        if (!isClosed) {
          isClosed = true
          try {
            controller.close()
          } catch (e) {
            // Already closed
          }
        }
      }

      try {
        const { userId } = await auth()
        const cookieStore = await cookies()
        
        // Get or create session ID for unauthenticated users
        let sessionId = cookieStore.get('session_id')?.value
        if (!sessionId) {
          sessionId = crypto.randomUUID()
          cookieStore.set('session_id', sessionId, { 
            httpOnly: true, 
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 60 * 60 * 24 * 30 // 30 days
          })
        }

        // Check message limits for unauthenticated users
        if (!userId) {
          const canSend = await canSendMessage(sessionId)
          if (!canSend) {
            send({ type: 'error', message: 'Message limit reached. Please sign in to continue.' })
            closeStream()
            return
          }
        }

        const { message, conversationId, model } = await request.json()

        if (!message) {
          send({ type: 'error', message: 'Message is required' })
          closeStream()
          return
        }

        const openRouterKey = process.env.OPENROUTER_API_KEY
        if (!openRouterKey) {
          send({ type: 'error', message: 'API key not configured' })
          closeStream()
          return
        }

        const selectedModel = model || FREE_MODEL

        // Get or create conversation
        const conversation = await getOrCreateConversation(userId || sessionId, conversationId)
        
        // Load recent messages from DB
        const dbMessages = await getRecentMessages(conversation.id, 10)
        const history = dbMessages.map(m => ({ role: m.role, content: m.content }))

        // Save user message
        await saveMessage(conversation.id, 'user', message)

        // Increment message count for unauthenticated users
        if (!userId) {
          await incrementMessageCount(sessionId)
        }

        // Step 1: Let AI decide what action(s) to take
        send({ type: 'step', step: 'thinking', message: 'Planning...' })

        const decision = await decideAction(message, selectedModel, openRouterKey)
        console.log('[ai/chat] Decision:', decision)
        
        // Get base URL from request
        const origin = request.headers.get('origin') || request.nextUrl.origin
        const baseUrl = origin || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
        
        let searchResults: any[] = []
        let searchContext = ''

        // Step 2: Execute decided action(s)
        if (decision.action === 'SCRAPE') {
          if (decision.urls && decision.urls.length > 1) {
            send({ type: 'step', step: 'searching', message: `Visiting ${decision.urls.length} pages in parallel...` })
            const results = await scrapeUrlsParallel(decision.urls, baseUrl)
            searchResults = results.map(r => ({ title: r.title, url: r.url, snippet: '' }))
            searchContext = results.map(r => 
              `## ${r.title}\nURL: ${r.url}\n\n${r.text.substring(0, 3000)}`
            ).join('\n\n---\n\n')
          } else if (decision.url) {
            send({ type: 'step', step: 'searching', message: `Visiting ${decision.url}...` })
            const scraped = await scrapeUrl(decision.url, baseUrl)
            if (scraped) {
              searchResults = [{ title: scraped.title, url: scraped.url, snippet: '' }]
              searchContext = `Website: ${scraped.title}\nURL: ${scraped.url}\n\nContent:\n${scraped.text}`
            }
          }
        } else if (decision.action === 'SEARCH') {
          if (decision.queries && decision.queries.length > 1) {
            send({ type: 'step', step: 'searching', message: `Searching ${decision.queries.length} queries in parallel...` })
            const results = await searchParallel(decision.queries, baseUrl)
            searchResults = results
            send({ type: 'step', step: 'reading', message: `Found ${results.length} sources...` })
            searchContext = results
              .map((r: any, i: number) => `[${i + 1}] ${r.title}\n${r.snippet}\nURL: ${r.url}`)
              .join('\n\n')
          } else {
            const query = decision.query || message
            send({ type: 'step', step: 'searching', message: 'Searching the web...' })
            const results = await performSearch(query, 5, baseUrl)
            
            if (results.length === 0) {
              send({ type: 'step', step: 'searching', message: 'Search blocked, finding alternative sources...' })
              const suggestedUrls = await getSuggestedUrlsFromAI(query, openRouterKey)
              
              if (suggestedUrls.length > 0) {
                send({ type: 'step', step: 'extracting', message: `Checking ${suggestedUrls.length} relevant sites...` })
                const scraped = await scrapeUrlsParallel(suggestedUrls, baseUrl)
                
                searchResults = scraped
                  .filter(s => s.text && s.text.length > 100)
                  .map(s => ({ 
                    title: s.title, 
                    url: s.url, 
                    snippet: s.text.substring(0, 300) 
                  }))
                
                if (searchResults.length > 0) {
                  searchContext = scraped
                    .filter(s => s.text && s.text.length > 100)
                    .map(r => `## ${r.title}\nURL: ${r.url}\n\n${r.text.substring(0, 3000)}`)
                    .join('\n\n---\n\n')
                }
              }
            }
            
            if (results.length > 0) {
              searchResults = results
              send({ type: 'step', step: 'reading', message: `Found ${results.length} sources...` })
              searchContext = results
                .map((r: any, i: number) => `[${i + 1}] ${r.title}\n${r.snippet}\nURL: ${r.url}`)
                .join('\n\n')
            } else if (searchResults.length > 0) {
              send({ type: 'step', step: 'reading', message: `Found ${searchResults.length} alternative sources...` })
            }
          }
        } else if (decision.action === 'SEARCH_AND_SCRAPE') {
          const query = decision.query || message
          send({ type: 'step', step: 'searching', message: 'Searching the web...' })
          const results = await performSearch(query, 5, baseUrl)
          
          if (results.length > 0) {
            searchResults = results
            send({ type: 'step', step: 'extracting', message: `Deep diving ${Math.min(3, results.length)} top results...` })
            
            const urls = results.slice(0, 3).map((r: any) => r.url)
            const scraped = await scrapeUrlsParallel(urls, baseUrl)
            
            searchContext = scraped.map(r => 
              `## ${r.title}\nURL: ${r.url}\n\n${r.text.substring(0, 2500)}`
            ).join('\n\n---\n\n')
          }
        }

        // Summarize if context too long
        if (searchContext.length > MAX_CONTEXT_CHARS) {
          send({ type: 'step', step: 'summarizing', message: 'Summarizing...' })
          searchContext = await summarizeContext(searchContext, message, openRouterKey)
        }

        // Step 3: Process history
        let processedHistory = prepareHistoryForAI(history, MAX_HISTORY_CHARS)
        let historySummary = ''
        
        if (getHistoryLength(processedHistory) > MAX_HISTORY_CHARS) {
          send({ type: 'step', step: 'summarizing', message: 'Condensing chat history...' })
          historySummary = await summarizeHistory(processedHistory.slice(0, -2), openRouterKey)
          processedHistory = processedHistory.slice(-2)
        }

        // Step 4: Generate response
        send({ type: 'step', step: 'thinking', message: 'Writing response...' })

        const response = await generateResponse(message, processedHistory, searchContext, selectedModel, openRouterKey, historySummary)
        
        const steps: Array<{ type: string; message: string }> = []
        if (decision.action !== 'SKIP') {
          steps.push({ type: 'searching', message: 'Gathered information' })
        }
        steps.push({ type: 'done', message: 'Response complete' })

        // Save assistant message
        await saveMessage(
          conversation.id,
          'assistant',
          response,
          searchResults.slice(0, 6).map(r => ({ title: r.title, url: r.url })),
          steps
        )

        if (searchResults.length > 0) {
          send({
            type: 'sources',
            sources: searchResults.slice(0, 6).map(r => ({ title: r.title, url: r.url }))
          })
        }

        send({ type: 'step', step: 'done', message: 'Done' })
        send({ type: 'response', content: response, conversationId: conversation.id })

      } catch (error: any) {
        console.error('[ai/chat] Error:', error)
        send({ type: 'error', message: error.message || 'Unknown error' })
      } finally {
        closeStream()
      }
    }
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  })
}

interface SearchDecision {
  action: 'SEARCH' | 'SCRAPE' | 'SEARCH_AND_SCRAPE' | 'SKIP'
  url?: string
  urls?: string[]
  query?: string
  queries?: string[]
}

async function decideAction(message: string, model: string, apiKey: string): Promise<SearchDecision> {
  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'system',
            content: `You decide what action to take for a user's question. Options:

1. SCRAPE [url] - User mentions a specific website/URL → scrape it
2. SCRAPE_MULTI [url1, url2, ...] - Multiple specific URLs mentioned → scrape all in parallel
3. SEARCH [query] - Need current info, no specific URL → search Google
4. SEARCH_MULTI [query1, query2, ...] - Complex question needs multiple search angles → parallel searches
5. SEARCH_SCRAPE [query] - Need deep info → search then scrape top results
6. SKIP - Can answer from knowledge alone

Reply in EXACT format (one line):
SCRAPE https://example.com
SCRAPE_MULTI ["https://a.com", "https://b.com"]
SEARCH best pizza in nyc
SEARCH_MULTI ["query1", "query2"]
SEARCH_SCRAPE detailed topic research
SKIP`
          },
          {
            role: 'user',
            content: message
          }
        ],
        max_tokens: 150,
        temperature: 0,
      }),
    })

    if (response.ok) {
      const data = await response.json()
      const answer = data.choices?.[0]?.message?.content?.trim() || ''
      
      if (answer.startsWith('SCRAPE_MULTI ')) {
        try {
          const urls = JSON.parse(answer.replace('SCRAPE_MULTI ', ''))
          return { action: 'SCRAPE', urls }
        } catch { }
      } else if (answer.startsWith('SCRAPE ')) {
        const url = answer.replace('SCRAPE ', '').trim()
        return { action: 'SCRAPE', url }
      } else if (answer.startsWith('SEARCH_MULTI ')) {
        try {
          const queries = JSON.parse(answer.replace('SEARCH_MULTI ', ''))
          return { action: 'SEARCH', queries }
        } catch { }
      } else if (answer.startsWith('SEARCH_SCRAPE ')) {
        const query = answer.replace('SEARCH_SCRAPE ', '').trim()
        return { action: 'SEARCH_AND_SCRAPE', query }
      } else if (answer.startsWith('SEARCH ')) {
        const query = answer.replace('SEARCH ', '').trim()
        return { action: 'SEARCH', query }
      }
    }
  } catch (e) {
    console.log('[decideAction] Error:', e)
  }

  return { action: 'SKIP' }
}

async function performSearch(query: string, numResults: number = 5, baseUrl: string): Promise<any[]> {
  try {
    const response = await fetch(`${baseUrl}/api/scraper/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, num_results: numResults }),
    })

    if (response.ok) {
      const data = await response.json()
      return data.results || []
    }
  } catch (e) {
    console.log('[performSearch] Error:', e)
  }
  return []
}

async function searchParallel(queries: string[], baseUrl: string): Promise<any[]> {
  try {
    const response = await fetch(`${baseUrl}/api/scraper/search-parallel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        queries, 
        results_per_query: 3,
        max_concurrent: 5 
      }),
    })

    if (response.ok) {
      const data = await response.json()
      return data.results || []
    }
  } catch (e) {
    console.log('[searchParallel] Error, falling back to sequential:', e)
  }

  const results: any[] = []
  for (const query of queries.slice(0, 3)) {
    const r = await performSearch(query, 3, baseUrl)
    results.push(...r)
  }
  return results
}

async function scrapeUrl(url: string, baseUrl: string): Promise<{ title: string; text: string; url: string } | null> {
  try {
    let fullUrl = url
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      fullUrl = 'https://' + url
    }

    const response = await fetch(`${baseUrl}/api/scraper`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: fullUrl }),
    })

    if (response.ok) {
      const data = await response.json()
      if (data.success) {
        return { title: data.title || url, text: data.text || '', url: fullUrl }
      }
    }
  } catch (e) {
    console.log('[scrapeUrl] Error:', e)
  }
  return null
}

async function getSuggestedUrlsFromAI(query: string, apiKey: string): Promise<string[]> {
  const lowerQuery = query.toLowerCase()
  let fallbackUrls: string[] = []
  
  if (lowerQuery.match(/nfl|football/i)) {
    fallbackUrls = ['https://www.espn.com/nfl', 'https://www.cbssports.com/nfl', 'https://www.nfl.com']
  } else if (lowerQuery.match(/nba|basketball/i)) {
    fallbackUrls = ['https://www.espn.com/nba', 'https://www.nba.com']
  } else if (lowerQuery.match(/mlb|baseball/i)) {
    fallbackUrls = ['https://www.espn.com/mlb', 'https://www.mlb.com']
  } else if (lowerQuery.match(/news|current|today|latest/i)) {
    fallbackUrls = ['https://www.reuters.com', 'https://apnews.com']
  } else if (lowerQuery.match(/tech|ai|software/i)) {
    fallbackUrls = ['https://techcrunch.com', 'https://arstechnica.com']
  } else if (lowerQuery.match(/stock|market|finance/i)) {
    fallbackUrls = ['https://www.reuters.com/markets', 'https://finance.yahoo.com']
  }
  
  if (fallbackUrls.length > 0) {
    return fallbackUrls
  }
  
  try {
    const prompt = `Given this search query: "${query}"

Suggest 2-3 specific, well-known website URLs that would likely have current information about this topic.

Rules:
- Return ONLY URLs, one per line
- Use specific, reliable sources (news sites, official sites, etc.)
- Include the full URL with https://`

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.0-flash-exp:free',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
      }),
    })

    if (!response.ok) {
      return ['https://www.reuters.com', 'https://apnews.com']
    }

    const data = await response.json()
    const content = data.choices?.[0]?.message?.content || ''
    
    const urls = content
      .split('\n')
      .map((line: string) => line.trim())
      .filter((line: string) => line.startsWith('http'))
      .slice(0, 3)
    
    return urls.length > 0 ? urls : ['https://www.reuters.com', 'https://apnews.com']
  } catch (e) {
    return ['https://www.reuters.com', 'https://apnews.com']
  }
}

async function scrapeUrlsParallel(urls: string[], baseUrl: string): Promise<Array<{ title: string; text: string; url: string }>> {
  const normalizedUrls = urls.map(url => 
    url.startsWith('http') ? url : 'https://' + url
  )

  try {
    const response = await fetch(`${baseUrl}/api/scraper/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        urls: normalizedUrls,
        max_concurrent: 5
      }),
    })

    if (response.ok) {
      const data = await response.json()
      return (data.results || [])
        .filter((r: any) => r.success)
        .map((r: any) => ({
          title: r.title || r.url,
          text: r.text || '',
          url: r.url,
        }))
    }
  } catch (e) {
    console.log('[scrapeUrlsParallel] Batch failed, falling back:', e)
  }

  const results: Array<{ title: string; text: string; url: string }> = []
  for (const url of normalizedUrls.slice(0, 3)) {
    const r = await scrapeUrl(url, baseUrl)
    if (r) results.push(r)
  }
  return results
}

async function generateResponse(
  message: string,
  history: any[],
  searchContext: string,
  model: string,
  apiKey: string,
  historySummary?: string
): Promise<string> {
  let systemPrompt = 'You are a helpful AI assistant. Be concise and informative.'
  
  if (historySummary) {
    systemPrompt += `\n\nPrevious conversation summary:\n${historySummary}`
  }
  
  if (searchContext) {
    systemPrompt += `\n\nUse this information to answer:\n${searchContext}`
  }

  const messages = [
    { role: 'system', content: systemPrompt },
    ...(history || []).map((m: any) => ({
      role: m.role,
      content: m.content.substring(0, 1500),
    })),
    { role: 'user', content: message },
  ]

  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: 1000,
        temperature: 0.7,
      }),
    })

    if (response.ok) {
      const data = await response.json()
      const content = data.choices?.[0]?.message?.content
      if (content) return content
    } else {
      const errorData = await response.json().catch(() => ({}))
      console.error('[generateResponse] API error:', errorData)
    }
  } catch (e) {
    console.log('[generateResponse] Error:', e)
  }

  return 'Sorry, I could not generate a response. Please try again.'
}
