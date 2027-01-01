import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedP2pWallet } from '@/lib/p2pWalletSession'
import { readRateLimited } from '@/lib/readRateLimit'

export async function POST(req: NextRequest) {
  try {
    if (readRateLimited(req)) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    const body = await req.json()
    const wallet = typeof body?.wallet_address === 'string' ? body.wallet_address : ''
    const message = typeof body?.message === 'string' ? body.message.trim() : ''
    if (!wallet || !message || message.length > 2000) {
      return NextResponse.json({ error: 'wallet_address and message required' }, { status: 400 })
    }
    if (!requireVerifiedP2pWallet(req, wallet)) {
      return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
    }

    const guardKey = process.env.THEWALL_P2P_GUARD_KEY?.trim()
    if (!guardKey) {
      return NextResponse.json({ error: 'P2P chat service is not configured' }, { status: 503 })
    }

    const res = await fetch('https://thewall-p2p-guard.meradivin.workers.dev', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Guard-Key': guardKey,
      },
      body: JSON.stringify({ wallet_address: wallet, message }),
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok && !data.error) {
      return NextResponse.json({ error: `Support service error (${res.status})` }, { status: res.status })
    }
    return NextResponse.json(data, { status: res.status })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
