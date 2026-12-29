export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { alchemyActivities, readVerifiedAlchemyWebhook } from '@/lib/alchemyWebhook'

export async function POST(req: Request) {
  try {
    const verified = await readVerifiedAlchemyWebhook(req, 'BASE_WEBHOOK_SECRET')
    if (!verified.ok) {
      return NextResponse.json({ error: verified.error }, { status: verified.status })
    }

    const { type, event } = verified.payload
    if (type === 'ADDRESS_ACTIVITY') {
      const treasury = process.env.TREASURY_WALLET?.toLowerCase()
      const main = process.env.MAIN_WALLET?.toLowerCase()
      for (const activity of alchemyActivities(verified.payload)) {
        const toAddress = typeof activity.toAddress === 'string' ? activity.toAddress.toLowerCase() : ''
        const fromAddress = typeof activity.fromAddress === 'string' ? activity.fromAddress.toLowerCase() : ''
        const watched = [treasury, main].filter(Boolean)
        if (watched.includes(toAddress) || watched.includes(fromAddress)) {
          console.log('Base wallet activity', {
            hash: activity.hash,
            network: event.network,
          })
        }
      }
    }

    return NextResponse.json({
      success: true,
      chain: 'base',
      message: 'Webhook processed successfully',
    })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
