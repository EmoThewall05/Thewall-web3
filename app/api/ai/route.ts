export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { readAiProxyJson } from '@/lib/aiProxyGuard'

export async function POST(req: NextRequest) {
  try {
    const parsed = await readAiProxyJson(req)
    if (!parsed.ok) {
      return NextResponse.json({ reply: `🦋 ${parsed.error}`, error: parsed.error }, { status: parsed.status })
    }

    const { message, history } = parsed.body
    const res = await fetch('https://thewall-butterfly.meradivin.workers.dev', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history }),
    })

    const data = await res.json()
    return NextResponse.json({ reply: data.reply })
  } catch (err: any) {
    return NextResponse.json({ reply: `🦋 Error: ${err.message}` })
  }
}
