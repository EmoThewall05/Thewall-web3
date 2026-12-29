import { readVerifiedP2pWallet } from '@/lib/p2pWalletSession'
import { WALLET_SESSION_COOKIE, readWalletSession } from '@/lib/walletTotpCrypto'

if (typeof window !== 'undefined') {
  throw new Error('aiProxyGuard is server-only')
}

export const AI_PROXY_MAX_BODY_BYTES = 32 * 1024

const hits = new Map<string, number[]>()
const RATE_LIMIT_MAX_KEYS = 5000
const WINDOW_MS = 15 * 60 * 1000

function clientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp
  return (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()
}

function readCookie(request: Request, name: string): string | null {
  const cookie = request.headers.get('cookie') || ''
  const match = cookie.match(new RegExp(`(?:^|; )${name}=([^;]+)`))
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

function readAppSessionWallet(request: Request): string | null {
  try {
    return readWalletSession(readCookie(request, WALLET_SESSION_COOKIE))?.wallet || null
  } catch {
    return null
  }
}

export function readAiProxyWallet(request: Request): string | null {
  try {
    const p2pWallet = readVerifiedP2pWallet(request)
    if (p2pWallet) return p2pWallet
  } catch {
    // A malformed P2P cookie is an invalid session, not a hard failure.
  }
  return readAppSessionWallet(request)
}

function sweep(now: number) {
  Array.from(hits.entries()).forEach(([key, times]) => {
    const fresh = times.filter((t) => now - t < WINDOW_MS)
    if (fresh.length === 0) hits.delete(key)
    else hits.set(key, fresh)
  })
}

function rateLimited(key: string, limit: number): boolean {
  const now = Date.now()
  if (hits.size >= RATE_LIMIT_MAX_KEYS) sweep(now)
  const times = (hits.get(key) || []).filter((t) => now - t < WINDOW_MS)
  if (times.length >= limit) {
    hits.set(key, times)
    return true
  }
  if (!hits.has(key) && hits.size >= RATE_LIMIT_MAX_KEYS) return true
  times.push(now)
  hits.set(key, times)
  return false
}

async function readBoundedBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader()
  if (!reader) return ''

  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > AI_PROXY_MAX_BODY_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

export async function readAiProxyJson(request: Request): Promise<
  | { ok: true; wallet: string; body: any }
  | { ok: false; status: number; error: string }
> {
  const wallet = readAiProxyWallet(request)
  if (!wallet) return { ok: false, status: 401, error: 'Wallet signature required' }

  const declared = Number(request.headers.get('content-length') || '0')
  if (Number.isFinite(declared) && declared > AI_PROXY_MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Request body too large' }
  }

  const raw = await readBoundedBody(request)
  if (raw === null) {
    return { ok: false, status: 413, error: 'Request body too large' }
  }

  if (rateLimited(`ai:ip:${clientIp(request)}`, 30) || rateLimited(`ai:wallet:${wallet}`, 20)) {
    return { ok: false, status: 429, error: 'Too many requests' }
  }

  try {
    return { ok: true, wallet, body: raw ? JSON.parse(raw) : {} }
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON' }
  }
}
