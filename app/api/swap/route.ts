import { NextRequest, NextResponse } from 'next/server'
import { FREE_FEE_PCT, getFeeTier } from '@/lib/feeTier'
import { getUsdValue } from '@/lib/priceFeed'
import { clampSlippage, fromBaseUnits, toBaseUnits, tradeRateLimited } from '@/lib/tradeRateLimit'

const INCH_KEY = process.env.ONEINCH_API_KEY || ''
const LIFI = 'https://li.quest/v1'
const NATIVE = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
const LIFI_NATIVE = '0x0000000000000000000000000000000000000000'
const PREVIEW_FROM_ADDRESS = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'
const CHAIN_IDS: Record<string, number> = { ETH: 1, ARB: 42161, BNB: 56, BASE: 8453 }
const CHAIN_LABELS: Record<number, string> = { 1: 'Ethereum', 42161: 'Arbitrum', 56: 'BNB Chain', 8453: 'Base' }
const NATIVE_SYMBOLS: Record<number, string[]> = {
  1: ['ETH'],
  42161: ['ARB'],
  56: ['BNB'],
  8453: ['BASE'],
}
const CROSS_CHAIN_SYMBOLS = new Set(['SOL', 'BTC', 'ETH', 'ARB', 'BNB', 'BASE', 'OP', 'POL', 'MATIC'])

const TOKEN_MAP: Record<string, Record<string, string>> = {
  USDC: {
    '1': '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    '42161': '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
    '8453': '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    '56': '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  },
  USDT: {
    '1': '0xdac17f958d2ee523a2206206994597c13d831ec7',
    '42161': '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
    '56': '0x55d398326f99059ff775485246999027b3197955',
  },
  ETH: {
    '56': '0x2170ed0880ac9a755fd29b2688956bd959f933f8',
  },
}

function tokenDecimals(sym: string, chainId: number): number {
  if (sym === 'USDC' || sym === 'USDT') return chainId === 56 ? 18 : 6
  return 18
}

function getAddr(sym: string, chainId: number): string {
  if (NATIVE_SYMBOLS[chainId]?.includes(sym)) return NATIVE
  return TOKEN_MAP[sym]?.[String(chainId)] || ''
}

function tokenAvailable(sym: string, chainId: number): boolean {
  return !!getAddr(sym, chainId)
}

function resolveChainId(fromToken: string, toToken: string): number {
  if (CHAIN_IDS[fromToken]) return CHAIN_IDS[fromToken]
  if (CHAIN_IDS[toToken] && tokenAvailable(fromToken, CHAIN_IDS[toToken])) return CHAIN_IDS[toToken]
  return 1
}

function unsupportedPairError(fromToken: string, toToken: string, chainId: number): string {
  if (fromToken === 'EMC' || toToken === 'EMC') return 'EMC swaps are not supported by the swap provider.'
  const unavailableCrossChain = [fromToken, toToken].some((sym) =>
    !tokenAvailable(sym, chainId) && (CROSS_CHAIN_SYMBOLS.has(sym) || !!CHAIN_IDS[sym])
  )
  if (unavailableCrossChain) {
    return `Cross-chain swaps are not supported. Use the Bridge tab to move ${fromToken} to ${toToken}.`
  }
  return `Unsupported swap pair ${fromToken} → ${toToken}`
}

