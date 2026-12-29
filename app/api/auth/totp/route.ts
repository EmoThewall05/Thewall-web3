import { NextResponse } from 'next/server'
import QRCode from 'qrcode'
import {
  WALLET_SESSION_COOKIE,
  WALLET_SESSION_MAX_AGE_SEC,
  issueChallenge,
  issueWalletSession,
  normalizeWalletAddress,
  readChallenge,
  readWalletSession,
} from '@/lib/walletTotpCrypto'
import { verifyWalletSignature } from '@/lib/verifyWalletSignature'
import {
  confirmWalletTotp,
  consumeChallengeNonce,
  getWalletTotp,
  isMissingTotpTableError,
  readStoredTotpSecret,
  upsertPendingWalletTotp,
} from '@/lib/walletTotpStore'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const emailOtps = new Map<string, { otp: string; expires: number }>()
const verifyHits = new Map<string, number[]>()
const RATE_LIMIT_MAX_KEYS = 5000

function clientIp(request: Request): string {
  // Vercel overwrites x-forwarded-for / x-real-ip with the connecting client address.
  const realIp = request.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp
  return (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()
}

function sweepRateLimit(now: number, windowMs: number) {
  Array.from(verifyHits.entries()).forEach(([key, hits]) => {
    const fresh = hits.filter((t) => now - t < windowMs)
    if (fresh.length === 0) verifyHits.delete(key)
    else verifyHits.set(key, fresh)
  })
}

function rateLimited(ip: string, limit = 12, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now()
  if (verifyHits.size > RATE_LIMIT_MAX_KEYS) sweepRateLimit(now, windowMs)
  const hits = (verifyHits.get(ip) || []).filter((t) => now - t < windowMs)
  if (hits.length >= limit) {
    verifyHits.set(ip, hits)
    return true
  }
  if (!verifyHits.has(ip) && verifyHits.size >= RATE_LIMIT_MAX_KEYS) return true
  hits.push(now)
  verifyHits.set(ip, hits)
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

function json(data: unknown, status = 200, sessionToken?: string | null) {
  const res = NextResponse.json(data, { status })
  res.headers.set('Cache-Control', 'no-store')
  if (sessionToken) {
    res.cookies.set(WALLET_SESSION_COOKIE, sessionToken, cookieOptions(WALLET_SESSION_MAX_AGE_SEC))
  } else if (sessionToken === null) {
    res.cookies.set(WALLET_SESSION_COOKIE, '', cookieOptions(0))
  }
  return res
}

function readSessionWallet(request: Request): string | null {
  const cookie = request.headers.get('cookie') || ''
  const match = cookie.match(new RegExp(`(?:^|; )${WALLET_SESSION_COOKIE}=([^;]+)`))
  const session = readWalletSession(match?.[1] ? decodeURIComponent(match[1]) : null)
  return session?.wallet || null
}

async function requireWalletSession(request: Request, body: {
  wallet?: unknown
  signature?: unknown
  challengeToken?: unknown
  action: string
}): Promise<{ wallet: string; sessionToken: string } | NextResponse> {
  const wallet = normalizeWalletAddress(body.wallet)
  if (!wallet) return json({ error: 'A valid wallet address is required' }, 400)

  const sessionWallet = readSessionWallet(request)
  if (sessionWallet && sessionWallet === wallet) {
    return { wallet, sessionToken: issueWalletSession(wallet) }
  }

  const challenge = readChallenge(body.challengeToken, wallet, body.action)
  if (!challenge) return json({ error: 'Wallet signature required' }, 401)

  const ok = await verifyWalletSignature({
    wallet,
    message: challenge.message,
    signature: body.signature,
  })
  if (!ok) return json({ error: 'Wallet signature required' }, 401)

  const consumed = await consumeChallengeNonce({
    nonce: challenge.nonce,
    wallet,
    action: challenge.action,
    expiresAt: challenge.expiresAt,
  })
  if (!consumed) return json({ error: 'Wallet signature required' }, 401)

  return { wallet, sessionToken: issueWalletSession(wallet) }
}

async function verifyTotpToken(secret: string, token: string): Promise<boolean> {
  const { authenticator } = await import('otplib')
  authenticator.options = { window: 1 }
  return authenticator.verify({ token, secret })
}

export async function GET() {
  return json({
    error: 'Authenticator enrollment requires a verified wallet session',
    enrollment: 'auth_required',
  }, 401)
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const type = body?.type
    const ip = clientIp(request)

    if (type === 'logout') {
      return json({ ok: true }, 200, null)
    }

    if (type === 'challenge') {
      if (rateLimited(ip, 20)) return json({ error: 'Too many requests' }, 429)
      const wallet = normalizeWalletAddress(body.wallet)
      const action = typeof body.action === 'string' ? body.action : 'enroll'
      if (!wallet) return json({ error: 'A valid wallet address is required' }, 400)
      if (!['enroll', 'confirm', 'session'].includes(action)) {
        return json({ error: 'Unknown challenge action' }, 400)
      }
      return json(issueChallenge(wallet, action))
    }

    if (type === 'enroll') {
      if (rateLimited(ip, 8)) return json({ error: 'Too many requests' }, 429)
      const auth = await requireWalletSession(request, { ...body, action: 'enroll' })
      if (auth instanceof NextResponse) return auth

      const { authenticator } = await import('otplib')
      const secret = authenticator.generateSecret()
      await upsertPendingWalletTotp(auth.wallet, secret)

      const label = `${auth.wallet.slice(0, 6)}…${auth.wallet.slice(-4)}`
      const otpauth = authenticator.keyuri(label, 'TheWall Web3', secret)
      const qrImage = await QRCode.toDataURL(otpauth, {
        width: 160,
        margin: 2,
        color: { dark: '#00e5ff', light: '#060c1a' },
      })
      return json({
        enrolled: false,
        qrImage,
        instructions: 'Scan with Google Authenticator, then confirm with a 6-digit code',
      }, 200, auth.sessionToken)
    }

    if (type === 'confirm') {
      if (rateLimited(ip)) return json({ error: 'Too many requests' }, 429)
      const token = typeof body.token === 'string' ? body.token.trim() : ''
      if (!/^\d{6}$/.test(token)) return json({ valid: false, error: 'Invalid token' }, 400)

      const auth = await requireWalletSession(request, { ...body, action: 'confirm' })
      if (auth instanceof NextResponse) return auth

      const row = await getWalletTotp(auth.wallet)
      if (!row?.pending_ciphertext) return json({ valid: false, error: 'No pending authenticator enrollment' }, 400)
      const secret = readStoredTotpSecret(row.pending_ciphertext)
      const valid = await verifyTotpToken(secret, token)
      if (!valid) return json({ valid: false, error: 'Invalid authenticator code' }, 401)
      const promoted = await confirmWalletTotp(auth.wallet, row.pending_ciphertext)
      if (!promoted) return json({ valid: false, error: 'Enrollment changed, try again' }, 409)
      return json({ valid: true, enrolled: true }, 200, auth.sessionToken)
    }

    if (type === 'status') {
      if (rateLimited(ip, 20)) return json({ error: 'Too many requests' }, 429)
      const auth = await requireWalletSession(request, { ...body, action: 'session' })
      if (auth instanceof NextResponse) return auth
      const row = await getWalletTotp(auth.wallet)
      return json({
        enrolled: Boolean(row?.confirmed_at && row.secret_ciphertext),
        pending: Boolean(row?.pending_ciphertext),
      }, 200, auth.sessionToken)
    }

    if (type === 'totp') {
      if (rateLimited(ip)) return json({ valid: false, error: 'Too many requests' }, 429)
      const token = typeof body.token === 'string' ? body.token.trim() : ''
      if (!/^\d{6}$/.test(token)) return json({ valid: false, error: 'Invalid token' }, 400)

      const wallet = normalizeWalletAddress(body.wallet) || readSessionWallet(request)
      if (wallet) {
        try {
          const row = await getWalletTotp(wallet)
          if (row?.confirmed_at && row.secret_ciphertext) {
            const valid = await verifyTotpToken(readStoredTotpSecret(row.secret_ciphertext), token)
            return json({ valid })
          }
        } catch (error) {
          if (!isMissingTotpTableError(error)) {
            console.error('TOTP wallet lookup failed:', error)
            return json({ valid: false, error: 'Verification failed' }, 500)
          }
        }
      }

      const legacySecret = process.env.TOTP_SECRET?.trim()
      if (!legacySecret) return json({ valid: false, error: 'TOTP not configured' }, 500)
      const valid = await verifyTotpToken(legacySecret, token)
      return json({ valid })
    }

    if (type === 'send_email_otp') {
      if (!body.email) return json({ error: 'Email required' }, 400)
      const otp = Math.floor(100000 + Math.random() * 900000).toString()
      emailOtps.set(body.email, { otp, expires: Date.now() + 5 * 60 * 1000 })
      console.log(`[TheWall] OTP for ${body.email}: ${otp}`)
      return json({ sent: true })
    }

    if (type === 'verify_email_otp') {
      if (!body.email || !body.token) return json({ error: 'Required fields missing' }, 400)
      const record = emailOtps.get(body.email)
      if (!record) return json({ valid: false, error: 'OTP not found' })
      if (Date.now() > record.expires) {
        emailOtps.delete(body.email)
        return json({ valid: false, error: 'OTP expired' })
      }
      const valid = record.otp === body.token
      if (valid) emailOtps.delete(body.email)
      return json({ valid })
    }

    return json({ error: 'Unknown type' }, 400)
  } catch (e) {
    console.error('TOTP error:', e)
    const message = e instanceof Error && e.message.includes('TOTP_ENCRYPTION_KEY')
      ? 'TOTP enrollment is not configured'
      : 'Verification failed'
    return json({ error: message }, 500)
  }
}
