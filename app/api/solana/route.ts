export const runtime = 'edge'

import { NextRequest, NextResponse } from 'next/server'

const MAX_BODY_BYTES = 8_192
const RATE_LIMIT = 40
const RATE_WINDOW_MS = 60_000
const ALLOWED_METHODS = new Set(['getLatestBlockhash', 'getBalance', 'getSlot'])
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const COMMITMENTS = new Set(['processed', 'confirmed', 'finalized'])

const hits = new Map<string, number[]>()

function rpcUrls(): string[] {
  const soulKey = process.env.THEWALL_SOUL_KEY?.trim()
  const heliusKey = process.env.HELIUS_API_KEY?.trim()
  return [
    soulKey ? `https://solana-mainnet.g.alchemy.com/v2/${soulKey}` : null,
    heliusKey ? `https://mainnet.helius-rpc.com/?api-key=${heliusKey}` : null,
    'https://api.mainnet-beta.solana.com',
  ].filter(Boolean) as string[]
}

function clientIp(req: NextRequest): string {
  const realIp = req.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp
  return (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()
}

function rateLimited(ip: string): boolean {
  const now = Date.now()
  const recent = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS)
  if (recent.length >= RATE_LIMIT) {
    hits.set(ip, recent)
    return true
  }
  recent.push(now)
  hits.set(ip, recent)
  return false
}

function json(data: unknown, status = 200) {
  const res = NextResponse.json(data, { status })
  res.headers.set('Cache-Control', 'no-store')
  return res
}

async function callRpc(method: string, params: unknown[]) {
  let lastError = 'All RPCs failed'
  for (const url of rpcUrls()) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(5000),
      })
      if (!res.ok) {
        lastError = `HTTP ${res.status}`
        continue
      }
      const data = await res.json()
      if (data?.error) {
        lastError = data.error.message || lastError
        continue
      }
      return data
    } catch (e: any) {
      lastError = e?.message || lastError
    }
  }
  throw new Error(lastError)
}

function sanitizeParams(method: string, params: unknown): unknown[] | null {
  const list = Array.isArray(params) ? params : []
  if (method === 'getSlot') return []
  if (method === 'getBalance') {
    const address = typeof list[0] === 'string' ? list[0] : ''
    if (!SOLANA_ADDRESS.test(address)) return null
    return [address]
  }
  if (method === 'getLatestBlockhash') {
    const commitment = typeof (list[0] as { commitment?: unknown })?.commitment === 'string'
      ? String((list[0] as { commitment: string }).commitment)
      : 'confirmed'
    if (!COMMITMENTS.has(commitment)) return null
    return [{ commitment }]
  }
  return null
}

export async function GET(req: NextRequest) {
  if (rateLimited(clientIp(req))) return json({ status: 'error', message: 'Too many requests' }, 429)

  const address = new URL(req.url).searchParams.get('address')
  if (!address) {
    try {
      await callRpc('getSlot', [])
      return json({ status: 'success', mode: 'health' })
    } catch {
      return json({ status: 'error', message: 'All RPCs failed' }, 500)
    }
  }

  if (!SOLANA_ADDRESS.test(address)) {
    return json({ status: 'error', message: 'Invalid address' }, 400)
  }

  try {
    const data = await callRpc('getBalance', [address])
    const lamports = data?.result?.value ?? 0
    return json({
      status: 'success',
      address,
      solBalance: lamports / 1e9,
      lamports,
    })
  } catch {
    return json({ status: 'error', solBalance: 0, message: 'All RPCs failed' }, 500)
  }
}

export async function POST(req: NextRequest) {
  if (rateLimited(clientIp(req))) {
    return json({ jsonrpc: '2.0', error: { code: 429, message: 'Too many requests' }, id: null }, 429)
  }

  const lengthHeader = req.headers.get('content-length')
  if (lengthHeader && Number(lengthHeader) > MAX_BODY_BYTES) {
    return json({ jsonrpc: '2.0', error: { code: 413, message: 'Request too large' }, id: null }, 413)
  }

  const raw = await req.text()
  if (raw.length > MAX_BODY_BYTES) {
    return json({ jsonrpc: '2.0', error: { code: 413, message: 'Request too large' }, id: null }, 413)
  }

  let body: { jsonrpc?: string; id?: unknown; method?: unknown; params?: unknown }
  try {
    body = raw ? JSON.parse(raw) : {}
  } catch {
    return json({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }, 400)
  }

  const method = typeof body.method === 'string' ? body.method : ''
  if (!ALLOWED_METHODS.has(method)) {
    return json({ jsonrpc: '2.0', error: { code: -32601, message: 'Method not allowed' }, id: body.id ?? null }, 400)
  }

  const params = sanitizeParams(method, body.params)
  if (!params) {
    return json({ jsonrpc: '2.0', error: { code: -32602, message: 'Invalid params' }, id: body.id ?? null }, 400)
  }

  try {
    const data = await callRpc(method, params)
    return json({ jsonrpc: '2.0', id: body.id ?? 1, result: data.result })
  } catch {
    return json({ jsonrpc: '2.0', error: { code: -32000, message: 'RPC failed' }, id: body.id ?? null }, 502)
  }
}
