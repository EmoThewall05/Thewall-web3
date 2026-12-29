import { NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import {
  P2P_KYC_BUCKET,
  buildKycObjectPath,
  isP2pKycDocumentKind,
  validateKycFileMeta,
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
    if (!isP2pKycDocumentKind(body?.kind)) {
      return NextResponse.json({ error: 'kind must be id or selfie' }, { status: 400 })
    }

    const meta = validateKycFileMeta({
      mimeType: body?.content_type,
      fileSize: body?.file_size,
      fileName: body?.file_name,
    })
    if ('error' in meta) {
      return NextResponse.json({ error: meta.error }, { status: 400 })
    }

    const path = buildKycObjectPath(body.kind, walletAddress, meta.mimeType, randomUUID())
    const supabase = getSupabaseAdmin()
    const { data, error } = await supabase.storage.from(P2P_KYC_BUCKET).createSignedUploadUrl(path)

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
