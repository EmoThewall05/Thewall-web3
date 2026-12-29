import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import {
  getWalletEmoCoins,
  insertWalletEmoCoins,
  updateWalletEmoCoins,
} from '@/lib/walletEmoCoins'
import { claimedEmoWallet, clientIp, rateLimited, requireEmoWalletSession } from '@/lib/emocoinAuth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const DAY_MS = 24 * 60 * 60 * 1000
const PREMIUM_COOLDOWN_MS = 6 * 60 * 60 * 1000
const REFERRER_BONUS = 50
const REFERRED_BONUS = 20
const FREE_CLAIM_AMOUNT = 10
const PREMIUM_CLAIM_AMOUNT = 10
const CLAIM_WINDOW_MS = 15 * 60 * 1000

async function creditWallet(wallet: string, amount: number) {
  const row = await getWalletEmoCoins(wallet)

  if (!row) {
    await insertWalletEmoCoins({ wallet_address: wallet, balance: amount, last_claim_at: null })
    return
  }

  await updateWalletEmoCoins(wallet, { balance: row.balance + amount })
}

async function processReferralReward(wallet: string) {
  const supabase = getSupabaseAdmin()
  const { data: rows, error } = await supabase
    .from('wallet_referrals')
    .select('*')
    .eq('referred_address', wallet)
    .eq('rewarded', false)
  if (error) throw error
  if (!rows || rows.length === 0) return

  const referral = rows[0]

  await creditWallet(referral.referrer_address, REFERRER_BONUS)
  await creditWallet(wallet, REFERRED_BONUS)

  const { error: updateError } = await supabase
    .from('wallet_referrals')
    .update({ rewarded: true })
    .eq('id', referral.id)
  if (updateError) throw updateError
}

function isPremiumActive(row: { is_premium?: boolean | null; premium_expires_at?: string | null }) {
  if (!row.is_premium) return false
  if (!row.premium_expires_at) return false
  return new Date(row.premium_expires_at).getTime() > Date.now()
}

function unauthorized() {
  return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
}

export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get('address')
  if (!address) return NextResponse.json({ error: 'address required' }, { status: 400 })
  const wallet = requireEmoWalletSession(req, address)
  if (!wallet) return unauthorized()

  const row = await getWalletEmoCoins(wallet)

  if (!row) {
    const inserted = await insertWalletEmoCoins({ wallet_address: wallet, balance: 0, last_claim_at: null })
    return NextResponse.json({
      balance: inserted?.balance ?? 0,
      lastClaimAt: null,
      isPremium: false,
      premiumExpiresAt: null
    })
  }

  return NextResponse.json({
    balance: row.balance,
    lastClaimAt: row.last_claim_at,
    isPremium: isPremiumActive(row),
    premiumExpiresAt: row.premium_expires_at
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const claimed = claimedEmoWallet(body || {})
  if (!claimed) return NextResponse.json({ error: 'address required' }, { status: 400 })
  const wallet = requireEmoWalletSession(req, claimed)
  if (!wallet) return unauthorized()

  const ip = clientIp(req)
  if (rateLimited(`claim:ip:${ip}`, 8, CLAIM_WINDOW_MS) || rateLimited(`claim:wallet:${wallet}`, 4, CLAIM_WINDOW_MS)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const row = await getWalletEmoCoins(wallet)
  const now = new Date()

  if (!row) {
    const inserted = await insertWalletEmoCoins({
      wallet_address: wallet,
      balance: 10,
      last_claim_at: now.toISOString()
    })

    await processReferralReward(wallet)

    const finalRow = await getWalletEmoCoins(wallet)

    return NextResponse.json({ balance: finalRow?.balance ?? inserted?.balance ?? 10, claimed: true })
  }

  const lastClaim = row.last_claim_at ? new Date(row.last_claim_at) : null
  const cooldownMs = isPremiumActive(row) ? PREMIUM_COOLDOWN_MS : DAY_MS

  if (lastClaim && now.getTime() - lastClaim.getTime() < cooldownMs) {
    const remainingMs = cooldownMs - (now.getTime() - lastClaim.getTime())
    return NextResponse.json(
      { error: 'already_claimed', remainingMs, balance: row.balance },
      { status: 429 }
    )
  }

  const claimAmount = isPremiumActive(row) ? PREMIUM_CLAIM_AMOUNT : FREE_CLAIM_AMOUNT
  const newBalance = row.balance + claimAmount
  await updateWalletEmoCoins(wallet, { balance: newBalance, last_claim_at: now.toISOString() })

  await processReferralReward(wallet)

  const finalRow = await getWalletEmoCoins(wallet)

  return NextResponse.json({ balance: finalRow?.balance ?? newBalance, claimed: true })
}
