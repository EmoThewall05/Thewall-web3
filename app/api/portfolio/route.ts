export const runtime = 'edge'

import { NextRequest, NextResponse } from 'next/server'

const EVM_NETWORKS = ['eth-mainnet', 'base-mainnet', 'polygon-mainnet', 'elysium-mainnet'] as const
const EVM_RPC: Record<(typeof EVM_NETWORKS)[number], string> = {
  'eth-mainnet': 'eth-mainnet',
  'base-mainnet': 'base-mainnet',
  'polygon-mainnet': 'polygon-mainnet',
  'elysium-mainnet': 'elysium-mainnet',
}

function alchemyKey() {
  return process.env.THEWALL_EARTH_MAIN_KEY || process.env.ALCHEMY_API_KEY || ''
}

function solanaKey() {
  return process.env.THEWALL_SOUL_KEY || process.env.ALCHEMY_API_KEY || process.env.THEWALL_EARTH_MAIN_KEY || ''
}

function isEvmAddress(address: string) {
  return /^0x[a-fA-F0-9]{40}$/.test(address)
}

function isSolanaAddress(address: string) {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
}

async function readJson(res: Response) {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    return { error: text?.trim() || `Upstream HTTP ${res.status}` }
  }
}

async function fetchEvmPortfolio(address: string) {
  const key = alchemyKey()
  if (key) {
    try {
      const portfolioRes = await fetch(
        `https://api.g.alchemy.com/data/v1/${key}/assets/tokens/by-address`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            addresses: [{ address, networks: [...EVM_NETWORKS] }],
          }),
        }
      )
      const portfolioData = await readJson(portfolioRes)
      if (portfolioRes.ok && !portfolioData.error) return portfolioData
    } catch {
      // Fall through to per-network RPC reads.
    }
  }

  const publicRpc: Record<(typeof EVM_NETWORKS)[number], string> = {
    'eth-mainnet': 'https://ethereum.publicnode.com',
    'base-mainnet': 'https://base.publicnode.com',
    'polygon-mainnet': 'https://polygon-bor.publicnode.com',
    'elysium-mainnet': 'https://rpc.elysium.kinetiq.xyz',
  }

  const tokens: unknown[] = []
  for (const network of EVM_NETWORKS) {
    const rpcCandidates = [
      ...(key ? [{ url: `https://${EVM_RPC[network]}.g.alchemy.com/v2/${key}`, alchemy: true }] : []),
      { url: publicRpc[network], alchemy: false },
    ]

    let recorded = false
    for (const { url: rpcUrl, alchemy } of rpcCandidates) {
      try {
        const [nativeRes, tokenRes] = await Promise.all([
          fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [address, 'latest'] }),
          }),
          key && alchemy
            ? fetch(rpcUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'alchemy_getTokenBalances', params: [address, 'erc20'] }),
              })
            : Promise.resolve(null),
        ])

        const nativeData = await readJson(nativeRes)
        if (!nativeData.result && nativeData.error) continue

        tokens.push({
          address,
          network,
          tokenAddress: null,
          tokenBalance: nativeData.result || '0x0',
        })

        if (tokenRes) {
          const tokenData = await readJson(tokenRes)
          for (const tb of tokenData.result?.tokenBalances || []) {
            if (tb.tokenBalance && tb.tokenBalance !== '0x0' && tb.tokenBalance !== '0x' + '0'.repeat(64)) {
              tokens.push({
                address,
                network,
                tokenAddress: tb.contractAddress,
                tokenBalance: tb.tokenBalance,
              })
            }
          }
        }
        recorded = true
        break
      } catch {
        // Try the next RPC candidate for this network.
      }
    }

    if (!recorded) {
      tokens.push({
        address,
        network,
        tokenAddress: null,
        tokenBalance: '0x0',
      })
    }
  }

  return { data: { tokens } }
}

async function fetchSolBalance(address: string) {
  const helius = process.env.HELIUS_API_KEY
  const key = solanaKey()
  const rpcUrl = helius
    ? `https://mainnet.helius-rpc.com/?api-key=${helius}`
    : key
      ? `https://solana-mainnet.g.alchemy.com/v2/${key}`
      : 'https://solana.publicnode.com'

  try {
    const solRes = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1,
        method: 'getBalance',
        params: [address],
      }),
    })
    const solData = await readJson(solRes)
    const lamports = solData.result?.value
    return {
      address,
      balance: typeof lamports === 'number' ? (lamports / 1e9).toFixed(4) : '0',
    }
  } catch {
    return { address, balance: '0' }
  }
}

export async function GET(req: NextRequest) {
  const { readRateLimited } = await import('@/lib/readRateLimit')
  if (readRateLimited(req)) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  try {
    const { searchParams } = new URL(req.url)
    const address = (searchParams.get('address') || '').trim()
    const solAddressParam = (searchParams.get('solAddress') || '').trim()

    if (!address) {
      return NextResponse.json({ error: 'Address required' }, { status: 400 })
    }

    const evm = isEvmAddress(address)
    const sol = isSolanaAddress(address)
    if (!evm && !sol) {
      return NextResponse.json({ error: 'Invalid address' }, { status: 400 })
    }
    if (solAddressParam && !isSolanaAddress(solAddressParam)) {
      return NextResponse.json({ error: 'Invalid solAddress' }, { status: 400 })
    }

    const evmData = evm ? await fetchEvmPortfolio(address) : { data: { tokens: [] } }
    const solTarget = sol ? address : solAddressParam
    const solana = solTarget ? await fetchSolBalance(solTarget) : null

    return NextResponse.json({
      address,
      evm: evmData,
      solana,
    })
  } catch {
    return NextResponse.json({
      address: null,
      evm: { data: { tokens: [] } },
      solana: null,
    })
  }
}
