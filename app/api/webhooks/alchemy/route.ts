export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { alchemyActivities, readVerifiedAlchemyWebhook } from '@/lib/alchemyWebhook'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

function text(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

export async function POST(req: Request) {
  try {
    const verified = await readVerifiedAlchemyWebhook(req)
    if (!verified.ok) {
      return NextResponse.json({ error: verified.error }, { status: verified.status })
    }

    if (verified.payload.type !== 'ADDRESS_ACTIVITY') {
      return NextResponse.json({ ok: true })
    }

    const supabase = getSupabaseAdmin()
    const chain = text(verified.payload.event.network) || 'unknown'
    const rows = alchemyActivities(verified.payload).map((activity) => ({
      activity_type: text(activity.category) || 'ADDRESS_ACTIVITY',
      wallet_address: text(activity.toAddress || activity.to || activity.fromAddress || activity.from),
      from_address: text(activity.fromAddress || activity.from),
      to_address: text(activity.toAddress || activity.to),
      asset: text(activity.asset),
      value: text(activity.value ?? activity.amount),
      tx_hash: text(activity.hash || activity.txHash),
      chain,
      contract_address: text(
        activity.rawContract && typeof activity.rawContract === 'object'
          ? (activity.rawContract as { address?: unknown }).address
          : activity.contractAddress
      ),
      token_id: text(activity.erc721TokenId || activity.tokenId),
      raw_payload: activity,
    }))

    const { error } = await supabase.from('wallet_activity').insert(rows)
    if (error) {
      console.error('Alchemy webhook store failed', { code: error.code, message: error.message })
      return NextResponse.json({ error: 'Could not store webhook activity' }, { status: 500 })
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Alchemy webhook processing failed', {
      message: error instanceof Error ? error.message : 'unknown',
    })
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
  }
}
