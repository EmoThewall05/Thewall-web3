import {
  P2P_OWNER_SESSION_COOKIE,
  readP2pOwnerSession,
} from '@/lib/p2pOwnerChallenge'
import {
  P2P_WALLET_SESSION_COOKIE,
  normalizeP2pWallet,
  readP2pWalletSession,
} from '@/lib/p2pWalletChallenge'

if (typeof window !== 'undefined') {
  throw new Error('p2pWalletSession is server-only')
}

function readCookie(request: Request, name: string): string | null {
  const cookie = request.headers.get('cookie') || ''
  const match = cookie.match(new RegExp(`(?:^|; )${name}=([^;]+)`))
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

export function readVerifiedP2pWallet(request: Request): string | null {
  const walletSession = readP2pWalletSession(readCookie(request, P2P_WALLET_SESSION_COOKIE))
  if (walletSession?.wallet) return walletSession.wallet
  const ownerSession = readP2pOwnerSession(readCookie(request, P2P_OWNER_SESSION_COOKIE))
  return ownerSession?.wallet || null
}

export function requireVerifiedP2pWallet(request: Request, claimedWallet: unknown): string | null {
  const claimed = normalizeP2pWallet(claimedWallet)
  const verified = readVerifiedP2pWallet(request)
  if (!claimed || !verified || claimed !== verified) return null
  return verified
}
