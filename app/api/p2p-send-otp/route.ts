import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedP2pWallet, readVerifiedP2pWallet } from '@/lib/p2pWalletSession'
import { readRateLimited } from '@/lib/readRateLimit'

const otpHits = new Map<string, number[]>()

function otpLimited(key: string): boolean {
  const now = Date.now()
  const recent = (otpHits.get(key) || []).filter((t) => now - t < 15 * 60_000)
  if (recent.length >= 3) {
    otpHits.set(key, recent)
    return true
  }
  recent.push(now)
  otpHits.set(key, recent)
  return false
}

export async function POST(req: NextRequest) {
  try {
    if (readRateLimited(req)) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    const body = await req.json()
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const wallet = typeof body?.wallet === 'string' ? body.wallet : readVerifiedP2pWallet(req)
    if (!email || !email.includes('@') || email.length > 120) {
      return NextResponse.json({ error: 'Valid email required' }, { status: 400 })
    }
    if (!wallet || !requireVerifiedP2pWallet(req, wallet)) {
      return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
    }
    if (otpLimited(email) || otpLimited(wallet)) {
      return NextResponse.json({ error: 'Too many codes requested. Try again later.' }, { status: 429 })
    }

    const guardKey = process.env.THEWALL_P2P_GUARD_KEY?.trim()
    if (!guardKey) {
      return NextResponse.json({ error: 'OTP service is not configured' }, { status: 503 })
    }

    const res = await fetch('https://emowall-guardian.meradivin.workers.dev/send-otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Guard-Key': guardKey,
      },
      body: JSON.stringify({ email }),
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok && !data.error) {
      return NextResponse.json({ error: `OTP service error (${res.status})` }, { status: res.status })
    }
    return NextResponse.json(data, { status: res.status })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
