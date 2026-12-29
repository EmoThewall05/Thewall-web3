import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'

if (typeof window !== 'undefined') {
  throw new Error('emocoinAuth is server-only')
}

export function claimedEmoWallet(bodyOrQuery: { address?: unknown; wallet_address?: unknown; referredAddress?: unknown }): unknown {
  return bodyOrQuery.address ?? bodyOrQuery.wallet_address ?? bodyOrQuery.referredAddress
}

export function requireEmoWalletSession(request: Request, claimed: unknown): string | null {
  return requireVerifiedP2pWallet(request, claimed)
}

const hits = new Map<string, number[]>()
const RATE_LIMIT_MAX_KEYS = 5000

export function clientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp
  return (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()
}

function sweep(now: number, windowMs: number) {
  Array.from(hits.entries()).forEach(([key, times]) => {
    const fresh = times.filter((t) => now - t < windowMs)
    if (fresh.length === 0) hits.delete(key)
    else hits.set(key, fresh)
  })
}

export function rateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now()
  if (hits.size > RATE_LIMIT_MAX_KEYS) sweep(now, windowMs)
  const times = (hits.get(key) || []).filter((t) => now - t < windowMs)
  if (times.length >= limit) {
    hits.set(key, times)
    return true
  }
  if (!hits.has(key) && hits.size >= RATE_LIMIT_MAX_KEYS) return true
  times.push(now)
  hits.set(key, times)
  return false
}
