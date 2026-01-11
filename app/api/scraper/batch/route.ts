import { NextRequest, NextResponse } from 'next/server'
import * as cheerio from 'cheerio'

interface BatchScrapeRequest {
  urls: string[]
  max_concurrent?: number
}

export async function POST(request: NextRequest) {
  try {
    const body: BatchScrapeRequest = await request.json()
    const { urls, max_concurrent = 5 } = body

    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      return NextResponse.json({ error: 'URLs array is required' }, { status: 400 })
    }

    const normalizedUrls = urls.slice(0, 10).map(url => 
      url.startsWith('http') ? url : 'https://' + url
    )

    const semaphore = Math.min(max_concurrent, 5)
    const results: Array<{
      success: boolean
      url: string
      title?: string
      text?: string
      error?: string
    }> = []

    for (let i = 0; i < normalizedUrls.length; i += semaphore) {
      const batch = normalizedUrls.slice(i, i + semaphore)
      
      await Promise.all(batch.map(async (url) => {
        try {
          const response = await fetch(url, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            },
            signal: AbortSignal.timeout(30000),
          })

          if (!response.ok) {
            results.push({
              success: false,
              url,
              error: `HTTP ${response.status}: ${response.statusText}`
            })
            return
          }

          const html = await response.text()
          const $ = cheerio.load(html)

          const title = $('title').text() || $('h1').first().text() || ''
          $('script, style, noscript, iframe, svg').remove()
          const text = $('body').text() || ''

          results.push({
            success: true,
            url,
            title: title.trim(),
            text: text ? text.trim().substring(0, 100000) : ''
          })
        } catch (error: any) {
          results.push({
            success: false,
            url,
            error: error.message || 'Scraping failed'
          })
        }
      }))
    }

    return NextResponse.json({
      success: true,
      results
    })
  } catch (error: any) {
    return NextResponse.json({
      success: false,
      error: error.message || 'Batch scraping failed'
    }, { status: 500 })
  }
}
