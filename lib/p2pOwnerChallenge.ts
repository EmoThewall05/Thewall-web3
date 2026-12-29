import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'

if (typeof window !== 'undefined') {
  throw new Error('p2pOwnerChallenge is server-only')
}

const SESSION_TTL_MS = 10 * 60 * 1000
const CHALLENGE_TTL_MS = 5 * 60 * 1000

export const P2P_OWNER_SESSION_COOKIE = 'tw_p2p_owner_session'
export const P2P_OWNER_SESSION_MAX_AGE_SEC = Math.floor(SESSION_TTL_MS / 1000)
export const P2P_OWNER_CHALLENGE_ACTION = 'manage'

function hmacKey(): Buffer {
  const raw = process.env.TOTP_ENCRYPTION_KEY?.trim()
  if (!raw) {
    throw new Error('TOTP_ENCRYPTION_KEY is not configured')
  }
  const base = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : createHash('sha256').update(raw).digest()
  return createHash('sha256').update(Buffer.concat([base, Buffer.from('p2p-owner-challenge')])).digest()
}

export function normalizeOwnerWallet(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const wallet = value.trim()
  if (/^0x[a-fA-F0-9]{40}$/.test(wallet)) return wallet.toLowerCase()
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return wallet
  return null
}

export function isCommunityId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.trim())
}

export function buildP2pOwnerChallengeMessage(opts: {
  wallet: string
  nonce: string
  expiresAt: number
  action: string
  communityId: string
}): string {
  return [
    'TheWall P2P Owner',
    `wallet: ${opts.wallet}`,
    `nonce: ${opts.nonce}`,
    `expires: ${opts.expiresAt}`,
    `action: ${opts.action}`,
    `community: ${opts.communityId}`,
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

export function issueP2pOwnerChallenge(wallet: string, communityId: string, action = P2P_OWNER_CHALLENGE_ACTION): {
  nonce: string
  expiresAt: number
  message: string
  challengeToken: string
} {
  const nonce = randomBytes(16).toString('hex')
  const expiresAt = Date.now() + CHALLENGE_TTL_MS
  const message = buildP2pOwnerChallengeMessage({ wallet, nonce, expiresAt, action, communityId })
  const body = Buffer.from(JSON.stringify({
    purpose: 'p2p-owner-challenge',
    wallet,
    nonce,
    expiresAt,
    action,
    communityId,
  })).toString('base64url')
  return {
    nonce,
    expiresAt,
    message,
    challengeToken: `${body}.${signPayload(body)}`,
  }
}

export function readP2pOwnerChallenge(
  token: unknown,
  expectedWallet: string,
  expectedCommunityId: string,
  expectedAction = P2P_OWNER_CHALLENGE_ACTION,
): {
  wallet: string
  nonce: string
  expiresAt: number
  action: string
  communityId: string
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
      communityId?: string
    }
    if (parsed.purpose !== 'p2p-owner-challenge') return null
    if (parsed.wallet !== expectedWallet || parsed.communityId !== expectedCommunityId || parsed.action !== expectedAction) {
      return null
    }
    if (!parsed.nonce || typeof parsed.expiresAt !== 'number' || parsed.expiresAt < Date.now()) return null
    return {
      wallet: parsed.wallet,
      nonce: parsed.nonce,
      expiresAt: parsed.expiresAt,
      action: parsed.action,
      communityId: parsed.communityId,
      message: buildP2pOwnerChallengeMessage({
        wallet: parsed.wallet,
        nonce: parsed.nonce,
        expiresAt: parsed.expiresAt,
        action: parsed.action,
        communityId: parsed.communityId,
      }),
    }
  } catch {
    return null
  }
}

export function issueP2pOwnerSession(wallet: string): string {
  const expiresAt = Date.now() + SESSION_TTL_MS
  const body = Buffer.from(JSON.stringify({
    purpose: 'p2p-owner-session',
    wallet,
    expiresAt,
  })).toString('base64url')
  return `${body}.${signPayload(body)}`
}

export function readP2pOwnerSession(token: unknown): { wallet: string; expiresAt: number } | null {
  if (typeof token !== 'string' || !token.includes('.')) return null
  const [body, sig] = token.split('.')
  if (!body || !sig || !safeEqual(signPayload(body), sig)) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      purpose?: string
      wallet?: string
      expiresAt?: number
    }
    if (parsed.purpose !== 'p2p-owner-session') return null
    const wallet = normalizeOwnerWallet(parsed.wallet)
    if (!wallet || typeof parsed.expiresAt !== 'number' || parsed.expiresAt < Date.now()) return null
    return { wallet, expiresAt: parsed.expiresAt }
  } catch {
    return null
  }
}
