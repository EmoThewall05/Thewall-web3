'use client'

import { useEffect, useState } from 'react'
import { GASLESS_CHAINS, GASLESS_CHAIN_COUNT, GASLESS_CONSENT_STORAGE_KEY } from '@/lib/gasless'

function readableChainColor(color: string): string {
  const hex = color.replace('#', '')
  if (hex.length !== 6) return color
  const r = Number.parseInt(hex.slice(0, 2), 16)
  const g = Number.parseInt(hex.slice(2, 4), 16)
  const b = Number.parseInt(hex.slice(4, 6), 16)
  const perceived = 0.299 * r + 0.587 * g + 0.114 * b
  return perceived < 55 ? '#e8f4fd' : color
}

export default function GaslessConsentBanner() {
  const [mounted, setMounted] = useState(false)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    setMounted(true)
    try {
      setVisible(localStorage.getItem(GASLESS_CONSENT_STORAGE_KEY) !== 'accepted')
    } catch {
      setVisible(true)
    }
  }, [])

  const accept = () => {
    try {
      localStorage.setItem(GASLESS_CONSENT_STORAGE_KEY, 'accepted')
    } catch {}
    setVisible(false)
  }

  if (!mounted || !visible) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gasless-consent-title"
      className="gasless-consent-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        background: 'rgba(3,5,8,0.82)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: '12px',
        backdropFilter: 'blur(8px)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 460,
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          background: 'linear-gradient(180deg, rgba(12,21,32,0.98), rgba(7,13,20,0.98))',
          border: '1px solid rgba(0,179,247,0.35)',
          borderRadius: 18,
          padding: '16px 14px 14px',
          boxShadow: '0 0 60px rgba(0,179,247,0.12), inset 0 0 24px rgba(0,179,247,0.04)',
          fontFamily: 'var(--font-mono)',
          color: 'var(--text)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexShrink: 0 }}>
          <span style={{ fontSize: '1.3rem' }}>⬡</span>
          <div>
            <div id="gasless-consent-title" style={{ color: 'var(--cyan)', fontWeight: 700, letterSpacing: '0.08em', fontSize: '0.88rem' }}>
              GASLESS TRANSACTIONS
            </div>
            <div style={{ color: 'var(--text-dim)', fontSize: '0.66rem', marginTop: 2 }}>
              TheWall Web3 · {GASLESS_CHAIN_COUNT} networks
            </div>
          </div>
        </div>

        <p style={{ fontSize: '0.7rem', lineHeight: 1.45, color: 'var(--text-dim)', marginBottom: 10, flexShrink: 0 }}>
          TheWall Web3 supports <span style={{ color: 'var(--cyan)' }}>Gasless Transactions</span> on{' '}
          <span style={{ color: '#00ff88' }}>{GASLESS_CHAIN_COUNT} networks</span>. Eligible sends can be sponsored
          so you do not need native gas on those chains.
        </p>

        <div style={{ fontSize: '0.6rem', letterSpacing: '0.1em', color: 'var(--text-muted)', marginBottom: 6, flexShrink: 0 }}>
          SUPPORTED NETWORKS
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 5,
            overflowY: 'auto',
            minHeight: 0,
            flex: 1,
            paddingBottom: 4,
          }}
        >
          {GASLESS_CHAINS.map(chain => (
            <div
              key={chain.id}
              title={`${chain.label} (${chain.symbol})`}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 1,
                padding: '6px 3px',
                borderRadius: 10,
                border: '1px solid var(--border)',
                background: `radial-gradient(circle at 50% 20%, ${chain.color}22, var(--bg3))`,
              }}
            >
              <span style={{ fontSize: '0.92rem', lineHeight: 1 }}>{chain.emoji}</span>
              <span style={{ fontSize: '0.58rem', fontWeight: 700, color: readableChainColor(chain.color) }}>{chain.id}</span>
              <span style={{ fontSize: '0.48rem', color: 'var(--text-dim)', textAlign: 'center', lineHeight: 1.15 }}>
                {chain.label}
              </span>
            </div>
          ))}
        </div>

        <div style={{ paddingTop: 10, borderTop: '1px solid var(--border)', marginTop: 10, flexShrink: 0 }}>
          <p style={{ fontSize: '0.64rem', lineHeight: 1.45, color: 'var(--text-dim)', marginBottom: 10 }}>
            By continuing, you acknowledge that gasless transactions are sponsored via TheWall Web3&apos;s relayer
            and Alchemy Gas Manager where eligible, and are subject to policy limits. If sponsorship is unavailable,
            declined, or the network is unsupported, standard network fees apply and are paid by your wallet.
          </p>

          <button
            onClick={accept}
            style={{
              width: '100%',
              padding: '12px',
              border: 'none',
              borderRadius: 10,
              background: 'var(--cyan)',
              color: '#000',
              fontFamily: 'var(--font-mono)',
              fontWeight: 700,
              fontSize: '0.8rem',
              letterSpacing: '0.04em',
              cursor: 'pointer',
            }}
          >
            I Understand & Continue
          </button>
        </div>
      </div>
      <style>{`
        @media (min-width: 640px) {
          .gasless-consent-overlay {
            align-items: center !important;
          }
        }
      `}</style>
    </div>
  )
}
