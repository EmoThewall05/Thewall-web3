export const runtime = 'edge'

import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export async function POST(request: Request) {
  try {
    const body = await request.json()

    // Alchemy Gas Manager sponsorship check (unchanged, unrelated to approvals)
    if (body.userOperation || body.entryPoint) {
      return NextResponse.json({
        sponsorshipPolicyId: process.env.ALCHEMY_GAS_POLICY_ID,
      })
    }

    const { txId, action, walletAddress, email, amount, token, to, chain, transactionType, rawTxData } = body
    const supabase = getSupabaseAdmin()

    // ── Create a new pending approval ──
    if (action === 'create') {
      if (!walletAddress) return NextResponse.json({ error: 'walletAddress required' }, { status: 400 })

      const { data, error } = await supabase
        .from('transaction_approvals')
        .insert({
          wallet_address: walletAddress,
          email: email || null,
          transaction_type: transactionType || 'send',
          amount: String(amount ?? ''),
          token: token || 'ETH',
          recipient_address: to || null,
          chain: chain || 'ETH',
          status: 'pending',
          raw_tx_data: rawTxData || null,
        })
        .select('id')
        .single()

      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ success: true, txId: data.id, status: 'pending' })
    }

    // ── Approve / reject an existing approval ──
    if (action === 'broadcasted') {
      if (!txId) return NextResponse.json({ error: 'txId required' }, { status: 400 })
      const { error: bErr } = await supabase
        .from('transaction_approvals')
        .update({ status: 'broadcasted', responded_at: new Date().toISOString() })
        .eq('id', txId)
      if (bErr) return NextResponse.json({ error: bErr.message }, { status: 500 })
      return NextResponse.json({ success: true, txId, status: 'broadcasted' })
    }

    if (action === 'approved' || action === 'rejected') {
      if (!txId) return NextResponse.json({ error: 'txId required' }, { status: 400 })

      const { data: existing, error: fetchErr } = await supabase
        .from('transaction_approvals')
        .select('*')
        .eq('id', txId)
        .single()

      if (fetchErr || !existing) return NextResponse.json({ error: 'TX not found' }, { status: 404 })

      if (existing.status !== 'pending') {
        return NextResponse.json({ error: `TX already ${existing.status}` }, { status: 400 })
      }

      if (new Date(existing.expires_at).getTime() < Date.now()) {
        await supabase.from('transaction_approvals').update({ status: 'expired' }).eq('id', txId)
        return NextResponse.json({ error: 'TX expired' }, { status: 400 })
      }

      const { error: updateErr } = await supabase
        .from('transaction_approvals')
        .update({ status: action, responded_at: new Date().toISOString() })
        .eq('id', txId)

      if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 })
      return NextResponse.json({ success: true, txId, status: action })
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Invalid request' }, { status: 400 })
  }
}

// Poll for approval status
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const txId = searchParams.get('txId')
  if (!txId) return NextResponse.json({ error: 'txId required' }, { status: 400 })

  const supabase = getSupabaseAdmin()
  const { data: approval, error } = await supabase
    .from('transaction_approvals')
    .select('*')
    .eq('id', txId)
    .single()

  if (error || !approval) return NextResponse.json({ status: 'not_found' })

  if (approval.status === 'pending' && new Date(approval.expires_at).getTime() < Date.now()) {
    await supabase.from('transaction_approvals').update({ status: 'expired' }).eq('id', txId)
    return NextResponse.json({ status: 'expired' })
  }

  return NextResponse.json({ txId, ...approval })
}
