import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { normalizeOwnerWallet } from '@/lib/p2pOwnerChallenge'

if (typeof window !== 'undefined') {
  throw new Error('p2pWalletChallenge is server-only')
}

const SESSION_TTL_MS = 10 * 60 * 1000
const CHALLENGE_TTL_MS = 5 * 60 * 1000

export const P2P_WALLET_SESSION_COOKIE = 'tw_p2p_wallet_session'
export const P2P_WALLET_SESSION_MAX_AGE_SEC = Math.floor(SESSION_TTL_MS / 1000)
export const P2P_WALLET_CHALLENGE_ACTION = 'proofs'

function hmacKey(): Buffer {
  const raw = process.env.TOTP_ENCRYPTION_KEY?.trim()
  if (!raw) {
    throw new Error('TOTP_ENCRYPTION_KEY is not configured')
  }
  const base = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : createHash('sha256').update(raw).digest()
  return createHash('sha256').update(Buffer.concat([base, Buffer.from('p2p-wallet-challenge')])).digest()
}

export function normalizeP2pWallet(value: unknown): string | null {
  return normalizeOwnerWallet(value)
}

export function buildP2pWalletChallengeMessage(opts: {
  wallet: string
  nonce: string
  expiresAt: number
  action: string
}): string {
  return [
    'TheWall P2P Wallet',
    `wallet: ${opts.wallet}`,
    `nonce: ${opts.nonce}`,
    `expires: ${opts.expiresAt}`,
    `action: ${opts.action}`,
  ].join('\n')
}

function signPayload(payload: string): string {
  return createHmac('sha256', hmacKey()).update(payload).digest('base64url')
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

export function issueP2pWalletChallenge(wallet: string, action = P2P_WALLET_CHALLENGE_ACTION): {
  nonce: string
  expiresAt: number
  message: string
  challengeToken: string
} {
  const nonce = randomBytes(16).toString('hex')
  const expiresAt = Date.now() + CHALLENGE_TTL_MS
  const message = buildP2pWalletChallengeMessage({ wallet, nonce, expiresAt, action })
  const body = Buffer.from(JSON.stringify({
    purpose: 'p2p-wallet-challenge',
    wallet,
    nonce,
    expiresAt,
    action,
  })).toString('base64url')
  return {
    nonce,
    expiresAt,
    message,
    challengeToken: `${body}.${signPayload(body)}`,
  }
}

export function readP2pWalletChallenge(
  token: unknown,
  expectedWallet: string,
  expectedAction = P2P_WALLET_CHALLENGE_ACTION,
): {
  wallet: string
  nonce: string
  expiresAt: number
  action: string
  message: string
} | null {
  if (typeof token !== 'string' || !token.includes('.')) return null
  const [body, sig] = token.split('.')
  if (!body || !sig || !safeEqual(signPayload(body), sig)) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      purpose?: string
      wallet?: string
      nonce?: string
      expiresAt?: number
      action?: string
    }
    if (parsed.purpose !== 'p2p-wallet-challenge') return null
    if (parsed.wallet !== expectedWallet || parsed.action !== expectedAction) return null
    if (!parsed.nonce || typeof parsed.expiresAt !== 'number' || parsed.expiresAt < Date.now()) return null
    return {
      wallet: parsed.wallet,
      nonce: parsed.nonce,
      expiresAt: parsed.expiresAt,
      action: parsed.action,
      message: buildP2pWalletChallengeMessage({
        wallet: parsed.wallet,
        nonce: parsed.nonce,
        expiresAt: parsed.expiresAt,
        action: parsed.action,
      }),
    }
  } catch {
    return null
  }
}

export function issueP2pWalletSession(wallet: string): string {
  const expiresAt = Date.now() + SESSION_TTL_MS
  const body = Buffer.from(JSON.stringify({
    purpose: 'p2p-wallet-session',
    wallet,
    expiresAt,
  })).toString('base64url')
  return `${body}.${signPayload(body)}`
}

export function readP2pWalletSession(token: unknown): { wallet: string; expiresAt: number } | null {
  if (typeof token !== 'string' || !token.includes('.')) return null
  const [body, sig] = token.split('.')
  if (!body || !sig || !safeEqual(signPayload(body), sig)) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      purpose?: string
      wallet?: string
      expiresAt?: number
    }
    if (parsed.purpose !== 'p2p-wallet-session') return null
    const wallet = normalizeP2pWallet(parsed.wallet)
    if (!wallet || typeof parsed.expiresAt !== 'number' || parsed.expiresAt < Date.now()) return null
    return { wallet, expiresAt: parsed.expiresAt }
  } catch {
    return null
  }
}
