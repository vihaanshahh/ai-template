import { NextRequest, NextResponse } from 'next/server'

interface ParallelSearchRequest {
  queries: string[]
  results_per_query?: number
  max_concurrent?: number
}

export async function POST(request: NextRequest) {
  try {
    const body: ParallelSearchRequest = await request.json()
    const { queries, results_per_query = 3, max_concurrent = 5 } = body

    if (!queries || !Array.isArray(queries) || queries.length === 0) {
      return NextResponse.json({ error: 'Queries array is required' }, { status: 400 })
    }

    const limitedQueries = queries.slice(0, 10)
    const semaphore = Math.min(max_concurrent, 5)
    const allResults: Array<{ title: string; url: string; snippet: string }> = []
    const seenUrls = new Set<string>()

    for (let i = 0; i < limitedQueries.length; i += semaphore) {
      const batch = limitedQueries.slice(i, i + semaphore)
      
      await Promise.all(batch.map(async (query) => {
        try {
          const queryEncoded = encodeURIComponent(query)
          const searchUrl = `https://html.duckduckgo.com/html/?q=${queryEncoded}`

          const response = await fetch(searchUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            },
            signal: AbortSignal.timeout(30000),
          })

          if (!response.ok) {
            return
          }

          const html = await response.text()
          const results: Array<{ title: string; url: string; snippet: string }> = []

          const resultRegex = /<a class="result__a"[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g
          const snippetRegex = /<a class="result__snippet"[^>]*>([^<]+)<\/a>/g

          let match
          const urlMatches: Array<{ url: string; title: string }> = []
          
          while ((match = resultRegex.exec(html)) !== null && urlMatches.length < results_per_query + 2) {
            urlMatches.push({
              url: match[1],
              title: match[2].trim()
            })
          }

          const snippetMatches: string[] = []
          while ((match = snippetRegex.exec(html)) !== null && snippetMatches.length < results_per_query + 2) {
            snippetMatches.push(match[1].trim())
          }

          for (let i = 0; i < Math.min(urlMatches.length, results_per_query); i++) {
            const result = {
              title: urlMatches[i].title,
              url: urlMatches[i].url,
              snippet: snippetMatches[i] || ''
            }
            
            if (!seenUrls.has(result.url)) {
              seenUrls.add(result.url)
              allResults.push(result)
            }
          }
        } catch (error: any) {
          console.error(`Search failed for query "${query}":`, error)
        }
      }))
    }

    return NextResponse.json({
      success: true,
      queries: limitedQueries,
      results: allResults,
      num_queries: limitedQueries.length,
      num_results: allResults.length
    })
  } catch (error: any) {
    return NextResponse.json({
      success: false,
      error: error.message || 'Parallel search failed'
    }, { status: 500 })
  }
}
