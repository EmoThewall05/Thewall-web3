'use client'

import { useEffect, useState } from 'react'
import { getEvmEip1193Provider } from '@/lib/clientGaslessSend'
import { useWallets } from '@privy-io/react-auth'

async function signWalletMessage(opts: {
  address: string
  walletType?: 'smart' | 'external'
  message: string
  privyWallet?: { getEthereumProvider: () => Promise<any> } | null
}): Promise<string> {
  if (opts.address.startsWith('0x')) {
    const provider = await getEvmEip1193Provider({
      walletType: opts.walletType,
      privyWallet: opts.privyWallet || null,
    })
    const hex = '0x' + Array.from(new TextEncoder().encode(opts.message))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    return provider.request({ method: 'personal_sign', params: [hex, opts.address] })
  }

  const solana = (window as any).solana
  if (!solana?.signMessage) throw new Error('Connect a wallet that can sign this message')
  const signed = await solana.signMessage(new TextEncoder().encode(opts.message), 'utf8')
  const bytes: Uint8Array = signed?.signature || signed
  let binary = ''
  bytes.forEach((b) => { binary += String.fromCharCode(b) })
  return btoa(binary)
}

async function authorizedPost(body: Record<string, unknown>) {
  const res = await fetch('/api/auth/totp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  })
  const data = await res.json()
  return { res, data }
}

export default function TotpEnrollCard({
  address,
  walletType,
}: {
  address?: string
  walletType?: 'smart' | 'external'
}) {
  const { wallets } = useWallets()
  const [qr, setQr] = useState('')
  const [code, setCode] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  const privyWallet = walletType === 'smart'
    ? (wallets.find((w: any) => w.walletClientType === 'privy' && w.address?.toLowerCase() === address?.toLowerCase())
      || wallets.find((w: any) => w.address?.toLowerCase() === address?.toLowerCase())
      || null)
    : null

  useEffect(() => {
    setQr('')
    setCode('')
    setStatus('')
    setBusy(false)
  }, [address])

  const startEnroll = async () => {
    if (!address) {
      setStatus('Connect a wallet first')
      return
    }
    setBusy(true)
    setStatus('')
    try {
      const challenge = await authorizedPost({ type: 'challenge', wallet: address, action: 'enroll' })
      if (!challenge.res.ok) throw new Error(challenge.data.error || 'Could not start enrollment')
      const signature = await signWalletMessage({
        address,
        walletType,
        message: challenge.data.message,
        privyWallet,
      })
      const enrolled = await authorizedPost({
        type: 'enroll',
        wallet: address,
        challengeToken: challenge.data.challengeToken,
        signature,
      })
      if (!enrolled.res.ok) throw new Error(enrolled.data.error || 'Enrollment failed')
      setQr(enrolled.data.qrImage || '')
      setStatus('Scan the QR code, then confirm with a 6-digit code')
    } catch (err: any) {
      setStatus(err?.message || 'Enrollment failed')
    }
    setBusy(false)
  }

  const confirmEnroll = async () => {
    if (!address) return
    setBusy(true)
    setStatus('')
    try {
      const challenge = await authorizedPost({ type: 'challenge', wallet: address, action: 'confirm' })
      if (!challenge.res.ok) throw new Error(challenge.data.error || 'Could not confirm enrollment')
      const signature = await signWalletMessage({
        address,
        walletType,
        message: challenge.data.message,
        privyWallet,
      })
      const confirmed = await authorizedPost({
        type: 'confirm',
        wallet: address,
        token: code,
        challengeToken: challenge.data.challengeToken,
        signature,
      })
      if (!confirmed.res.ok || !confirmed.data.valid) {
        throw new Error(confirmed.data.error || 'Invalid authenticator code')
      }
      setQr('')
      setCode('')
      setStatus('Authenticator enrolled for this wallet')
    } catch (err: any) {
      setStatus(err?.message || 'Confirmation failed')
    }
    setBusy(false)
  }

  return (
    <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: 14, marginBottom: 12 }}>
      <div style={{ fontSize: '0.82rem', fontFamily: 'var(--font-mono)', color: 'var(--text)', fontWeight: 700, marginBottom: 6 }}>
        🔢 Authenticator
      </div>
      <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginBottom: 10, lineHeight: 1.5 }}>
        Enrollment is bound to this wallet. The server never shows the shared app secret.
      </div>
      {!qr && (
        <button
          onClick={startEnroll}
          disabled={busy || !address}
          style={{ width: '100%', padding: '10px', background: 'var(--cyan-glow)', border: '1px solid var(--cyan)', borderRadius: 8, color: 'var(--cyan)', fontFamily: 'var(--font-mono)', fontSize: '0.78rem', cursor: busy || !address ? 'not-allowed' : 'pointer' }}
        >
          {busy ? 'Waiting for wallet signature…' : 'Set up Authenticator'}
        </button>
      )}
      {qr && (
        <div style={{ textAlign: 'center' }}>
          <img src={qr} width={160} height={160} alt="Authenticator QR" style={{ borderRadius: 8, border: '2px solid #00e5ff' }} />
          <input
            type="text"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            style={{ width: '100%', marginTop: 10, padding: 10, background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)', fontFamily: 'var(--font-mono)', textAlign: 'center', letterSpacing: '0.3em' }}
          />
          <button
            onClick={confirmEnroll}
            disabled={busy || code.length !== 6}
            style={{ width: '100%', marginTop: 8, padding: '10px', background: 'var(--cyan-glow)', border: '1px solid var(--cyan)', borderRadius: 8, color: 'var(--cyan)', fontFamily: 'var(--font-mono)', fontSize: '0.78rem', cursor: busy || code.length !== 6 ? 'not-allowed' : 'pointer' }}
          >
            Confirm authenticator
          </button>
        </div>
      )}
      {status && <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: 8 }}>{status}</div>}
    </div>
  )
}
