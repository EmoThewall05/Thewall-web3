'use client'

import { useEffect, useRef } from 'react'
import SmartWalletConnect from './SmartWalletConnect'
import styles from './LoginView.module.css'

type ChainStatus = Record<string, 'online' | 'offline' | 'checking'>

interface LoginViewProps {
  chainStatus: ChainStatus
  onConnect: (address: string, email?: string, solanaAddress?: string) => void
}

const FEATURED_CHAINS = [
  { id: 'birth', name: 'Bitcoin', ticker: 'BTC', color: '#f7931a' },
  { id: 'earth', name: 'Ethereum', ticker: 'ETH', color: '#627eea' },
  { id: 'soul', name: 'Solana', ticker: 'SOL', color: '#34d399' },
  { id: 'orbit', name: 'Arbitrum', ticker: 'ARB', color: '#38bdf8' },
  { id: 'moon', name: 'Monad', ticker: 'MON', color: '#f0d77a' },
  { id: 'base', name: 'Base', ticker: 'BASE', color: '#60a5fa' },
]

export default function LoginView({ chainStatus, onConnect }: LoginViewProps) {
  const stageRef = useRef<HTMLElement>(null)
  const targetRef = useRef({ rx: 0, ry: 0, sx: 50, sy: 35 })
  const currentRef = useRef({ rx: 0, ry: 0, sx: 50, sy: 35 })

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) return

    let rafId = 0
    const animate = () => {
      const c = currentRef.current
      const t = targetRef.current
      c.rx += (t.rx - c.rx) * 0.08
      c.ry += (t.ry - c.ry) * 0.08
      c.sx += (t.sx - c.sx) * 0.1
      c.sy += (t.sy - c.sy) * 0.1

      stage.style.setProperty('--tilt-x', `${c.rx.toFixed(2)}deg`)
      stage.style.setProperty('--tilt-y', `${c.ry.toFixed(2)}deg`)
      stage.style.setProperty('--spot-x', `${c.sx.toFixed(1)}%`)
      stage.style.setProperty('--spot-y', `${c.sy.toFixed(1)}%`)
      rafId = requestAnimationFrame(animate)
    }
    rafId = requestAnimationFrame(animate)

    const onPointerMove = (e: PointerEvent) => {
      const rect = stage.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const nx = (e.clientX - rect.left) / rect.width
      const ny = (e.clientY - rect.top) / rect.height
      targetRef.current = {
        rx: (0.5 - ny) * 14,
        ry: (nx - 0.5) * 16,
        sx: Math.max(0, Math.min(100, nx * 100)),
        sy: Math.max(0, Math.min(100, ny * 100)),
      }
    }

    const onPointerLeave = () => {
      targetRef.current = { rx: 0, ry: 0, sx: 50, sy: 35 }
    }

    stage.addEventListener('pointermove', onPointerMove, { passive: true })
    stage.addEventListener('pointerleave', onPointerLeave, { passive: true })

    return () => {
      cancelAnimationFrame(rafId)
      stage.removeEventListener('pointermove', onPointerMove)
      stage.removeEventListener('pointerleave', onPointerLeave)
    }
  }, [])

  const dotColor = (id: string, fallback: string) => {
    const status = chainStatus[id]
    if (status === 'online') return '#34d399'
    if (status === 'offline') return '#fb7185'
    return fallback
  }

  return (
    <main ref={stageRef} className={styles.stage} id="login-stage">
      {/* Ambient volumetric background */}
      <div className={styles.backdropLayer} aria-hidden="true">
        <div className={styles.orbEmerald} />
        <div className={styles.orbGold} />
        <div className={styles.moteField} />
      </div>

      {/* Minimal top header */}
      <header className={styles.topBar}>
        <div className={styles.brandMark}>
          <span className={styles.brandHex}>⬡</span>
          <span>The Wall</span>
        </div>
        <span className={styles.routeTag}>38 Chains · Live</span>
      </header>

      {/* Main editorial split */}
      <div className={styles.container}>
        {/* 3D Orbital Butterfly Vault Stage */}
        <section className={styles.heroColumn} aria-label="The Wall multi-chain vault showcase">
          <div className={styles.orbitViewport}>
            <div className={styles.orbitWorld}>
              <div className={styles.haloFloor} aria-hidden="true" />

              <div className={styles.gyroRingOuter} aria-hidden="true">
                <span className={styles.ringBeaconGold} />
              </div>
              <div className={styles.gyroRingMid} aria-hidden="true">
                <span className={styles.ringBeaconEmerald} />
              </div>
              <div className={styles.gyroRingInner} aria-hidden="true" />

              <div className={styles.emblemFloat}>
                <img
                  src="/butterfly.jpg"
                  alt="The Wall emerald and gold butterfly emblem"
                  className={styles.butterflyImg}
                />
              </div>

              <div className={`${styles.orbitNode} ${styles.nodeBtc}`} aria-hidden="true">
                <span className={styles.nodeDot} style={{ background: dotColor('birth', '#f7931a') }} />
                BTC
              </div>
              <div className={`${styles.orbitNode} ${styles.nodeEth}`} aria-hidden="true">
                <span className={styles.nodeDot} style={{ background: dotColor('earth', '#627eea') }} />
                ETH
              </div>
              <div className={`${styles.orbitNode} ${styles.nodeSol}`} aria-hidden="true">
                <span className={styles.nodeDot} style={{ background: dotColor('soul', '#34d399') }} />
                SOL
              </div>
              <div className={`${styles.orbitNode} ${styles.nodeBase}`} aria-hidden="true">
                <span className={styles.nodeDot} style={{ background: dotColor('base', '#60a5fa') }} />
                BASE
              </div>
            </div>
          </div>

          <div className={styles.headlineBlock}>
            <h1 className={styles.heroTitle}>Your vault across 38 chains.</h1>
            <p className={styles.heroSubtitle}>
              Sign in with email or passkey. Send gasless, swap, bridge, and protect every asset without writing down a seed phrase.
            </p>
          </div>

          {/* Smooth continuous chain marquee */}
          <div className={styles.tickerWrap} aria-label="Supported networks">
            <div className={styles.tickerTrack}>
              {[...FEATURED_CHAINS, ...FEATURED_CHAINS].map((chain, idx) => (
                <span key={`${chain.id}-${idx}`} className={styles.tickerItem}>
                  <span
                    className={styles.statusDot}
                    style={{ background: dotColor(chain.id, chain.color) }}
                  />
                  <span className={styles.tickerName}>{chain.ticker}</span>
                  <span>{chain.name}</span>
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Interactive 3D tilted obsidian-glass login card */}
        <section className={styles.cardPerspective} aria-label="Wallet sign in">
          <div className={styles.vaultCard}>
            <div className={styles.cardSheen} aria-hidden="true" />
            <div className={styles.cardBody}>
              <div className={styles.cardHeader}>
                <span className={styles.cardEyebrow}>Smart Vault Access</span>
                <h2 className={styles.cardTitle}>Enter The Wall</h2>
                <p className={styles.cardDesc}>
                  Create or restore your embedded Ethereum &amp; Solana wallet in seconds using Privy passkey or email verification.
                </p>
              </div>

              <SmartWalletConnect
                onConnect={onConnect}
                className={styles.primaryCta}
                label="Continue with Email or Passkey"
              />

              <div className={styles.metricsRow}>
                <div className={styles.metricItem}>
                  <span className={styles.metricValue}>38</span>
                  <span className={styles.metricLabel}>Networks</span>
                </div>
                <div className={styles.metricItem}>
                  <span className={styles.metricValue}>25</span>
                  <span className={styles.metricLabel}>Gasless</span>
                </div>
                <div className={styles.metricItem}>
                  <span className={styles.metricValue}>0</span>
                  <span className={styles.metricLabel}>Seed Words</span>
                </div>
              </div>

              <div className={styles.securityNote}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
                <span>
                  Non-custodial architecture with transaction simulation and Emowall AI Guardian protection.
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <footer className={styles.footer}>
        ⬡ The Wall · Dwin Universe · IND → DXB
      </footer>
    </main>
  )
}
