import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import {
  P2P_TRANSACTION_PROOF_SIGNED_READ_TTL_SECONDS,
  P2P_TRANSACTION_PROOFS_BUCKET,
  extractProofObjectPath,
  isTransactionId,
  proofPathBelongsToTransaction,
  storedProofMatchesPath,
  walletsMatch,
} from '@/lib/p2pTransactionProofs'
import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'

export const runtime = 'nodejs'

type ProofSide = 'buyer' | 'seller'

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

    const supabase = getSupabaseAdmin()
    const { data: tx, error: txError } = await supabase
      .from('p2p_transactions')
      .select('id, community_id, buyer_wallet_address, seller_wallet_address, buyer_proof_image_url, seller_proof_image_url')
      .eq('id', body.transaction_id.trim())
      .maybeSingle()

    if (txError) {
      return NextResponse.json({ error: txError.message || 'Failed to load transaction' }, { status: 500 })
    }
    if (!tx) {
      return NextResponse.json({ error: 'Transaction not found' }, { status: 404 })
    }

    const { data: community, error: communityError } = await supabase
      .from('p2p_communities')
      .select('owner_wallet_address')
      .eq('id', tx.community_id)
      .maybeSingle()

    if (communityError) {
      return NextResponse.json({ error: communityError.message || 'Failed to load community' }, { status: 500 })
    }

    const isParty =
      walletsMatch(walletAddress, tx.buyer_wallet_address) ||
      walletsMatch(walletAddress, tx.seller_wallet_address)
    const isOwner = walletsMatch(walletAddress, community?.owner_wallet_address)
    if (!isParty && !isOwner) {
      return NextResponse.json({ error: 'Not authorized to read proof images for this transaction' }, { status: 403 })
    }

    const storedBySide: { side: ProofSide; stored: string }[] = []
    if (typeof tx.buyer_proof_image_url === 'string' && tx.buyer_proof_image_url.trim()) {
      storedBySide.push({ side: 'buyer', stored: tx.buyer_proof_image_url })
    }
    if (typeof tx.seller_proof_image_url === 'string' && tx.seller_proof_image_url.trim()) {
      storedBySide.push({ side: 'seller', stored: tx.seller_proof_image_url })
    }

    const requested = Array.isArray(body?.paths)
      ? body.paths
      : body?.path != null
        ? [body.path]
        : storedBySide.map((item) => item.stored)

    if (requested.length === 0) {
      return NextResponse.json({ urls: [] })
    }
    if (requested.length > 2) {
      return NextResponse.json({ error: 'Too many proof image paths' }, { status: 400 })
    }

    const resolved: { stored: string; path: string; side: ProofSide }[] = []
    for (const stored of requested) {
      const path = extractProofObjectPath(stored)
      const match = storedBySide.find((item) => storedProofMatchesPath(item.stored, path || '') || item.stored === stored)
      if (
        !path ||
        !match ||
        !proofPathBelongsToTransaction(path, tx.id, tx.buyer_wallet_address, tx.seller_wallet_address)
      ) {
        return NextResponse.json({ error: 'Not authorized to read this proof image' }, { status: 403 })
      }
      resolved.push({ stored: match.stored, path, side: match.side })
    }

    const urls: { stored: string; path: string; side: ProofSide; signedUrl: string; expiresIn: number }[] = []
    for (const item of resolved) {
      const { data, error } = await supabase.storage
        .from(P2P_TRANSACTION_PROOFS_BUCKET)
        .createSignedUrl(item.path, P2P_TRANSACTION_PROOF_SIGNED_READ_TTL_SECONDS)

      if (error || !data?.signedUrl) {
        return NextResponse.json(
          { error: error?.message || 'Failed to create a signed read URL' },
          { status: 500 }
        )
      }

      urls.push({
        stored: item.stored,
        path: item.path,
        side: item.side,
        signedUrl: data.signedUrl,
        expiresIn: P2P_TRANSACTION_PROOF_SIGNED_READ_TTL_SECONDS,
      })
    }

    return NextResponse.json({ urls })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to create signed URL' }, { status: 500 })
  }
}
