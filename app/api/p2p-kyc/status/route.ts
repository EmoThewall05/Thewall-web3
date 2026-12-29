import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const walletAddress = requireVerifiedP2pWallet(request, body?.wallet_address)
    if (!walletAddress) {
      return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
    }

    const supabase = getSupabaseAdmin()
    const query = supabase.from('p2p_owner_kyc').select('status')
    const { data, error } = walletAddress.startsWith('0x')
      ? await query.ilike('wallet_address', walletAddress).maybeSingle()
      : await query.eq('wallet_address', walletAddress).maybeSingle()

    if (error) {
      return NextResponse.json({ error: error.message || 'Failed to load KYC status' }, { status: 500 })
    }

    const res = NextResponse.json({ status: data?.status || null })
    res.headers.set('Cache-Control', 'no-store')
    return res
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to load KYC status' }, { status: 500 })
  }
}
