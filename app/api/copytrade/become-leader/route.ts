import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'
import { readRateLimited } from '@/lib/readRateLimit'

export async function POST(req: Request) {
  try {
    if (readRateLimited(req)) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    const { wallet_address: raw_address, display_name } = await req.json()

    if (!raw_address) {
      return NextResponse.json({ error: 'wallet_address required' }, { status: 400 })
    }
    const verified = requireVerifiedP2pWallet(req, raw_address)
    if (!verified) return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
    const wallet_address = verified

    const supabase = getSupabaseAdmin()

    const { data: existing } = await supabase
      .from('copy_leaders')
      .select('wallet_address')
      .eq('wallet_address', wallet_address)
      .maybeSingle()

    if (existing) {
      return NextResponse.json({ already_leader: true })
    }

    const { data, error } = await supabase
      .from('copy_leaders')
      .insert({
        wallet_address,
        display_name: display_name || null,
        is_active: true,
      })
      .select()
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ leader: data })
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Server error' }, { status: 500 })
  }
}