async function inchFetch(url: string) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${INCH_KEY}` }, signal: AbortSignal.timeout(15000) })
  const raw = await res.text()
  let data: any = {}
  try { data = raw ? JSON.parse(raw) : {} } catch { data = { error: raw || 'Swap request failed' } }
  return { res, data }
}

function lifiHeaders(): HeadersInit {
  const key = process.env.LIFI_API_KEY?.trim()
  return key ? { 'x-lifi-api-key': key } : {}
}

function lifiToken(address: string): string {
  return address.toLowerCase() === NATIVE ? LIFI_NATIVE : address
}

async function lifiSwapQuote(opts: {
  chainId: number
  src: string
  dst: string
  amount: string
  fromAddress: string
  slippage: number
}) {
  const params = new URLSearchParams({
    fromChain: String(opts.chainId),
    toChain: String(opts.chainId),
    fromToken: lifiToken(opts.src),
    toToken: lifiToken(opts.dst),
    fromAmount: opts.amount,
    fromAddress: opts.fromAddress,
    toAddress: opts.fromAddress,
    slippage: String(opts.slippage / 100),
  })
  const res = await fetch(`${LIFI}/quote?${params}`, { headers: lifiHeaders(), signal: AbortSignal.timeout(15000) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.estimate?.toAmount || !data.transactionRequest?.to) {
    throw new Error(data.message || 'Swap quote failed')
  }
  return data
}

export async function POST(req: NextRequest) {
  try {
    if (tradeRateLimited(req)) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    const { action, fromToken, toToken, amount, fromAddress, slippage } = await req.json()
    if (!fromToken || !toToken || !amount) return NextResponse.json({ error: 'Missing params' }, { status: 400 })
    if (fromToken === toToken) return NextResponse.json({ error: 'Choose two different tokens' }, { status: 400 })

    const chainId = resolveChainId(fromToken, toToken)
    const src = getAddr(fromToken, chainId)
    const dst = getAddr(toToken, chainId)
    const decimalsIn = tokenDecimals(fromToken, chainId)
    const decimalsOut = tokenDecimals(toToken, chainId)
    let amtWei = ''
    try { amtWei = toBaseUnits(String(amount), decimalsIn) } catch { return NextResponse.json({ error: 'Invalid amount' }, { status: 400 }) }

    const connectedAddress = typeof fromAddress === 'string' && /^0x[a-fA-F0-9]{40}$/.test(fromAddress) ? fromAddress : null
    const stableSymbols = ['USDC', 'USDT']
    const usdValue = stableSymbols.includes(fromToken) ? Number(amount) : await getUsdValue(fromToken, amount)
    let feePercent = FREE_FEE_PCT, isPremium = false
    try {
      ({ feePercent, isPremium } = await getFeeTier(connectedAddress, usdValue))
    } catch {}

    if (!src || !dst) {
      return NextResponse.json({ error: unsupportedPairError(fromToken, toToken, chainId) }, { status: 400 })
    }
    if (src.toLowerCase() === dst.toLowerCase()) {
      return NextResponse.json({ error: 'Choose two different tokens' }, { status: 400 })
    }

    const slip = clampSlippage(slippage)
    const feeQuery = `fee=${feePercent}&referrer=0x36F0C4Ce3ed7DbfeF2037b6275BFB3096B5e699F`

    if (action === 'quote' || action === 'execute') {
      if (action === 'execute' && !connectedAddress) {
        return NextResponse.json({ error: 'Connect a wallet to swap' }, { status: 400 })
      }

      let toAmount = ''
      let toAmountMin = ''
      let route = `${fromToken} → 1inch V6 → ${toToken}`
      let protocols = '1inch'
      let tx: any = null
      let approvalAddress: string | null = null
      let usedLifi = false

      if (INCH_KEY) {
        const quoteUrl = `https://api.1inch.dev/swap/v6.0/${chainId}/quote?src=${src}&dst=${dst}&amount=${amtWei}&${feeQuery}`
        const quoted = await inchFetch(quoteUrl)
        if (quoted.res.ok && !quoted.data.error && quoted.data.dstAmount) {
          toAmount = fromBaseUnits(String(quoted.data.dstAmount), decimalsOut)
          const minRaw = (BigInt(quoted.data.dstAmount) * BigInt(Math.round((100 - slip) * 100)) / BigInt(10000)).toString()
          toAmountMin = fromBaseUnits(minRaw, decimalsOut)
          if (connectedAddress) {
            const swapUrl = `https://api.1inch.dev/swap/v6.0/${chainId}/swap?src=${src}&dst=${dst}&amount=${amtWei}&from=${connectedAddress}&slippage=${slip}&disableEstimate=false&${feeQuery}`
            const swapped = await inchFetch(swapUrl)
            if (swapped.res.ok && !swapped.data.error && swapped.data.tx?.to && swapped.data.tx?.data) {
              tx = swapped.data.tx
              if (src.toLowerCase() !== NATIVE) {
                const spender = await inchFetch(`https://api.1inch.dev/swap/v6.0/${chainId}/approve/spender`)
                approvalAddress = spender.data?.address || tx.to
              }
            }
          }
        }
      }

      if (!toAmount || (connectedAddress && !tx)) {
        const lifi = await lifiSwapQuote({
          chainId,
          src,
          dst,
          amount: amtWei,
          fromAddress: connectedAddress || PREVIEW_FROM_ADDRESS,
          slippage: slip,
        })
        usedLifi = true
        toAmount = fromBaseUnits(String(lifi.estimate.toAmount), decimalsOut)
        toAmountMin = fromBaseUnits(String(lifi.estimate.toAmountMin || lifi.estimate.toAmount), decimalsOut)
        route = `${fromToken} → LI.FI → ${toToken}`
        protocols = lifi.toolDetails?.name || lifi.tool || 'LI.FI'
        if (connectedAddress) {
          tx = lifi.transactionRequest
          approvalAddress = src.toLowerCase() === NATIVE ? null : (lifi.estimate.approvalAddress || null)
        }
      }

      return NextResponse.json({
        success: true,
        quote: {
          fromToken, toToken, amount, toAmount, toAmountMin,
          priceImpact: 0.2,
          route,
          protocols,
          feePercent, isPremium,
          slippage: slip,
          chainId,
          network: CHAIN_LABELS[chainId] || String(chainId),
          quotedAt: Date.now(),
          fromAmountWei: amtWei,
          tokenAddress: src.toLowerCase() === NATIVE ? LIFI_NATIVE : src,
          approvalAddress,
          native: src.toLowerCase() === NATIVE,
          provider: usedLifi ? 'lifi' : '1inch',
        },
        transactionRequest: tx ? {
          from: connectedAddress,
          to: tx.to,
          data: tx.data,
          value: tx.value || '0',
          gas: tx.gas,
          gasLimit: tx.gasLimit,
        } : undefined,
      })
    }

    if (action === 'simulate') {
      if (!fromAddress) return NextResponse.json({ error: 'Wallet not connected' }, { status: 400 })
      const url = `https://api.1inch.dev/swap/v6.0/${chainId}/swap?src=${src}&dst=${dst}&amount=${amtWei}&from=${fromAddress}&slippage=${slip}&disableEstimate=false&${feeQuery}`
      const { data } = await inchFetch(url)
      if (data.error) return NextResponse.json({ success: true, simOk: false, simError: data.description || data.error })
      return NextResponse.json({ success: true, simOk: true, gas: data.tx?.gas, gasPrice: data.tx?.gasPrice, to: data.tx?.to, feePercent, isPremium })
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
