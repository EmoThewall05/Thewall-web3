import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'
import { normalizeP2pWallet } from '@/lib/p2pWalletChallenge'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

if (typeof window !== 'undefined') {
  throw new Error('gasSponsorAuth is server-only')
}

const WINDOW_MS = 10 * 60 * 1000
const WALLET_LIMIT = 8
const IP_LIMIT = 20
const hits = new Map<string, number[]>()

function clientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp
  return (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()
}

function memoryLimited(key: string, limit: number): boolean {
  const now = Date.now()
  const times = (hits.get(key) || []).filter((t) => now - t < WINDOW_MS)
  if (times.length >= limit) {
    hits.set(key, times)
    return true
  }
  times.push(now)
  hits.set(key, times)
  return false
}

async function persistentLimited(wallet: string, ip: string, action: string): Promise<boolean | null> {
  try {
    const supabase = getSupabaseAdmin()
    const since = new Date(Date.now() - WINDOW_MS).toISOString()
    const [{ count: walletCount, error: walletErr }, { count: ipCount, error: ipErr }] = await Promise.all([
      supabase.from('gas_sponsor_hits').select('id', { count: 'exact', head: true }).eq('wallet', wallet).gte('created_at', since),
      supabase.from('gas_sponsor_hits').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('created_at', since),
    ])
    if (walletErr || ipErr) return null
    if ((walletCount || 0) >= WALLET_LIMIT || (ipCount || 0) >= IP_LIMIT) return true
    const { error: insertErr } = await supabase.from('gas_sponsor_hits').insert({ wallet, ip, action })
    if (insertErr) return null
    return false
  } catch {
    return null
  }
}

export async function gasSponsorRateLimited(request: Request, wallet: string, action: string): Promise<boolean> {
  const ip = clientIp(request)
  const persistent = await persistentLimited(wallet, ip, action)
  if (persistent !== null) return persistent
  return memoryLimited(`gas:wallet:${wallet}`, WALLET_LIMIT) || memoryLimited(`gas:ip:${ip}`, IP_LIMIT)
}

export function requireGasSponsorWallet(request: Request, claimedFrom: unknown): string | null {
  return requireVerifiedP2pWallet(request, claimedFrom)
}

export function walletsMatch(left: unknown, right: unknown): boolean {
  const a = normalizeP2pWallet(left)
  const b = normalizeP2pWallet(right)
  return Boolean(a && b && a === b)
}

export async function solanaSponsorSigner(serializedTransaction: string): Promise<string | null> {
  try {
    const { Transaction } = await import('@solana/web3.js')
    const tx = Transaction.from(Buffer.from(serializedTransaction, 'base64'))
    const feePayer = tx.feePayer?.toBase58()
    if (feePayer) return feePayer
    const signer = tx.instructions.flatMap((ix) => ix.keys).find((key) => key.isSigner)
    return signer?.pubkey.toBase58() || null
  } catch {
    return null
  }
}

export function preparedCallsFrom(prepared: unknown): string | null {
  if (!prepared || typeof prepared !== 'object') return null
  const value = prepared as { from?: unknown; data?: unknown }
  if (typeof value.from === 'string') return value.from
  if (Array.isArray(value.data)) {
    for (const item of value.data) {
      if (item && typeof item === 'object' && typeof (item as { from?: unknown }).from === 'string') {
        return (item as { from: string }).from
      }
    }
  }
  return null
}
