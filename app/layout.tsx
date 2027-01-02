import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'

import { WalletProvider } from './context/wallet'
import Providers from './providers'
import SWRegister from './sw-register'
import EmowallAIChatWrapper from '@/components/EmowallAIChatWrapper'
import GaslessConsentBanner from '@/components/GaslessConsentBanner'
import { Analytics } from '@vercel/analytics/next'

export const metadata: Metadata = {
  title: '⬡ THE WALL',
  description: '38-Chain Gasless Web3 Wallet — No Seed Phrase • Emowall AI Guardian',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'TheWall',
  },
  icons: { icon: '/favicon.ico', apple: '/icon-192.png' },
}

export const viewport: Viewport = {
  themeColor: '#FF5500',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="manifest" href="/manifest.json" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <meta name="theme-color" content="#FF5500" />
        {process.env.NODE_ENV === 'development' && (
          <>
            <script src="https://cdn.jsdelivr.net/npm/eruda"></script>
            <script dangerouslySetInnerHTML={{ __html: `eruda.init();` }} />
          </>
        )}
      </head>
      <body className="bg-[#07080B]">
        <Providers>
          <WalletProvider>
            <SWRegister />
            {children}
            <EmowallAIChatWrapper />
            <GaslessConsentBanner />
          </WalletProvider>
        </Providers>
        <Analytics />
      </body>
    </html>
  )
}
