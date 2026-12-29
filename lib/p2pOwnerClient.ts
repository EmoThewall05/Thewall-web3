'use client'

import { getEvmEip1193Provider } from '@/lib/clientGaslessSend'

async function signOwnerMessage(address: string, message: string): Promise<string> {
  if (address.startsWith('0x')) {
    const provider = await getEvmEip1193Provider({})
    const hex = '0x' + Array.from(new TextEncoder().encode(message))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    return provider.request({ method: 'personal_sign', params: [hex, address] })
  }

  const solana = (window as any).solana
  if (!solana?.signMessage) throw new Error('Connect a wallet that can sign this message')
  const signed = await solana.signMessage(new TextEncoder().encode(message), 'utf8')
  const bytes: Uint8Array = signed?.signature || signed
  let binary = ''
  bytes.forEach((b) => { binary += String.fromCharCode(b) })
  return btoa(binary)
}

async function ownerPost(body: Record<string, unknown>) {
  const res = await fetch('/api/p2p-owner', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { res, data }
}

let sessionInFlight: Promise<void> | null = null
let sessionInFlightKey = ''

export async function ensureP2pOwnerSession(wallet: string, communityId: string): Promise<void> {
  const key = `${wallet}:${communityId}`
  if (sessionInFlight && sessionInFlightKey === key) {
    await sessionInFlight
    return
  }

  sessionInFlightKey = key
  sessionInFlight = (async () => {
    const probe = await ownerPost({ type: 'session_status', wallet, communityId })
    if (probe.res.ok) return
    if (probe.res.status !== 401) {
      throw new Error(probe.data.error || 'Could not verify community owner')
    }

    const challenge = await ownerPost({ type: 'challenge', wallet, communityId })
    if (!challenge.res.ok) {
      throw new Error(challenge.data.error || 'Could not start wallet verification')
    }

    const signature = await signOwnerMessage(wallet, challenge.data.message)
    const session = await ownerPost({
      type: 'session',
      wallet,
      communityId,
      challengeToken: challenge.data.challengeToken,
      signature,
    })
    if (!session.res.ok) {
      throw new Error(session.data.error || 'Wallet signature required')
    }
  })()

  try {
    await sessionInFlight
  } finally {
    sessionInFlight = null
    sessionInFlightKey = ''
  }
}

export async function p2pOwnerRequest<T>(
  wallet: string,
  communityId: string,
  body: Record<string, unknown>,
): Promise<T> {
  await ensureP2pOwnerSession(wallet, communityId)
  const first = await ownerPost({ ...body, wallet, communityId })
  if (first.res.status === 401) {
    await ensureP2pOwnerSession(wallet, communityId)
    const retry = await ownerPost({ ...body, wallet, communityId })
    if (!retry.res.ok) throw new Error(retry.data.error || 'Owner request failed')
    return retry.data as T
  }
  if (!first.res.ok) throw new Error(first.data.error || 'Owner request failed')
  return first.data as T
}
