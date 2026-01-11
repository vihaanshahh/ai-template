import { NextRequest, NextResponse } from 'next/server'
import * as cheerio from 'cheerio'

interface ScrapeRequest {
  url: string
  wait_for?: string
  extract_selector?: string
  screenshot?: boolean
  include_html?: boolean
  extract_tables?: boolean
}

export async function POST(request: NextRequest) {
  try {
    const body: ScrapeRequest = await request.json()
    const { url, extract_selector, include_html, extract_tables = true } = body

    if (!url) {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 })
    }

    let fullUrl = url
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      fullUrl = 'https://' + url
    }

    try {
      const response = await fetch(fullUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(30000),
      })

      if (!response.ok) {
        return NextResponse.json({
          success: false,
          url: fullUrl,
          error: `HTTP ${response.status}: ${response.statusText}`
        }, { status: response.status })
      }

      const html = await response.text()
      const $ = cheerio.load(html)

      const title = $('title').text() || $('h1').first().text() || ''

      $('script, style, noscript, iframe, svg').remove()

      const text = $('body').text() || ''

      const images: Array<{ src: string; alt: string | null }> = []
      $('img').each((_, el) => {
        const src = $(el).attr('src') || $(el).attr('data-src') || ''
        if (src && src.startsWith('http')) {
          images.push({
            src,
            alt: $(el).attr('alt') || null
          })
        }
      })

      let tables = null
      if (extract_tables) {
        tables = []
        $('table').slice(0, 5).each((_, table) => {
          const headers: string[] = []
          const rows: string[][] = []

          const headerRow = $(table).find('thead tr').first() || $(table).find('tr').first()
          if (headerRow.length) {
            headerRow.find('th, td').each((_, cell) => {
              headers.push($(cell).text().trim().substring(0, 100))
            })
          }

          $(table).find('tbody tr, tr').each((_, row) => {
            if (rows.length >= 20) return false

            const cells: string[] = []
            $(row).find('td, th').each((_, cell) => {
              cells.push($(cell).text().trim().substring(0, 200))
            })
            if (cells.length > 0 && cells.some(c => c.length > 0)) {
              rows.push(cells)
            }
          })

          const totalRows = $(table).find('tbody tr, tr').length

          if (headers.length > 0 || rows.length > 0) {
            tables.push({
              headers,
              rows,
              row_count: totalRows
            })
          }
        })
      }

      let htmlContent = null
      if (include_html) {
        htmlContent = html.substring(0, 50000)
      }

      let extracted = null
      if (extract_selector) {
        const element = $(extract_selector)
        if (element.length) {
          extracted = element.text()
        }
      }

      return NextResponse.json({
        success: true,
        url: fullUrl,
        title: title.trim(),
        text: text ? text.trim().substring(0, 100000) : null,
        images: images.slice(0, 50),
        tables,
        html: htmlContent,
        extracted,
        screenshot_base64: null
      })
    } catch (error: any) {
      return NextResponse.json({
        success: false,
        url: fullUrl,
        error: error.message || 'Scraping failed'
      }, { status: 500 })
    }
  } catch (error: any) {
    return NextResponse.json({
      success: false,
      error: error.message || 'Failed to scrape URL'
    }, { status: 500 })
  }
}
