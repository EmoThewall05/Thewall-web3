import { NextResponse } from 'next/server'
import { verifyWalletSignature } from '@/lib/verifyWalletSignature'
import { consumeP2pOwnerChallengeNonce } from '@/lib/p2pOwnerStore'
import {
  P2P_WALLET_CHALLENGE_ACTION,
  P2P_WALLET_SESSION_COOKIE,
  P2P_WALLET_SESSION_MAX_AGE_SEC,
  issueP2pWalletChallenge,
  issueP2pWalletSession,
  normalizeP2pWallet,
  readP2pWalletChallenge,
} from '@/lib/p2pWalletChallenge'
import { readVerifiedP2pWallet } from '@/lib/p2pWalletSession'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const hits = new Map<string, number[]>()
const RATE_LIMIT_MAX_KEYS = 5000

function clientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp
  return (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()
}

function rateLimited(ip: string, limit = 20, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now()
  if (hits.size > RATE_LIMIT_MAX_KEYS) {
    Array.from(hits.entries()).forEach(([key, times]) => {
      const fresh = times.filter((t) => now - t < windowMs)
      if (fresh.length === 0) hits.delete(key)
      else hits.set(key, fresh)
    })
  }
  const times = (hits.get(ip) || []).filter((t) => now - t < windowMs)
  if (times.length >= limit) {
    hits.set(ip, times)
    return true
  }
  if (!hits.has(ip) && hits.size >= RATE_LIMIT_MAX_KEYS) return true
  times.push(now)
  hits.set(ip, times)
  return false
}

function json(data: unknown, status = 200, sessionToken?: string) {
  const res = NextResponse.json(data, { status })
  res.headers.set('Cache-Control', 'no-store')
  if (sessionToken) {
    res.cookies.set(P2P_WALLET_SESSION_COOKIE, sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: P2P_WALLET_SESSION_MAX_AGE_SEC,
    })
  }
  return res
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const type = body?.type
    const ip = clientIp(request)
    const wallet = normalizeP2pWallet(body?.wallet)
    if (!wallet) return json({ error: 'A valid wallet address is required' }, 400)

    if (type === 'challenge') {
      if (rateLimited(ip, 20)) return json({ error: 'Too many requests' }, 429)
      return json(issueP2pWalletChallenge(wallet))
    }

    if (type === 'session_status') {
      if (rateLimited(ip, 40)) return json({ error: 'Too many requests' }, 429)
      const verified = readVerifiedP2pWallet(request)
      if (!verified || verified !== wallet) return json({ error: 'Wallet signature required' }, 401)
      return json({ ok: true }, 200, issueP2pWalletSession(wallet))
    }

    if (type === 'session') {
      if (rateLimited(ip, 12)) return json({ error: 'Too many requests' }, 429)
      const challenge = readP2pWalletChallenge(body.challengeToken, wallet)
      if (!challenge) return json({ error: 'Wallet signature required' }, 401)

      const ok = await verifyWalletSignature({
        wallet,
        message: challenge.message,
        signature: body.signature,
      })
      if (!ok) return json({ error: 'Wallet signature required' }, 401)

      const consumed = await consumeP2pOwnerChallengeNonce({
        nonce: challenge.nonce,
        wallet,
        action: `p2p-wallet:${P2P_WALLET_CHALLENGE_ACTION}`,
        expiresAt: challenge.expiresAt,
      })
      if (!consumed) return json({ error: 'Wallet signature required' }, 401)

      return json({ ok: true }, 200, issueP2pWalletSession(wallet))
    }

    return json({ error: 'Unknown wallet action' }, 400)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Wallet verification failed'
    return json({ error: message }, 500)
  }
}
