import { NextRequest, NextResponse } from 'next/server'
import { readVerifiedP2pWallet } from '@/lib/p2pWalletSession'
import { readRateLimited } from '@/lib/readRateLimit'

export async function POST(req: NextRequest) {
  try {
    if (readRateLimited(req)) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    const body = await req.json()
    const transactionId = typeof body?.transaction_id === 'string' ? body.transaction_id : ''
    if (!transactionId || transactionId.length > 80) {
      return NextResponse.json({ error: 'transaction_id required' }, { status: 400 })
    }
    if (!readVerifiedP2pWallet(req)) {
      return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
    }

    const guardKey = process.env.THEWALL_P2P_GUARD_KEY?.trim()
    if (!guardKey) {
      return NextResponse.json({ error: 'Verification service is not configured' }, { status: 503 })
    }

    const res = await fetch('https://emowall-guardian.meradivin.workers.dev/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Guard-Key': guardKey,
      },
      body: JSON.stringify({ transaction_id: transactionId }),
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok && !data.error) {
      return NextResponse.json({ error: `Verification service error (${res.status})` }, { status: res.status })
    }
    return NextResponse.json(data, { status: res.status })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
