import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { isTransactionId, walletsMatch } from '@/lib/p2pTransactionProofs'
import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TRANSACTION_COLUMNS =
  'id, community_id, buyer_wallet_address, seller_wallet_address, amount, currency, status, buyer_proof, seller_proof, buyer_proof_image_url, seller_proof_image_url'

type TransactionRow = {
  id: string
  community_id: string
  buyer_wallet_address: string
  seller_wallet_address: string
  amount: number
  currency: string
  status: string
  buyer_proof: string | null
  seller_proof: string | null
  buyer_proof_image_url: string | null
  seller_proof_image_url: string | null
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const wallet = requireVerifiedP2pWallet(request, body?.wallet_address)
    if (!wallet) {
      return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
    }
    if (!isTransactionId(body?.transaction_id)) {
      return NextResponse.json({ error: 'A valid transaction ID is required' }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const { data: tx, error: txError } = await supabase
      .from('p2p_transactions')
      .select(TRANSACTION_COLUMNS)
      .eq('id', body.transaction_id.trim())
      .maybeSingle()

    if (txError) {
      return NextResponse.json({ error: txError.message || 'Failed to load transaction' }, { status: 500 })
    }
    if (!tx) {
      return NextResponse.json({ error: 'Transaction not found' }, { status: 404 })
    }
    const row = tx as TransactionRow

    const { data: community, error: communityError } = await supabase
      .from('p2p_communities')
      .select('owner_wallet_address')
      .eq('id', row.community_id)
      .maybeSingle()

    if (communityError) {
      return NextResponse.json({ error: communityError.message || 'Failed to load community' }, { status: 500 })
    }

    const allowed =
      walletsMatch(wallet, row.buyer_wallet_address) ||
      walletsMatch(wallet, row.seller_wallet_address) ||
      walletsMatch(wallet, community?.owner_wallet_address)

    if (!allowed) {
      return NextResponse.json({ error: 'Not authorized to read this transaction' }, { status: 403 })
    }

    const res = NextResponse.json({ transaction: row })
    res.headers.set('Cache-Control', 'no-store')
    return res
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to load transaction' }, { status: 500 })
  }
}
