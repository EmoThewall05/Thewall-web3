import { NextRequest, NextResponse } from 'next/server'
import { FREE_FEE_PCT, getFeeTier } from '@/lib/feeTier'
import { getUsdValue } from '@/lib/priceFeed'
import { clampSlippage, fromBaseUnits, toBaseUnits, tradeRateLimited } from '@/lib/tradeRateLimit'

const LIFI = 'https://li.quest/v1'
const CHAINS: Record<string, number> = { ETH: 1, ARB: 42161, OP: 10, BASE: 8453, BNB: 56, POL: 137, MATIC: 137 }
const CHAIN_LABELS: Record<number, string> = { 1: 'Ethereum', 42161: 'Arbitrum', 10: 'OP Mainnet', 8453: 'Base', 56: 'BNB Chain', 137: 'Polygon' }
const NATIVE = '0x0000000000000000000000000000000000000000'
const PREVIEW_FROM_ADDRESS = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'
const EVM_ADDRESS = /^0x[a-fA-F0-9]{40}$/

const TOKENS: Record<string, Record<string, string>> = {
  USDC: {
    '1': '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    '10': '0x0b2c639c533813f4aa9d7837caf62653d097ff85',
    '56': '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
    '137': '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359',
    '8453': '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    '42161': '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
  },
  USDT: {
    '1': '0xdac17f958d2ee523a2206206994597c13d831ec7',
    '10': '0x94b008aa00579c1307b0ef2c499ad98a8ce58e58',
    '56': '0x55d398326f99059ff775485246999027b3197955',
    '137': '0xc2132d05d31c914a87c6611c10748aeb04b58e8f',
    '8453': '0xfde4c96c8593536e31f229ea8f37b2ada2699bb2',
    '42161': '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
  },
}

function isEvmAddress(value: unknown): value is string {
  return typeof value === 'string' && EVM_ADDRESS.test(value)
}

function tokenDecimals(sym: string, chainId: number): number {
  if (sym === 'USDC' || sym === 'USDT') return chainId === 56 ? 18 : 6
  return 18
}

function getAddr(sym: string, chainId: number): string | null {
  if (sym === 'ETH' || sym === 'BNB' || sym === 'POL' || sym === 'MATIC') return NATIVE
  if (sym === 'USDC' || sym === 'USDT') return TOKENS[sym]?.[String(chainId)] || null
  return null
}

function lifiHeaders(): HeadersInit {
  const key = process.env.LIFI_API_KEY?.trim()
  return key ? { 'x-lifi-api-key': key } : {}
}

