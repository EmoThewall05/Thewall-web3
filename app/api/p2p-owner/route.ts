import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { verifyWalletSignature } from '@/lib/verifyWalletSignature'
import { isTransactionId } from '@/lib/p2pTransactionProofs'
import {
  P2P_OWNER_CHALLENGE_ACTION,
  P2P_OWNER_SESSION_COOKIE,
  P2P_OWNER_SESSION_MAX_AGE_SEC,
  isCommunityId,
  issueP2pOwnerChallenge,
  issueP2pOwnerSession,
  normalizeOwnerWallet,
  readP2pOwnerChallenge,
  readP2pOwnerSession,
} from '@/lib/p2pOwnerChallenge'
import {
  assertCommunityOwner,
  consumeP2pOwnerChallengeNonce,
  ownerDecideTransaction,
  ownerGetJoinRequests,
  ownerListPendingTransactions,
  ownerRespondJoinRequest,
  requestBelongsToCommunity,
  transactionBelongsToCommunity,
} from '@/lib/p2pOwnerStore'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const hits = new Map<string, number[]>()
const RATE_LIMIT_MAX_KEYS = 5000

function clientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp
  return (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()
}

function sweepRateLimit(now: number, windowMs: number) {
  Array.from(hits.entries()).forEach(([key, times]) => {
    const fresh = times.filter((t) => now - t < windowMs)
    if (fresh.length === 0) hits.delete(key)
    else hits.set(key, fresh)
  })
}

function rateLimited(ip: string, limit = 20, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now()
  if (hits.size > RATE_LIMIT_MAX_KEYS) sweepRateLimit(now, windowMs)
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

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  }
}

function json(data: unknown, status = 200, sessionToken?: string) {
  const res = NextResponse.json(data, { status })
  res.headers.set('Cache-Control', 'no-store')
  if (sessionToken) {
    res.cookies.set(P2P_OWNER_SESSION_COOKIE, sessionToken, cookieOptions(P2P_OWNER_SESSION_MAX_AGE_SEC))
  }
  return res
}

async function ownerKycVerified(wallet: string): Promise<boolean> {
  const supabase = getSupabaseAdmin()
  const query = supabase.from('p2p_owner_kyc').select('status')
  const { data } = wallet.startsWith('0x')
    ? await query.ilike('wallet_address', wallet).maybeSingle()
    : await query.eq('wallet_address', wallet).maybeSingle()
  return data?.status === 'verified'
}

function readSessionWallet(request: Request): string | null {
  const cookie = request.headers.get('cookie') || ''
  const match = cookie.match(new RegExp(`(?:^|; )${P2P_OWNER_SESSION_COOKIE}=([^;]+)`))
  const session = readP2pOwnerSession(match?.[1] ? decodeURIComponent(match[1]) : null)
  return session?.wallet || null
}

function rpcErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message
  }
  return 'Owner request failed'
}

