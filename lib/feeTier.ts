import { checkAndConsumeFreeTx, getWalletEmoCoins } from '@/lib/walletEmoCoins'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const FREE_FEE_PCT = 1.0
export const PREMIUM_FEE_PCT = 0.3

export async function peekFeeTier(walletAddress?: string | null): Promise<{ isPremium: boolean; feePercent: number }> {
  if (!walletAddress) return { isPremium: false, feePercent: FREE_FEE_PCT }
  try {
    const row = await getWalletEmoCoins(walletAddress.toLowerCase())
    const isPremium = !!(row?.is_premium && row?.premium_expires_at && new Date(row.premium_expires_at).getTime() > Date.now())
    return { isPremium, feePercent: isPremium ? PREMIUM_FEE_PCT : FREE_FEE_PCT }
  } catch {
    return { isPremium: false, feePercent: FREE_FEE_PCT }
  }
}

export async function getFeeTier(walletAddress?: string | null, txAmountUsd?: number): Promise<{ isPremium: boolean; feePercent: number; isFreeTx?: boolean; freeRemaining?: number }> {
  if (!walletAddress) return { isPremium: false, feePercent: FREE_FEE_PCT }
  // Fail clearly when the service role key is missing instead of falling back to anon.
  getSupabaseAdmin()
  try {
    const wallet = walletAddress.toLowerCase()
    const row = await getWalletEmoCoins(wallet)
    const isPremium = !!(row?.is_premium && row?.premium_expires_at && new Date(row.premium_expires_at).getTime() > Date.now())

    if (isPremium && typeof txAmountUsd === 'number') {
      try {
        const freeData = await checkAndConsumeFreeTx(wallet, txAmountUsd)
        if (freeData?.free) {
          return { isPremium, feePercent: 0, isFreeTx: true, freeRemaining: freeData.remaining }
        }
      } catch {}
    }

    return { isPremium, feePercent: isPremium ? PREMIUM_FEE_PCT : FREE_FEE_PCT }
  } catch {
    return { isPremium: false, feePercent: FREE_FEE_PCT }
  }
}