export async function POST(req: NextRequest) {
  try {
    if (tradeRateLimited(req)) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    const body = await req.json()
    const { action, fromChain, toChain, fromToken, toToken, amount, fromAddress, slippage, txHash } = body

    if (action === 'status') {
      if (!txHash || !fromChain) return NextResponse.json({ error: 'Missing status params' }, { status: 400 })
      const fromId = CHAINS[fromChain]
      const toId = toChain ? CHAINS[toChain] : undefined
      if (!fromId) return NextResponse.json({ error: 'Unsupported chain' }, { status: 400 })
      const params = new URLSearchParams({ txHash, fromChain: String(fromId) })
      if (toId) params.set('toChain', String(toId))
      const res = await fetch(`${LIFI}/status?${params}`, { headers: lifiHeaders() })
      const data = await res.json().catch(() => ({}))
      if (res.status === 404) {
        return NextResponse.json({ success: true, status: 'NOT_FOUND', message: 'Bridge status is not available yet' })
      }
      if (!res.ok) return NextResponse.json({ error: data.message || 'Bridge status failed' }, { status: 400 })
      return NextResponse.json({
        success: true,
        status: data.status || 'PENDING',
        substatus: data.substatus || null,
        message: data.substatusMessage || null,
        receivingTxHash: data.receiving?.txHash || null,
        explorerLink: data.lifiExplorerLink || null,
      })
    }

    if (!fromChain || !toChain || !fromToken || !toToken || !amount) {
      return NextResponse.json({ error: 'Missing params' }, { status: 400 })
    }

    const fromId = CHAINS[fromChain], toId = CHAINS[toChain]
    if (!fromId || !toId) return NextResponse.json({ error: 'Unsupported chain' }, { status: 400 })
    if (fromId === toId) return NextResponse.json({ error: 'Choose two different chains' }, { status: 400 })

    const fromTokenAddr = getAddr(fromToken, fromId)
    const toTokenAddr = getAddr(toToken, toId)
    if (!fromTokenAddr || !toTokenAddr) {
      return NextResponse.json({ error: `Token ${!fromTokenAddr ? fromToken : toToken} is not supported on this chain` }, { status: 400 })
    }

    const decimalsIn = tokenDecimals(fromToken, fromId)
    const decimalsOut = tokenDecimals(toToken, toId)
    let amtWei = ''
    try { amtWei = toBaseUnits(String(amount), decimalsIn) } catch { return NextResponse.json({ error: 'Invalid amount' }, { status: 400 }) }

    const connectedAddress = isEvmAddress(fromAddress) ? fromAddress : null
    if (action === 'execute' && !connectedAddress) {
      return NextResponse.json({ error: 'Connect a wallet to execute this bridge' }, { status: 400 })
    }
    const quoteFromAddress = connectedAddress || PREVIEW_FROM_ADDRESS
    const slip = clampSlippage(slippage)

    const params = new URLSearchParams({
      fromChain: String(fromId),
      toChain: String(toId),
      fromToken: fromTokenAddr,
      toToken: toTokenAddr,
      fromAmount: amtWei,
      fromAddress: quoteFromAddress,
      toAddress: quoteFromAddress,
      slippage: String(slip / 100),
    })
    const res = await fetch(`${LIFI}/quote?${params}`, { headers: lifiHeaders() })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || (data.message && !data.estimate) || !data.estimate?.toAmount) {
      return NextResponse.json({ error: data.message || 'Bridge quote failed' }, { status: 400 })
    }

    const toAmount = fromBaseUnits(String(data.estimate.toAmount), decimalsOut)
    const toAmountMin = fromBaseUnits(String(data.estimate.toAmountMin || data.estimate.toAmount), decimalsOut)
    const lifiFees = (data.estimate.feeCosts || []).reduce((s: number, f: { amountUSD?: string }) => s + parseFloat(f.amountUSD || '0'), 0)

    const stableSymbols = ['USDC', 'USDT']
    const usdValue = stableSymbols.includes(fromToken) ? Number(amount) : await getUsdValue(fromToken, amount)
    let feePercent = FREE_FEE_PCT, isPremium = false
    try {
      ({ feePercent, isPremium } = await getFeeTier(connectedAddress, usdValue))
    } catch {}
    const platformFeeAmount = Number(amount) * (feePercent / 100)
    const bridgeTool = data.toolDetails?.name || data.tool || 'LI.FI'
    const native = fromTokenAddr === NATIVE

    return NextResponse.json({
      success: true,
      quote: {
        fromChain, toChain, fromToken, toToken, amount, toAmount, toAmountMin,
        estimatedTime: `${Math.ceil((data.estimate.executionDuration || 60) / 60)} min`,
        feesUsd: lifiFees.toFixed(2),
        bridge: bridgeTool,
        route: `${fromChain}(${fromToken}) → LiFi → ${toChain}(${toToken})`,
        preview: !connectedAddress,
        slippage: slip,
        chainId: fromId,
        network: CHAIN_LABELS[fromId] || fromChain,
        quotedAt: Date.now(),
        fromAmountWei: amtWei,
        tokenAddress: fromTokenAddr,
        approvalAddress: native ? null : (data.estimate.approvalAddress || null),
        native,
        platformFee: { amount: platformFeeAmount.toFixed(8), feePercent, isPremium, treasury: '0x36F0C4Ce3ed7DbfeF2037b6275BFB3096B5e699F' },
      },
      transactionRequest: connectedAddress ? data.transactionRequest : undefined,
    })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
