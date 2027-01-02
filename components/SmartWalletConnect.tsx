'use client'

import { useEffect } from 'react'
import { usePrivy, useWallets } from '@privy-io/react-auth'
import { useStandardWallets, useCreateWallet } from '@privy-io/react-auth/solana'

interface SmartWalletConnectProps {
  onConnect: (address: string, email?: string, solanaAddress?: string) => void
  className?: string
  label?: string
}

export default function SmartWalletConnect({
  onConnect,
  className,
  label = 'Launch Smart Wallet',
}: SmartWalletConnectProps) {
  const { ready, authenticated, user, login } = usePrivy()
  const { wallets } = useWallets()
  const { wallets: solanaWallets } = useStandardWallets()
  const { createWallet: createSolanaWallet } = useCreateWallet()

  useEffect(() => {
    if (ready && authenticated && wallets.length > 0 && solanaWallets.length === 0) {
      createSolanaWallet().catch(() => {})
      return
    }
    if (ready && authenticated && wallets.length > 0 && solanaWallets.length > 0) {
      const embeddedWallet = wallets.find(w => w.walletClientType === 'privy') || wallets[0]
      const solanaWallet = solanaWallets[0]
      const solanaAddress = solanaWallet?.accounts?.[0]?.address
      if (embeddedWallet?.address && solanaAddress) {
        fetch('/api/wallet/track-signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address: embeddedWallet.address }),
        }).catch(() => {})
        onConnect(embeddedWallet.address, user?.email?.address, solanaAddress)
      }
    }
  }, [ready, authenticated, wallets, solanaWallets, user])

  return (
    <button
      id="smart-wallet-connect-btn"
      type="button"
      className={className}
      onClick={() => {
        try {
          login()
        } catch (e: any) {
          alert('Smart Wallet Error: ' + (e?.message || String(e)))
        }
      }}
      style={
        className
          ? undefined
          : {
              width: '100%',
              padding: '12px 16px',
              borderRadius: 12,
              fontWeight: 700,
              border: 'none',
              background: 'transparent',
              color: '#04120b',
              cursor: 'pointer',
              fontSize: '0.9rem',
            }
      }
    >
      <span>{ready ? label : 'Initializing Vault...'}</span>
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M5 12h14" />
        <path d="m12 5 7 7-7 7" />
      </svg>
    </button>
  )
}
