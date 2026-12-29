import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { decryptTotpSecret, encryptTotpSecret } from '@/lib/walletTotpCrypto'

if (typeof window !== 'undefined') {
  throw new Error('walletTotpStore is server-only')
}

export type WalletTotpRow = {
  wallet_address: string
  secret_ciphertext: string
  confirmed_at: string | null
}

export async function getWalletTotp(wallet: string): Promise<WalletTotpRow | null> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from('wallet_totp_secrets')
    .select('wallet_address, secret_ciphertext, confirmed_at')
    .eq('wallet_address', wallet)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function upsertPendingWalletTotp(wallet: string, secret: string): Promise<void> {
  const supabase = getSupabaseAdmin()
  const { error } = await supabase
    .from('wallet_totp_secrets')
    .upsert({
      wallet_address: wallet,
      secret_ciphertext: encryptTotpSecret(secret),
      confirmed_at: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'wallet_address' })
  if (error) throw error
}

export async function confirmWalletTotp(wallet: string): Promise<void> {
  const supabase = getSupabaseAdmin()
  const { error } = await supabase
    .from('wallet_totp_secrets')
    .update({
      confirmed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('wallet_address', wallet)
  if (error) throw error
}

export function readStoredTotpSecret(row: WalletTotpRow): string {
  return decryptTotpSecret(row.secret_ciphertext)
}
