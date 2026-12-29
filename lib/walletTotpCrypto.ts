import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'

if (typeof window !== 'undefined') {
  throw new Error('walletTotpCrypto is server-only')
}

const SESSION_TTL_MS = 10 * 60 * 1000
const CHALLENGE_TTL_MS = 5 * 60 * 1000

function encryptionKey(): Buffer {
  const raw = process.env.TOTP_ENCRYPTION_KEY?.trim()
  if (!raw) {
    throw new Error('TOTP_ENCRYPTION_KEY is not configured')
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex')
  return createHash('sha256').update(raw).digest()
}

function hmacKey(): Buffer {
  return encryptionKey()
}

export function encryptTotpSecret(plain: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([iv, tag, encrypted]).toString('base64')
}

export function decryptTotpSecret(payload: string): string {
  const buf = Buffer.from(payload, 'base64')
  if (buf.length < 29) throw new Error('Invalid TOTP ciphertext')
  const iv = buf.subarray(0, 12)
  const tag = buf.subarray(12, 28)
  const encrypted = buf.subarray(28)
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
}

export function normalizeWalletAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const wallet = value.trim()
  if (/^0x[a-fA-F0-9]{40}$/.test(wallet)) return wallet.toLowerCase()
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return wallet
  return null
}

export function buildTotpChallengeMessage(opts: {
  wallet: string
  nonce: string
  expiresAt: number
  action: string
}): string {
  return [
    'TheWall TOTP',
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

export function issueChallenge(wallet: string, action: string): {
  nonce: string
  expiresAt: number
  message: string
  challengeToken: string
} {
  const nonce = randomBytes(16).toString('hex')
  const expiresAt = Date.now() + CHALLENGE_TTL_MS
  const message = buildTotpChallengeMessage({ wallet, nonce, expiresAt, action })
  const body = Buffer.from(JSON.stringify({
    purpose: 'challenge',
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

export function readChallenge(token: unknown, expectedWallet: string, expectedAction: string): {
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
    if (parsed.purpose !== 'challenge') return null
    if (parsed.wallet !== expectedWallet || parsed.action !== expectedAction) return null
    if (!parsed.nonce || typeof parsed.expiresAt !== 'number' || parsed.expiresAt < Date.now()) return null
    return {
      wallet: parsed.wallet,
      nonce: parsed.nonce,
      expiresAt: parsed.expiresAt,
      action: parsed.action,
      message: buildTotpChallengeMessage({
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

export function issueWalletSession(wallet: string): string {
  const expiresAt = Date.now() + SESSION_TTL_MS
  const body = Buffer.from(JSON.stringify({ purpose: 'session', wallet, expiresAt })).toString('base64url')
  return `${body}.${signPayload(body)}`
}

export function readWalletSession(token: unknown): { wallet: string; expiresAt: number } | null {
  if (typeof token !== 'string' || !token.includes('.')) return null
  const [body, sig] = token.split('.')
  if (!body || !sig || !safeEqual(signPayload(body), sig)) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      purpose?: string
      wallet?: string
      expiresAt?: number
    }
    if (parsed.purpose !== 'session') return null
    const wallet = normalizeWalletAddress(parsed.wallet)
    if (!wallet || typeof parsed.expiresAt !== 'number' || parsed.expiresAt < Date.now()) return null
    return { wallet, expiresAt: parsed.expiresAt }
  } catch {
    return null
  }
}

export const WALLET_SESSION_COOKIE = 'tw_wallet_session'
export const WALLET_SESSION_MAX_AGE_SEC = Math.floor(SESSION_TTL_MS / 1000)
