import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import {
  P2P_KYC_BUCKET,
  P2P_KYC_SIGNED_READ_TTL_SECONDS,
  extractKycObjectPath,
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

    const storedValues = Array.isArray(body?.paths)
      ? body.paths
      : body?.path != null
        ? [body.path]
        : []

    if (storedValues.length === 0) {
      return NextResponse.json({ error: 'path or paths is required' }, { status: 400 })
    }
    if (storedValues.length > 4) {
      return NextResponse.json({ error: 'Too many KYC document paths' }, { status: 400 })
    }

    const resolved: { stored: string; path: string }[] = []
    for (const stored of storedValues) {
      const path = extractKycObjectPath(stored)
      if (!path || !kycPathBelongsToWallet(path, walletAddress)) {
        return NextResponse.json({ error: 'Not authorized to read this KYC document' }, { status: 403 })
      }
      resolved.push({ stored: String(stored), path })
    }

    const supabase = getSupabaseAdmin()
    const urls: { stored: string; path: string; signedUrl: string; expiresIn: number }[] = []

    for (const item of resolved) {
      const { data, error } = await supabase.storage
        .from(P2P_KYC_BUCKET)
        .createSignedUrl(item.path, P2P_KYC_SIGNED_READ_TTL_SECONDS)

      if (error || !data?.signedUrl) {
        return NextResponse.json(
          { error: error?.message || 'Failed to create a signed read URL' },
          { status: 500 }
        )
      }

      urls.push({
        stored: item.stored,
        path: item.path,
        signedUrl: data.signedUrl,
        expiresIn: P2P_KYC_SIGNED_READ_TTL_SECONDS,
      })
    }

    return NextResponse.json({ urls })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to create signed URL' }, { status: 500 })
  }
}
