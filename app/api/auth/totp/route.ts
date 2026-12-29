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
  getWalletTotp,
  readStoredTotpSecret,
  upsertPendingWalletTotp,
} from '@/lib/walletTotpStore'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const emailOtps = new Map<string, { otp: string; expires: number }>()
const verifyHits = new Map<string, number[]>()

function clientIp(request: Request): string {
  return (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()
}

function rateLimited(ip: string, limit = 12, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now()
  const hits = (verifyHits.get(ip) || []).filter((t) => now - t < windowMs)
  hits.push(now)
  verifyHits.set(ip, hits)
  return hits.length > limit
}

function json(data: unknown, status = 200, sessionToken?: string) {
  const res = NextResponse.json(data, { status })
  res.headers.set('Cache-Control', 'no-store')
  if (sessionToken) {
    res.cookies.set(WALLET_SESSION_COOKIE, sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: WALLET_SESSION_MAX_AGE_SEC,
    })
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

    if (type === 'challenge') {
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
      if (!row) return json({ valid: false, error: 'No pending authenticator enrollment' }, 400)
      const secret = readStoredTotpSecret(row)
      const valid = await verifyTotpToken(secret, token)
      if (!valid) return json({ valid: false, error: 'Invalid authenticator code' }, 401)
      await confirmWalletTotp(auth.wallet)
      return json({ valid: true, enrolled: true }, 200, auth.sessionToken)
    }

    if (type === 'status') {
      const auth = await requireWalletSession(request, { ...body, action: 'session' })
      if (auth instanceof NextResponse) return auth
      const row = await getWalletTotp(auth.wallet)
      return json({
        enrolled: Boolean(row?.confirmed_at),
        pending: Boolean(row && !row.confirmed_at),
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
          if (row?.confirmed_at) {
            const valid = await verifyTotpToken(readStoredTotpSecret(row), token)
            return json({ valid })
          }
        } catch {
          // Fall through to legacy verify if the new table is not migrated yet.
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
