'use client'

import { getEvmEip1193Provider } from '@/lib/clientGaslessSend'

async function signWalletMessage(address: string, message: string): Promise<string> {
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

async function walletPost(body: Record<string, unknown>) {
  const res = await fetch('/api/p2p-wallet', {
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

export async function ensureP2pWalletSession(
  wallet: string,
  signMessage?: (message: string) => Promise<string>,
): Promise<void> {
  if (sessionInFlight && sessionInFlightKey === wallet) {
    await sessionInFlight
    return
  }

  sessionInFlightKey = wallet
  sessionInFlight = (async () => {
    const probe = await walletPost({ type: 'session_status', wallet })
    if (probe.res.ok) return
    if (probe.res.status !== 401) {
      throw new Error(probe.data.error || 'Could not verify wallet')
    }

    const challenge = await walletPost({ type: 'challenge', wallet })
    if (!challenge.res.ok) {
      throw new Error(challenge.data.error || 'Could not start wallet verification')
    }

    const signature = signMessage
      ? await signMessage(challenge.data.message)
      : await signWalletMessage(wallet, challenge.data.message)
    const session = await walletPost({
      type: 'session',
      wallet,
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

export async function p2pWalletFetch(
  wallet: string,
  url: string,
  body: Record<string, unknown>,
  signMessage?: (message: string) => Promise<string>,
) {
  await ensureP2pWalletSession(wallet, signMessage)
  const send = () => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ ...body, wallet_address: wallet }),
  })

  const first = await send()
  if (first.status === 401) {
    await ensureP2pWalletSession(wallet, signMessage)
    return send()
  }
  return first
}
