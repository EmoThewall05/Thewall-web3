export const runtime = 'nodejs'
export const preferredRegion = 'iad1'
export const dynamic = 'force-dynamic'

import { readAiProxyJson } from '@/lib/aiProxyGuard'

const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'
const RETIRED_GEMINI_MODELS = new Set([
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-2.0-flash-001',
  'gemini-1.5-flash',
  'gemini-1.5-flash-latest',
  'gemini-1.5-pro',
  'gemini-1.5-pro-latest',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-pro',
  'gemini-flash',
])

function resolveGeminiModel(requested?: string) {
  const fallback = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).replace(/^models\//, '').trim() || DEFAULT_GEMINI_MODEL
  const raw = (requested || '').replace(/^models\//, '').trim()
  if (!raw || RETIRED_GEMINI_MODELS.has(raw)) return fallback
  if (!/^gemini-[a-zA-Z0-9._-]+$/.test(raw)) return fallback
  return raw
}

export async function POST(request: Request) {
  try {
    const parsed = await readAiProxyJson(request)
    if (!parsed.ok) {
      return Response.json({ error: parsed.error }, { status: parsed.status })
    }
    const { model, contents, generationConfig } = parsed.body

    if (!contents) {
      return Response.json({ error: 'Missing contents' }, { status: 400 })
    }

    const apiKey = process.env.GEMINI_API_KEY
    if (!apiKey) {
      return Response.json({ error: 'Relay misconfigured: no API key' }, { status: 500 })
    }

    const resolvedModel = resolveGeminiModel(model)
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${resolvedModel}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents,
          ...(generationConfig ? { generationConfig } : {}),
        }),
      }
    )

    const data = await geminiRes.json()

    return Response.json(data, { status: geminiRes.status })
  } catch (err: any) {
    return Response.json({ error: `Relay exception: ${err.message}` }, { status: 500 })
  }
}
