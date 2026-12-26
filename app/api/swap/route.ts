import { NextRequest, NextResponse } from 'next/server';
import { FREE_FEE_PCT, getFeeTier } from '@/lib/feeTier';
import { getUsdValue } from '@/lib/priceFeed';

const INCH_KEY = process.env.ONEINCH_API_KEY || '';
const NATIVE = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const CHAIN_IDS: Record<string, number> = { ETH: 1, ARB: 42161, BNB: 56, BASE: 8453 };
const NATIVE_SYMBOLS: Record<number, string[]> = {
  1: ['ETH'],
  42161: ['ARB'],
  56: ['BNB'],
  8453: ['BASE'],
};
const CROSS_CHAIN_SYMBOLS = new Set(['SOL', 'BTC', 'ETH', 'ARB', 'BNB', 'BASE', 'OP', 'POL', 'MATIC']);

// Same-chain ERC-20s. Native gas tokens are resolved separately per chain.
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
};

function tokenDecimals(sym: string, chainId: number): number {
  if (sym === 'USDC' || sym === 'USDT') return chainId === 56 ? 18 : 6;
  return 18;
}

function getAddr(sym: string, chainId: number): string {
  if (NATIVE_SYMBOLS[chainId]?.includes(sym)) return NATIVE;
  return TOKEN_MAP[sym]?.[String(chainId)] || '';
}

function tokenAvailable(sym: string, chainId: number): boolean {
  return !!getAddr(sym, chainId);
}

function resolveChainId(fromToken: string, toToken: string): number {
  if (CHAIN_IDS[fromToken]) return CHAIN_IDS[fromToken];
  if (CHAIN_IDS[toToken] && tokenAvailable(fromToken, CHAIN_IDS[toToken])) return CHAIN_IDS[toToken];
  return 1;
}

function unsupportedPairError(fromToken: string, toToken: string, chainId: number): string {
  const unavailableCrossChain = [fromToken, toToken].some((sym) =>
    !tokenAvailable(sym, chainId) && (CROSS_CHAIN_SYMBOLS.has(sym) || !!CHAIN_IDS[sym])
  );
  if (unavailableCrossChain) {
    return `Cross-chain swaps are not supported. Use the Bridge tab to move ${fromToken} to ${toToken}.`;
  }
  return `Unsupported swap pair ${fromToken} → ${toToken}`;
}

export async function POST(req: NextRequest) {
  try {
    const { action, fromToken, toToken, amount, fromAddress } = await req.json();
    if (!fromToken || !toToken || !amount) return NextResponse.json({ error: 'Missing params' }, { status: 400 });
    if (fromToken === toToken) return NextResponse.json({ error: 'Choose two different tokens' }, { status: 400 });

    const parsedAmount = parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return NextResponse.json({ error: 'Invalid amount' }, { status: 400 });
    }

    const chainId = resolveChainId(fromToken, toToken);
    const src = getAddr(fromToken, chainId);
    const dst = getAddr(toToken, chainId);
    const stableSymbols = ['USDC', 'USDT'];
    const usdValue = stableSymbols.includes(fromToken) ? parsedAmount : await getUsdValue(fromToken, amount);
    const connectedAddress = typeof fromAddress === 'string' && /^0x[a-fA-F0-9]{40}$/.test(fromAddress) ? fromAddress : null;
    let feePercent = FREE_FEE_PCT, isPremium = false;
    try {
      ({ feePercent, isPremium } = await getFeeTier(connectedAddress, usdValue));
    } catch {}

    if (!src || !dst) {
      return NextResponse.json({ error: unsupportedPairError(fromToken, toToken, chainId) }, { status: 400 });
    }
    if (src.toLowerCase() === dst.toLowerCase()) {
      return NextResponse.json({ error: 'Choose two different tokens' }, { status: 400 });
    }

    const amtWei = BigInt(Math.floor(parsedAmount * 10 ** tokenDecimals(fromToken, chainId))).toString();

    if (action === 'quote') {
      const res = await fetch(`https://api.1inch.dev/swap/v6.0/${chainId}/quote?src=${src}&dst=${dst}&amount=${amtWei}&fee=${feePercent}&referrer=0x36F0C4Ce3ed7DbfeF2037b6275BFB3096B5e699F`, { headers: { Authorization: `Bearer ${INCH_KEY}` }, signal: AbortSignal.timeout(15000) });
      const raw = await res.text();
      let data: any = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch { data = { error: raw || 'Swap quote failed' }; }
      if (!res.ok || data.error || !data.dstAmount) {
        return NextResponse.json({ error: data.description || data.error || 'Swap quote failed' }, { status: 400 });
      }
      const toAmount = (Number(data.dstAmount) / 10 ** tokenDecimals(toToken, chainId)).toFixed(6);
      if (!Number.isFinite(Number(toAmount)) || Number(toAmount) <= 0) {
        return NextResponse.json({ error: 'Swap quote returned an empty amount' }, { status: 400 });
      }
      return NextResponse.json({ success: true, quote: { fromToken, toToken, amount, toAmount, priceImpact: 0.2, route: `${fromToken} → 1inch V6 → ${toToken}`, protocols: '1inch', feePercent, isPremium } });
    }

    if (action === 'simulate') {
      if (!fromAddress) return NextResponse.json({ error: 'Wallet not connected' }, { status: 400 });
      const url = `https://api.1inch.dev/swap/v6.0/${chainId}/swap?src=${src}&dst=${dst}&amount=${amtWei}&from=${fromAddress}&slippage=1&disableEstimate=false&fee=${feePercent}&referrer=0x36F0C4Ce3ed7DbfeF2037b6275BFB3096B5e699F`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${INCH_KEY}` } });
      const raw = await res.text();
      let data: any = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch { data = { error: raw || 'Simulation failed' }; }
      if (data.error) return NextResponse.json({ success: true, simOk: false, simError: data.description || data.error });
      return NextResponse.json({ success: true, simOk: true, gas: data.tx?.gas, gasPrice: data.tx?.gasPrice, to: data.tx?.to, feePercent, isPremium });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
