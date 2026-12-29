export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'
import {
  APPROVAL_TTL_MS,
  buildApprovalPayload,
  hashApprovalPayload,
  payloadFromApprovalRow,
} from '@/lib/approvalPayload'

function unauthorized() {
  return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
}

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

    if (action === 'create') {
      const payload = buildApprovalPayload({ walletAddress, chain, to, amount, token, transactionType })
      if (!payload) return NextResponse.json({ error: 'walletAddress, to, and amount required' }, { status: 400 })
      const wallet = requireVerifiedP2pWallet(request, payload.wallet)
      if (!wallet) return unauthorized()

      const supabase = getSupabaseAdmin()
      const payloadHash = await hashApprovalPayload(payload)
      const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS).toISOString()

      const { data, error } = await supabase
        .from('transaction_approvals')
        .insert({
          wallet_address: wallet,
          email: email || null,
          transaction_type: payload.transactionType,
          amount: payload.amount,
          token: payload.token,
          recipient_address: payload.to,
          chain: payload.chain,
          status: 'pending',
          expires_at: expiresAt,
          raw_tx_data: {
            ...(rawTxData && typeof rawTxData === 'object' ? rawTxData : {}),
            approvalPayload: payload,
            payloadHash,
          },
        })
        .select('id')
        .single()

      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ success: true, txId: data.id, status: 'pending', payloadHash, expiresAt })
    }

    const supabase = getSupabaseAdmin()

    if (action === 'broadcasted') {
      if (!txId) return NextResponse.json({ error: 'txId required' }, { status: 400 })
      const { data: existing, error: fetchErr } = await supabase
        .from('transaction_approvals')
        .select('wallet_address, status')
        .eq('id', txId)
        .single()
      if (fetchErr || !existing) return NextResponse.json({ error: 'TX not found' }, { status: 404 })
      const wallet = requireVerifiedP2pWallet(request, existing.wallet_address)
      if (!wallet) return unauthorized()
      if (existing.status !== 'approved' && existing.status !== 'broadcasted') {
        return NextResponse.json({ error: `TX already ${existing.status}` }, { status: 400 })
      }
      const { error: bErr } = await supabase
        .from('transaction_approvals')
        .update({ status: 'broadcasted', responded_at: new Date().toISOString() })
        .eq('id', txId)
        .eq('status', 'approved')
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

      const wallet = requireVerifiedP2pWallet(request, existing.wallet_address)
      if (!wallet) return unauthorized()

      if (existing.status !== 'pending') {
        return NextResponse.json({ error: `TX already ${existing.status}` }, { status: 400 })
      }

      if (new Date(existing.expires_at).getTime() < Date.now()) {
        await supabase.from('transaction_approvals').update({ status: 'expired' }).eq('id', txId)
        return NextResponse.json({ error: 'TX expired' }, { status: 400 })
      }

      const payload = payloadFromApprovalRow(existing)
      if (!payload) return NextResponse.json({ error: 'Approval payload is incomplete' }, { status: 400 })
      const payloadHash = await hashApprovalPayload(payload)
      const storedHash = existing.payload_hash || existing.raw_tx_data?.payloadHash
      if (storedHash && storedHash !== payloadHash) {
        return NextResponse.json({ error: 'Approval payload hash mismatch' }, { status: 400 })
      }

      const { error: updateErr } = await supabase
        .from('transaction_approvals')
        .update({
          status: action,
          responded_at: new Date().toISOString(),
          raw_tx_data: {
            ...(existing.raw_tx_data && typeof existing.raw_tx_data === 'object' ? existing.raw_tx_data : {}),
            approvalPayload: payload,
            payloadHash,
          },
        })
        .eq('id', txId)
        .eq('status', 'pending')

      if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 })
      return NextResponse.json({ success: true, txId, status: action, payloadHash })
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Invalid request' }, { status: 400 })
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const txId = searchParams.get('txId')
  if (!txId) return NextResponse.json({ error: 'txId required' }, { status: 400 })

  const supabase = getSupabaseAdmin()
  const { data: approval, error } = await supabase
    .from('transaction_approvals')
    .select('id, wallet_address, amount, token, recipient_address, chain, status, expires_at, transaction_type')
    .eq('id', txId)
    .single()

  if (error || !approval) return NextResponse.json({ status: 'not_found' })

  if (approval.status === 'pending' && new Date(approval.expires_at).getTime() < Date.now()) {
    await supabase.from('transaction_approvals').update({ status: 'expired' }).eq('id', txId)
    return NextResponse.json({ status: 'expired' })
  }

  return NextResponse.json({
    txId: approval.id,
    status: approval.status,
    walletAddress: approval.wallet_address,
    amount: approval.amount,
    token: approval.token,
    to: approval.recipient_address,
    chain: approval.chain,
    transactionType: approval.transaction_type,
    expiresAt: approval.expires_at,
  })
}
