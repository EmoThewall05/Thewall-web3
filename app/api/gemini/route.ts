export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { readAiProxyJson } from '@/lib/aiProxyGuard'

const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'

function chatMessages(message: unknown, history: unknown) {
  const turns = Array.isArray(history) ? history : []
  return [
    { role: 'system', content: 'You are Emowall AI 🦋, the professional guardian of TheWall Wallet. Your tone is futuristic and concise. You support BTC, ETH, SOL, MON, ARB. End every response with 🦋.' },
    ...turns.map((h: any) => ({
      role: h.role === 'user' ? 'user' : 'assistant',
      content: h.content || h.text || '',
    })),
    { role: 'user', content: typeof message === 'string' ? message : '' },
  ]
}

async function replyFromGemini(message: unknown, history: unknown): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) return null
  const model = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).replace(/^models\//, '').trim() || DEFAULT_GEMINI_MODEL
  const messages = chatMessages(message, history)
  const contents = messages
    .filter((item) => item.role !== 'system')
    .map((item) => ({
      role: item.role === 'user' ? 'user' : 'model',
      parts: [{ text: item.content }],
    }))

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents,
        systemInstruction: { parts: [{ text: messages[0].content }] },
      }),
    }
  )
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    console.error('Gemini API error:', res.status, data?.error?.message || 'unknown')
    return null
  }
  return data?.candidates?.[0]?.content?.parts?.[0]?.text || null
}

async function replyFromCloudflare(message: unknown, history: unknown): Promise<string | null> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
  const apiToken = process.env.CLOUDFLARE_API_TOKEN
  if (!accountId || !apiToken) return null

  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/meta/llama-3.1-8b-instruct`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ messages: chatMessages(message, history) }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    console.error('Cloudflare AI error:', res.status)
    return null
  }
  return data?.result?.response || null
}

export async function POST(req: NextRequest) {
  try {
    const parsed = await readAiProxyJson(req)
    if (!parsed.ok) {
      return NextResponse.json({ reply: `🦋 ${parsed.error}`, error: parsed.error }, { status: parsed.status })
    }

    const { message, history } = parsed.body
    if (process.env.GEMINI_API_KEY?.trim()) {
      const geminiReply = await replyFromGemini(message, history)
      if (geminiReply) return NextResponse.json({ reply: geminiReply })
    }

    const cloudflareReply = await replyFromCloudflare(message, history)
    if (cloudflareReply) return NextResponse.json({ reply: cloudflareReply })

    if (!process.env.GEMINI_API_KEY?.trim() && (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.CLOUDFLARE_API_TOKEN)) {
      return NextResponse.json({ reply: '🦋 Missing Gemini or Cloudflare config' }, { status: 503 })
    }

    return NextResponse.json({ reply: '🦋 AI service is temporarily unavailable. Please try again.' }, { status: 502 })
  } catch (err: any) {
    return NextResponse.json({ reply: `🦋 Error: ${err.message}` }, { status: 500 })
  }
}
