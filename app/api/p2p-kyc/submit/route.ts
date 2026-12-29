import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import {
  extractKycObjectPath,
  kycPathBelongsToWallet,
} from '@/lib/p2pKycDocuments'
import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ID_TYPES = new Set(['passport', 'driving_license', 'national_id'])

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const walletAddress = requireVerifiedP2pWallet(request, body?.wallet_address)
    if (!walletAddress) {
      return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
    }

    const fullName = typeof body?.full_name === 'string' ? body.full_name.trim() : ''
    const idType = typeof body?.id_type === 'string' ? body.id_type.trim() : ''
    const idNumber = typeof body?.id_number === 'string' ? body.id_number.trim() : ''
    const idPath = extractKycObjectPath(body?.id_document_url)
    const selfiePath = extractKycObjectPath(body?.selfie_url)

    if (!fullName || !idNumber || !ID_TYPES.has(idType)) {
      return NextResponse.json({ error: 'Please fill all fields and upload both documents' }, { status: 400 })
    }
    if (!idPath || !kycPathBelongsToWallet(idPath, walletAddress) || !idPath.startsWith('id/')) {
      return NextResponse.json({ error: 'ID document path does not belong to this wallet' }, { status: 403 })
    }
    if (!selfiePath || !kycPathBelongsToWallet(selfiePath, walletAddress) || !selfiePath.startsWith('selfie/')) {
      return NextResponse.json({ error: 'Selfie path does not belong to this wallet' }, { status: 403 })
    }

    const supabase = getSupabaseAdmin()
    const { data, error } = await supabase.rpc('submit_owner_kyc', {
      p_wallet_address: walletAddress,
      p_full_name: fullName,
      p_id_type: idType,
      p_id_number: idNumber,
      p_id_document_url: idPath,
      p_selfie_url: selfiePath,
    })

    if (error) {
      return NextResponse.json({ error: error.message || 'KYC submission failed' }, { status: 500 })
    }

    return NextResponse.json({ success: true, id: data })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'KYC submission failed' }, { status: 500 })
  }
}
