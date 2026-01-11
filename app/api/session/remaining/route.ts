import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { cookies } from 'next/headers'
import { getRemainingMessages } from '@/lib/session'

export async function GET(request: NextRequest) {
  try {
    const { userId } = await auth()
    const cookieStore = await cookies()
    const sessionId = cookieStore.get('session_id')?.value

    if (!sessionId && !userId) {
      return NextResponse.json({ remaining: 10 })
    }

    const remaining = await getRemainingMessages(sessionId || '', userId || null)
    
    return NextResponse.json({ 
      remaining: remaining === Infinity ? null : remaining 
    })
  } catch (error: any) {
    console.error('[session/remaining] Error:', error)
    return NextResponse.json({ remaining: 10 }, { status: 500 })
  }
}
