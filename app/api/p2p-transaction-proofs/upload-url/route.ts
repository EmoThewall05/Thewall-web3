import { NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import {
  P2P_TRANSACTION_PROOFS_BUCKET,
  buildProofObjectPath,
  isTransactionId,
  validateProofFileMeta,
  walletsMatch,
} from '@/lib/p2pTransactionProofs'
import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const walletAddress = requireVerifiedP2pWallet(request, body?.wallet_address)
    if (!walletAddress) {
      return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
    }
    if (!isTransactionId(body?.transaction_id)) {
      return NextResponse.json({ error: 'A valid transaction ID is required' }, { status: 400 })
    }

    const meta = validateProofFileMeta({
      mimeType: body?.content_type,
      fileSize: body?.file_size,
      fileName: body?.file_name,
    })
    if ('error' in meta) {
      return NextResponse.json({ error: meta.error }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const { data: tx, error: txError } = await supabase
      .from('p2p_transactions')
      .select('id, buyer_wallet_address, seller_wallet_address, status, buyer_proof, seller_proof')
      .eq('id', body.transaction_id.trim())
      .maybeSingle()

    if (txError) {
      return NextResponse.json({ error: txError.message || 'Failed to load transaction' }, { status: 500 })
    }
    if (!tx) {
      return NextResponse.json({ error: 'Transaction not found' }, { status: 404 })
    }

    const isBuyer = walletsMatch(walletAddress, tx.buyer_wallet_address)
    const isSeller = walletsMatch(walletAddress, tx.seller_wallet_address)
    if (!isBuyer && !isSeller) {
      return NextResponse.json({ error: 'Not a party to this transaction' }, { status: 403 })
    }
    if (tx.status !== 'pending') {
      return NextResponse.json({ error: 'Proof images can only be uploaded while the transaction is pending' }, { status: 409 })
    }
    if ((isBuyer && tx.buyer_proof) || (isSeller && tx.seller_proof)) {
      return NextResponse.json({ error: 'Proof already submitted for this party' }, { status: 409 })
    }

    const path = buildProofObjectPath(tx.id, walletAddress, meta.mimeType, randomUUID())
    const { data, error } = await supabase.storage.from(P2P_TRANSACTION_PROOFS_BUCKET).createSignedUploadUrl(path)

    if (error || !data?.token || !data?.path) {
      return NextResponse.json(
        { error: error?.message || 'Failed to create a signed upload URL' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      path: data.path,
      token: data.token,
      signedUrl: data.signedUrl,
      contentType: meta.mimeType,
    })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to create upload URL' }, { status: 500 })
  }
}
