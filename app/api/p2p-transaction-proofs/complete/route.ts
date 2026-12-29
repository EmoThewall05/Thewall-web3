import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import {
  P2P_TRANSACTION_PROOF_MAX_BYTES,
  P2P_TRANSACTION_PROOFS_BUCKET,
  detectImageMimeFromBytes,
  extractProofObjectPath,
  isAllowedProofMimeType,
  isTransactionId,
  proofPathBelongsToWallet,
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

    const path = extractProofObjectPath(body?.path)
    if (!path || !proofPathBelongsToWallet(path, body.transaction_id.trim(), walletAddress)) {
      return NextResponse.json({ error: 'Invalid proof image path' }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const { data: tx, error: txError } = await supabase
      .from('p2p_transactions')
      .select('id, buyer_wallet_address, seller_wallet_address')
      .eq('id', body.transaction_id.trim())
      .maybeSingle()

    if (txError) {
      return NextResponse.json({ error: txError.message || 'Failed to load transaction' }, { status: 500 })
    }
    if (!tx) {
      return NextResponse.json({ error: 'Transaction not found' }, { status: 404 })
    }
    if (!walletsMatch(walletAddress, tx.buyer_wallet_address) && !walletsMatch(walletAddress, tx.seller_wallet_address)) {
      return NextResponse.json({ error: 'Not a party to this transaction' }, { status: 403 })
    }

    const { data: info, error: infoError } = await supabase.storage.from(P2P_TRANSACTION_PROOFS_BUCKET).info(path)
    if (infoError || !info) {
      return NextResponse.json({ error: 'Uploaded proof image was not found' }, { status: 400 })
    }

    const size = typeof info.size === 'number' ? info.size : 0
    if (size <= 0 || size > P2P_TRANSACTION_PROOF_MAX_BYTES) {
      await supabase.storage.from(P2P_TRANSACTION_PROOFS_BUCKET).remove([path])
      return NextResponse.json({ error: 'Each proof image must be 5 MB or smaller' }, { status: 400 })
    }

    const { data: file, error: downloadError } = await supabase.storage.from(P2P_TRANSACTION_PROOFS_BUCKET).download(path)
    if (downloadError || !file) {
      return NextResponse.json({ error: 'Failed to verify the uploaded proof image' }, { status: 500 })
    }

    const bytes = new Uint8Array(await file.arrayBuffer())
    const detectedMime = detectImageMimeFromBytes(bytes)
    const storedMime = String(info.contentType || '').toLowerCase()

    if (!detectedMime || (storedMime && isAllowedProofMimeType(storedMime) && storedMime !== detectedMime && !isHeicFamily(storedMime, detectedMime))) {
      await supabase.storage.from(P2P_TRANSACTION_PROOFS_BUCKET).remove([path])
      return NextResponse.json({ error: 'Uploaded file is not a supported image' }, { status: 400 })
    }

    return NextResponse.json({ path, contentType: detectedMime, size })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to verify upload' }, { status: 500 })
  }
}

function isHeicFamily(stored: string, detected: string): boolean {
  const heic = new Set(['image/heic', 'image/heif'])
  return heic.has(stored) && heic.has(detected)
}
