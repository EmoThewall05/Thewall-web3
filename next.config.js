/** @type {import('next').NextConfig} */
const nextConfig = {
  // ✅ This fixes the "multiple lockfiles / workspace root" warning
  outputFileTracingRoot: __dirname,

  webpack: (config) => {
    config.resolve.fallback = {
      ...config.resolve.fallback,
      'pino-pretty': false,
      'porto/internal': false,
      'porto': false,
      'crypto': false,
      '@x402/evm/upto/client': false,
      '@x402/evm/exact/client': false,
      '@x402/core/client': false,
      '@x402/svm/exact/client': false,
      '@x402/evm': false,
      'accounts': false,
      '@farcaster/miniapp-sdk': false,
    }
    return config
  },

  async headers() {
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://auth.privy.io https://*.privy.io",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://fonts.gstatic.com",
      "connect-src 'self' https://*.alchemy.com https://*.supabase.co wss://*.supabase.co https://li.quest https://api.1inch.dev https://auth.privy.io https://*.privy.io https://*.walletconnect.com https://*.walletconnect.org https://*.reown.com https://*.web3modal.org https://challenges.cloudflare.com https://api.coingecko.com https://mempool.space",
      "frame-src 'self' https://challenges.cloudflare.com https://auth.privy.io https://*.privy.io https://*.walletconnect.com https://*.reown.com https://verify.walletconnect.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy-Report-Only', value: csp },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-cache, no-store, must-revalidate',
          },
          {
            key: 'Content-Type',
            value: 'application/javascript; charset=utf-8',
          },
          {
            key: 'Service-Worker-Allowed',
            value: '/',
          },
        ],
      },
    ]
  },
}

module.exports = nextConfig
