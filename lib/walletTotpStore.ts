import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { decryptTotpSecret, encryptTotpSecret } from '@/lib/walletTotpCrypto'

if (typeof window !== 'undefined') {
  throw new Error('walletTotpStore is server-only')
}

export type WalletTotpRow = {
  wallet_address: string
  secret_ciphertext: string | null
  confirmed_at: string | null
  pending_ciphertext: string | null
  pending_created_at: string | null
}

export function isMissingTotpTableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message || error || '')
  const code = String((error as { code?: string })?.code || '')
  return code === '42P01' || code === 'PGRST205' || /wallet_totp_secrets|wallet_totp_used_challenges/i.test(message) && /does not exist|schema cache|could not find/i.test(message)
}

export async function getWalletTotp(wallet: string): Promise<WalletTotpRow | null> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from('wallet_totp_secrets')
    .select('wallet_address, secret_ciphertext, confirmed_at, pending_ciphertext, pending_created_at')
    .eq('wallet_address', wallet)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function upsertPendingWalletTotp(wallet: string, secret: string): Promise<void> {
  const supabase = getSupabaseAdmin()
  const pending = encryptTotpSecret(secret)
  const existing = await getWalletTotp(wallet)
  if (!existing) {
    const { error } = await supabase.from('wallet_totp_secrets').insert({
      wallet_address: wallet,
      secret_ciphertext: null,
      confirmed_at: null,
      pending_ciphertext: pending,
      pending_created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    if (error) throw error
    return
  }

  const { error } = await supabase
    .from('wallet_totp_secrets')
    .update({
      pending_ciphertext: pending,
      pending_created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('wallet_address', wallet)
  if (error) throw error
}

export async function confirmWalletTotp(wallet: string, pendingCiphertext: string): Promise<boolean> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from('wallet_totp_secrets')
    .update({
      secret_ciphertext: pendingCiphertext,
      confirmed_at: new Date().toISOString(),
      pending_ciphertext: null,
      pending_created_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('wallet_address', wallet)
    .eq('pending_ciphertext', pendingCiphertext)
    .select('wallet_address')
  if (error) throw error
  return Boolean(data && data.length > 0)
}

export async function consumeChallengeNonce(opts: {
  nonce: string
  wallet: string
  action: string
  expiresAt: number
}): Promise<boolean> {
  const supabase = getSupabaseAdmin()
  const { error } = await supabase.from('wallet_totp_used_challenges').insert({
    nonce: opts.nonce,
    wallet_address: opts.wallet,
    action: opts.action,
    expires_at: new Date(opts.expiresAt).toISOString(),
  })
  if (!error) return true
  if (error.code === '23505') return false
  throw error
}

export function readStoredTotpSecret(ciphertext: string): string {
  return decryptTotpSecret(ciphertext)
}