async function requireOwnerSession(request: Request, body: {
  wallet?: unknown
  communityId?: unknown
}): Promise<{ wallet: string; communityId: string } | NextResponse> {
  const wallet = normalizeOwnerWallet(body.wallet)
  if (!wallet) return json({ error: 'A valid wallet address is required' }, 400)
  if (!isCommunityId(body.communityId)) return json({ error: 'A valid community ID is required' }, 400)
  const communityId = body.communityId.trim()

  const sessionWallet = readSessionWallet(request)
  if (!sessionWallet || sessionWallet !== wallet) {
    return json({ error: 'Wallet signature required' }, 401)
  }

  const isOwner = await assertCommunityOwner(communityId, wallet)
  if (!isOwner) return json({ error: 'Only the community owner can manage this community' }, 403)

  return { wallet, communityId }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const type = body?.type
    const ip = clientIp(request)

    if (type === 'challenge') {
      if (rateLimited(ip, 20)) return json({ error: 'Too many requests' }, 429)
      const wallet = normalizeOwnerWallet(body.wallet)
      if (!wallet) return json({ error: 'A valid wallet address is required' }, 400)
      if (!isCommunityId(body.communityId)) return json({ error: 'A valid community ID is required' }, 400)
      return json(issueP2pOwnerChallenge(wallet, body.communityId.trim()))
    }

    if (type === 'session' || type === 'session_status') {
      if (rateLimited(ip, 30)) return json({ error: 'Too many requests' }, 429)
      const wallet = normalizeOwnerWallet(body.wallet)
      if (!wallet) return json({ error: 'A valid wallet address is required' }, 400)
      if (!isCommunityId(body.communityId)) return json({ error: 'A valid community ID is required' }, 400)
      const communityId = body.communityId.trim()

      if (type === 'session_status') {
        const sessionWallet = readSessionWallet(request)
        if (!sessionWallet || sessionWallet !== wallet) {
          return json({ error: 'Wallet signature required' }, 401)
        }
        const isOwner = await assertCommunityOwner(communityId, wallet)
        if (!isOwner) return json({ error: 'Only the community owner can manage this community' }, 403)
        return json({ ok: true }, 200, issueP2pOwnerSession(wallet))
      }

      const challenge = readP2pOwnerChallenge(body.challengeToken, wallet, communityId)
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
        action: `p2p-owner:${P2P_OWNER_CHALLENGE_ACTION}:${communityId}`,
        expiresAt: challenge.expiresAt,
      })
      if (!consumed) return json({ error: 'Wallet signature required' }, 401)

      const isOwner = await assertCommunityOwner(communityId, wallet)
      if (!isOwner) return json({ error: 'Only the community owner can manage this community' }, 403)

      return json({ ok: true }, 200, issueP2pOwnerSession(wallet))
    }

    if (type === 'join_requests') {
      if (rateLimited(ip, 40)) return json({ error: 'Too many requests' }, 429)
      const auth = await requireOwnerSession(request, body)
      if (auth instanceof NextResponse) return auth
      const requests = await ownerGetJoinRequests(auth.communityId, auth.wallet)
      return json({ requests })
    }

    if (type === 'transactions') {
      if (rateLimited(ip, 60)) return json({ error: 'Too many requests' }, 429)
      const auth = await requireOwnerSession(request, body)
      if (auth instanceof NextResponse) return auth
      const transactions = await ownerListPendingTransactions(auth.communityId)
      return json({ transactions })
    }

    if (type === 'respond_join') {
      if (rateLimited(ip, 20)) return json({ error: 'Too many requests' }, 429)
      const auth = await requireOwnerSession(request, body)
      if (auth instanceof NextResponse) return auth
      if (!isTransactionId(body.requestId)) return json({ error: 'A valid request ID is required' }, 400)
      if (typeof body.approve !== 'boolean') return json({ error: 'approve must be a boolean' }, 400)
      const belongs = await requestBelongsToCommunity(body.requestId.trim(), auth.communityId)
      if (!belongs) return json({ error: 'Join request not found or already resolved' }, 404)
      if (!(await ownerKycVerified(auth.wallet))) return json({ ok: true })
      await ownerRespondJoinRequest({
        requestId: body.requestId.trim(),
        wallet: auth.wallet,
        approve: body.approve,
      })
      return json({ ok: true })
    }

    if (type === 'decide_transaction') {
      if (rateLimited(ip, 20)) return json({ error: 'Too many requests' }, 429)
      const auth = await requireOwnerSession(request, body)
      if (auth instanceof NextResponse) return auth
      if (!isTransactionId(body.transactionId)) return json({ error: 'A valid transaction ID is required' }, 400)
      if (typeof body.approve !== 'boolean') return json({ error: 'approve must be a boolean' }, 400)
      const belongs = await transactionBelongsToCommunity(body.transactionId.trim(), auth.communityId)
      if (!belongs) return json({ error: 'Transaction not found' }, 404)
      if (!(await ownerKycVerified(auth.wallet))) return json({ ok: true })
      await ownerDecideTransaction({
        transactionId: body.transactionId.trim(),
        wallet: auth.wallet,
        approve: body.approve,
      })
      return json({ ok: true })
    }

    return json({ error: 'Unknown owner action' }, 400)
  } catch (error) {
    return json({ error: rpcErrorMessage(error) }, 500)
  }
}
