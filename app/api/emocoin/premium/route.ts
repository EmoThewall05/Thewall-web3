import { NextRequest, NextResponse } from 'next/server'
import { getWalletEmoCoins, updateWalletEmoCoins } from '@/lib/walletEmoCoins'
import { claimedEmoWallet, requireEmoWalletSession } from '@/lib/emocoinAuth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PREMIUM_COST = 500
const PREMIUM_DURATION_MS = 30 * 24 * 60 * 60 * 1000

function unauthorized() {
  return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const claimed = claimedEmoWallet(body || {})
  if (!claimed) return NextResponse.json({ error: 'address required' }, { status: 400 })
  const wallet = requireEmoWalletSession(req, claimed)
  if (!wallet) return unauthorized()

  const row = await getWalletEmoCoins(wallet)

  if (!row) {
    return NextResponse.json({ error: 'wallet_not_found' }, { status: 404 })
  }

  if (row.balance < PREMIUM_COST) {
    return NextResponse.json(
      { error: 'insufficient_balance', required: PREMIUM_COST, balance: row.balance },
      { status: 400 }
    )
  }

  const now = new Date()
  const currentExpiry = row.premium_expires_at ? new Date(row.premium_expires_at) : null
  const base = currentExpiry && currentExpiry.getTime() > now.getTime() ? currentExpiry : now
  const newExpiry = new Date(base.getTime() + PREMIUM_DURATION_MS)
  const newBalance = row.balance - PREMIUM_COST

  await updateWalletEmoCoins(wallet, {
    balance: newBalance,
    is_premium: true,
    premium_expires_at: newExpiry.toISOString()
  })

  return NextResponse.json({
    success: true,
    balance: newBalance,
    isPremium: true,
    premiumExpiresAt: newExpiry.toISOString()
  })
}

export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get('address')
  if (!address) return NextResponse.json({ error: 'address required' }, { status: 400 })
  const wallet = requireEmoWalletSession(req, address)
  if (!wallet) return unauthorized()

  const row = await getWalletEmoCoins(wallet)

  if (!row) {
    return NextResponse.json({ isPremium: false, premiumExpiresAt: null })
  }

  const isActive = row.is_premium && row.premium_expires_at && new Date(row.premium_expires_at).getTime() > Date.now()

  return NextResponse.json({ isPremium: !!isActive, premiumExpiresAt: row.premium_expires_at })
}
