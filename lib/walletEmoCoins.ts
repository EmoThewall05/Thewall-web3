import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

if (typeof window !== 'undefined') {
  throw new Error('wallet_emo_coins helpers are server-only and cannot run in the browser')
}

export type WalletEmoCoinsRow = {
  wallet_address: string
  balance: number
  last_claim_at: string | null
  is_premium: boolean | null
  premium_expires_at: string | null
  free_tx_count: number
  free_tx_month: string | null
}

export async function getWalletEmoCoins(wallet: string): Promise<WalletEmoCoinsRow | null> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from('wallet_emo_coins')
    .select('*')
    .eq('wallet_address', wallet)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function insertWalletEmoCoins(
  row: Partial<WalletEmoCoinsRow> & { wallet_address: string }
): Promise<WalletEmoCoinsRow | null> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from('wallet_emo_coins')
    .insert(row)
    .select('*')
    .maybeSingle()
  if (error) throw error
  return data
}

export async function updateWalletEmoCoins(
  wallet: string,
  patch: Partial<Omit<WalletEmoCoinsRow, 'wallet_address'>>
): Promise<void> {
  const supabase = getSupabaseAdmin()
  const { error } = await supabase
    .from('wallet_emo_coins')
    .update(patch)
    .eq('wallet_address', wallet)
  if (error) throw error
}

export async function checkAndConsumeFreeTx(wallet: string, txAmountUsd: number) {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase.rpc('check_and_consume_free_tx', {
    p_wallet_address: wallet,
    p_tx_amount_usd: txAmountUsd,
  })
  if (error) throw error
  return data as { free?: boolean; remaining?: number } | null
}
