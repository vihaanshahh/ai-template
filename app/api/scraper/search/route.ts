import { NextRequest, NextResponse } from 'next/server'

interface SearchRequest {
  query: string
  num_results?: number
}

export async function POST(request: NextRequest) {
  try {
    const body: SearchRequest = await request.json()
    const { query, num_results = 10 } = body

    if (!query) {
      return NextResponse.json({ error: 'Query is required' }, { status: 400 })
    }

    const queryEncoded = encodeURIComponent(query)
    const searchUrl = `https://html.duckduckgo.com/html/?q=${queryEncoded}`

    try {
      const response = await fetch(searchUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(30000),
      })

      if (!response.ok) {
        return NextResponse.json({
          success: false,
          query,
          error: `HTTP ${response.status}: ${response.statusText}`
        }, { status: response.status })
      }

      const html = await response.text()
      const results: Array<{ title: string; url: string; snippet: string }> = []

      const resultRegex = /<a class="result__a"[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g
      const snippetRegex = /<a class="result__snippet"[^>]*>([^<]+)<\/a>/g

      let match
      const urlMatches: Array<{ url: string; title: string }> = []
      
      while ((match = resultRegex.exec(html)) !== null && urlMatches.length < num_results + 5) {
        urlMatches.push({
          url: match[1],
          title: match[2].trim()
        })
      }

      const snippetMatches: string[] = []
      while ((match = snippetRegex.exec(html)) !== null && snippetMatches.length < num_results + 5) {
        snippetMatches.push(match[1].trim())
      }

      for (let i = 0; i < Math.min(urlMatches.length, num_results); i++) {
        results.push({
          title: urlMatches[i].title,
          url: urlMatches[i].url,
          snippet: snippetMatches[i] || ''
        })
      }

      return NextResponse.json({
        success: true,
        query,
        results: results.slice(0, num_results)
      })
    } catch (error: any) {
      return NextResponse.json({
        success: false,
        query,
        error: error.message || 'Search failed'
      }, { status: 500 })
    }
  } catch (error: any) {
    return NextResponse.json({
      success: false,
      error: error.message || 'Failed to search'
    }, { status: 500 })
  }
}
