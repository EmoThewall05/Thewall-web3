import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import {
  P2P_KYC_BUCKET,
  P2P_KYC_MAX_BYTES,
  detectImageMimeFromBytes,
  extractKycObjectPath,
  isAllowedKycMimeType,
  kycPathBelongsToWallet,
} from '@/lib/p2pKycDocuments'
import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const walletAddress = requireVerifiedP2pWallet(request, body?.wallet_address)
    if (!walletAddress) {
      return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
    }

    const path = extractKycObjectPath(body?.path)
    if (!path || !kycPathBelongsToWallet(path, walletAddress)) {
      return NextResponse.json({ error: 'Invalid KYC document path' }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const { data: info, error: infoError } = await supabase.storage.from(P2P_KYC_BUCKET).info(path)
    if (infoError || !info) {
      return NextResponse.json({ error: 'Uploaded KYC document was not found' }, { status: 400 })
    }

    const size = typeof info.size === 'number' ? info.size : 0
    if (size <= 0 || size > P2P_KYC_MAX_BYTES) {
      await supabase.storage.from(P2P_KYC_BUCKET).remove([path])
      return NextResponse.json({ error: 'Each KYC image must be 5 MB or smaller' }, { status: 400 })
    }

    const { data: file, error: downloadError } = await supabase.storage.from(P2P_KYC_BUCKET).download(path)
    if (downloadError || !file) {
      return NextResponse.json({ error: 'Failed to verify the uploaded KYC document' }, { status: 500 })
    }

    const bytes = new Uint8Array(await file.arrayBuffer())
    const detectedMime = detectImageMimeFromBytes(bytes)
    const storedMime = String(info.contentType || '').toLowerCase()

    if (!detectedMime || (storedMime && isAllowedKycMimeType(storedMime) && storedMime !== detectedMime && !isHeicFamily(storedMime, detectedMime))) {
      await supabase.storage.from(P2P_KYC_BUCKET).remove([path])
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
