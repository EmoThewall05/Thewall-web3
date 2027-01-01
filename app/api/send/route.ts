export const runtime = "nodejs"

import { NextRequest, NextResponse } from 'next/server'
import { formatEther, parseEther } from 'ethers'
import { getFeeTier, peekFeeTier } from '@/lib/feeTier'
import { getUsdValue } from '@/lib/priceFeed'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import {
  assertSignedTxMatchesApproval,
  hashApprovalPayload,
  payloadFromApprovalRow,
} from '@/lib/approvalPayload'
import { getChain } from '@/lib/evmChains'
import {
  gaslessPublicStatus,
  getCallsStatus,
  prepareSponsoredEvmCalls,
  requestAlchemySolFeePayer,
  sendSponsoredPreparedCalls,
  solanaRelayerConfigured,
} from '@/lib/alchemyWallet'
import { isGaslessChain } from '@/lib/gasless'
import {
  gasSponsorRateLimited,
  preparedCallsFrom,
  requireGasSponsorWallet,
  solanaSponsorSigner,
  walletsMatch,
} from '@/lib/gasSponsorAuth'

const EXPLORERS: Record<string, string> = {
  ETH: 'https://etherscan.io/tx/', ARB: 'https://arbiscan.io/tx/', OP: 'https://optimistic.etherscan.io/tx/',
  BASE: 'https://basescan.org/tx/', MATIC: 'https://polygonscan.com/tx/', MON: 'https://explorer.monad.xyz/tx/',
  BNB: 'https://bscscan.com/tx/', OPBNB: 'https://opbnbscan.com/tx/', ZORA: 'https://explorer.zora.energy/tx/',
  CELO: 'https://celoscan.io/tx/', CRONOS: 'https://cronoscan.com/tx/', BERA: 'https://berascan.com/tx/',
  APE: 'https://apescan.io/tx/', SONEIUM: 'https://soneium.blockscout.com/tx/', FRAX: 'https://fraxscan.com/tx/',
  INK: 'https://explorer.inkonchain.com/tx/', BOBA: 'https://bobascan.com/tx/', XLAYER: 'https://www.oklink.com/xlayer/tx/',
  UNICHAIN: 'https://uniscan.xyz/tx/', SHAPE: 'https://shapescan.xyz/tx/', ANIME: 'https://explorer.anime.xyz/tx/',
  MEGAETH: 'https://megaexplorer.xyz/tx/', GENSYN: 'https://explorer.gensyn.ai/tx/', STORY: 'https://storyscan.xyz/tx/',
  HYPERLIQUID: 'https://hyperliquid.cloud.blockscout.com/tx/', PLASMA: 'https://explorer.plasma.to/tx/', EDGE: 'https://explorer.edge.network/tx/',
  ELYSIUM: 'https://elysium.kinetiq.xyz/tx/',
}
function explorerFor(chain: string, txHash: string) {
  return chain === 'SOL' ? `https://solscan.io/tx/${txHash}` : `${EXPLORERS[chain] || 'https://etherscan.io/tx/'}${txHash}`
}

async function broadcastEvmTx(chain: string, signedTx: string): Promise<string> {
  const candidates = evmRpcCandidates(chain)
  if (!candidates.length) throw new Error('No EVM RPC configured')
  let lastError = 'Broadcast failed'
  for (const rpcUrl of candidates) {
    try {
      const data = await rpcCall(rpcUrl, 'eth_sendRawTransaction', [signedTx])
      if (!data.error && data.result) return data.result
      lastError = data.error?.message || lastError
      if (isAuthRpcError(lastError)) continue
      throw new Error(lastError)
    } catch (e: any) {
      lastError = e?.message || lastError
      if (!isAuthRpcError(lastError)) throw new Error(lastError)
    }
  }
  throw new Error(lastError)
}

const EVM_PUBLIC_RPC: Record<string, string> = {
  ETH: 'https://ethereum.publicnode.com',
  ARB: 'https://arbitrum-one.publicnode.com',
  OP: 'https://optimism.publicnode.com',
  BASE: 'https://base.publicnode.com',
  MATIC: 'https://polygon-bor.publicnode.com',
  BNB: 'https://bsc.publicnode.com',
  ELYSIUM: 'https://rpc.elysium.kinetiq.xyz',
}

function evmAlchemyKeys(chain: string): string[] {
  const keys = chain === 'ETH'
    ? [process.env.THEWALL_EARTH_MAIN_KEY, process.env.ALCHEMY_API_KEY]
    : [process.env.ALCHEMY_API_KEY, process.env.THEWALL_EARTH_MAIN_KEY]
  return keys.filter((k, i, arr): k is string => Boolean(k && k.trim()) && arr.indexOf(k) === i)
}

function evmRpcCandidates(chain: string): string[] {
  const network = getChain(chain)?.alchemyNetwork || 'eth-mainnet'
  const urls = evmAlchemyKeys(chain).map(key => `https://${network}.g.alchemy.com/v2/${key}`)
  const publicRpc = EVM_PUBLIC_RPC[chain]
  if (publicRpc) urls.push(publicRpc)
  return urls
}

function solAmountToLamports(amount: unknown): number {
  const raw = String(amount ?? '').trim()
  if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error('Invalid amount')
  const [whole, fraction = ''] = raw.split('.')
  if (fraction.length > 9) throw new Error('Invalid amount')
  const lamports = Number(whole) * 1_000_000_000 + Number((fraction + '000000000').slice(0, 9))
  if (!Number.isSafeInteger(lamports) || lamports <= 0) throw new Error('Invalid amount')
  return lamports
}

function amountToWeiBigInt(amount: unknown): bigint {
  const raw = String(amount ?? '').trim()
  if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error('Invalid amount')
  const [, fraction = ''] = raw.split('.')
  if (fraction.length > 18) throw new Error('Invalid amount')
  return parseEther(raw)
}

function amountToWeiHex(amount: unknown): string {
  return '0x' + amountToWeiBigInt(amount).toString(16)
}

function calcFeeWei(amountWei: bigint, feePercent: number): bigint {
  const factor = BigInt(Math.round(feePercent * 10_000))
  return (amountWei * factor) / BigInt(1_000_000)
}

async function rpcCall(rpcUrl: string, method: string, params: unknown[]) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(text?.trim() || `RPC ${method} failed`)
  }
}

function isAuthRpcError(message?: string) {
  const msg = (message || '').toLowerCase()
  return msg.includes('must be authenticated') || msg.includes('unauthorized') || msg.includes('invalid api key')
}

async function simulateEvmTxFrom(chain: string, from: string, to: string, amount: string) {
  const valueWei = amountToWeiHex(amount)
  const tx = { from, to, value: valueWei }
  const candidates = evmRpcCandidates(chain)
  if (!candidates.length) throw new Error('No EVM RPC configured')

  let lastError = 'Simulation failed'
  for (const rpcUrl of candidates) {
    try {
      const simulated = await rpcCall(rpcUrl, 'alchemy_simulateAssetChanges', [tx])
      if (!simulated.error && simulated.result) return simulated.result
      if (simulated.error?.message) lastError = simulated.error.message

      const [callRes, gasRes] = await Promise.all([
        rpcCall(rpcUrl, 'eth_call', [tx, 'latest']),
        rpcCall(rpcUrl, 'eth_estimateGas', [tx]),
      ])
      if (callRes.error) {
        lastError = callRes.error.message || lastError
        if (isAuthRpcError(lastError)) continue
        throw new Error(lastError)
      }
      if (gasRes.error) {
        lastError = gasRes.error.message || lastError
        if (isAuthRpcError(lastError)) continue
        throw new Error(lastError)
      }
      return {
        changes: [
          { assetType: 'NATIVE', from, to, amount: valueWei },
        ],
        gasUsed: gasRes.result,
      }
    } catch (e: any) {
      lastError = e?.message || lastError
    }
  }
  throw new Error(lastError)
}

const SOL_TREASURY = 'HkQNve2SA7jwvrRUrAty4EnpYo4VHzPb1pBVq2FdGTQo'
const EVM_TREASURY = '0x36F0C4Ce3ed7DbfeF2037b6275BFB3096B5e699F'

async function solanaTransfers(serializedTransaction: string): Promise<{ to: string; lamports: number }[]> {
  const { Transaction } = await import('@solana/web3.js')
  const tx = Transaction.from(Buffer.from(serializedTransaction, 'base64'))
  const transfers: { to: string; lamports: number }[] = []
  for (const ix of tx.instructions) {
    if (ix.programId.toBase58() !== '11111111111111111111111111111111') continue
    if (ix.data.length < 12 || ix.data.readUInt32LE(0) !== 2) continue
    const to = ix.keys[1]?.pubkey.toBase58()
    if (!to) continue
    transfers.push({ to, lamports: Number(ix.data.readBigUInt64LE(4)) })
  }
  return transfers
}

async function assertSolanaPlatformFee(serializedTransaction: string, from: string) {
  const transfers = await solanaTransfers(serializedTransaction)
  const main = transfers.filter((t) => t.to !== SOL_TREASURY).reduce((sum, t) => sum + t.lamports, 0)
  const paid = transfers.filter((t) => t.to === SOL_TREASURY).reduce((sum, t) => sum + t.lamports, 0)
  if (main <= 0) throw new Error('Solana transfer is missing')
  const tier = await peekFeeTier(from)
  const required = Math.floor(main * (tier.feePercent / 100))
  if (tier.isPremium && paid === 0) return
  if (paid < required) throw new Error('Platform fee is required in the same Solana transaction')
}

async function broadcastSolTx(signedTx: string): Promise<string> {
  const solanaKey = process.env.THEWALL_SOUL_KEY
  const rpcUrl = `https://solana-mainnet.g.alchemy.com/v2/${solanaKey}`
  const res = await fetch(rpcUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: [signedTx, { encoding: 'base64', skipPreflight: true }] }) })
  const data = await res.json()
  if (data.error) throw new Error(data.error.message)
  return data.result
}

// Only plain System transfers may be sponsored. The relayer must appear
// only as fee payer (never inside an instruction) and nobody except the
// user may sign, so a client cannot make the relayer sign away its funds.
const SPONSOR_ALLOWED_PROGRAMS = new Set(['11111111111111111111111111111111'])

function assertSponsorable(tx: any, relayer: any) {
  const relayerStr = relayer.toBase58()
  if (!tx.instructions.length || tx.instructions.length > 2) throw new Error('Transaction not sponsorable')
  const signers = new Set<string>()
  for (const ix of tx.instructions) {
    if (!SPONSOR_ALLOWED_PROGRAMS.has(ix.programId.toBase58())) throw new Error('Transaction not sponsorable')
    if (ix.data.length !== 12 || ix.data.readUInt32LE(0) !== 2) throw new Error('Transaction not sponsorable')
    for (const k of ix.keys) {
      if (k.pubkey.toBase58() === relayerStr) throw new Error('Transaction not sponsorable')
      if (k.isSigner) signers.add(k.pubkey.toBase58())
    }
  }
  if (signers.size > 1) throw new Error('Transaction not sponsorable')
}

// Self-hosted fee-payer relayer (replaces deprecated Alchemy Gas Manager,
// which went enterprise-only). Sets our funded relayer wallet as feePayer
// on the unsigned tx and co-signs it, so the user never needs SOL for fees.
// Uses the Kora-style co-signing pattern: user still signs their own
// instructions; only the fee-payer signature is added here.
async function requestSolFeePayer(serializedTxBase64: string): Promise<string> {
  const { Connection, Transaction, Keypair, PublicKey } = await import('@solana/web3.js')
  const relayerSecret = process.env.SOLANA_RELAYER_SECRET_KEY
  if (!relayerSecret) throw new Error('Relayer not configured')
  const relayerKeypair = Keypair.fromSecretKey(Buffer.from(relayerSecret, 'base64'))

  const tx = Transaction.from(Buffer.from(serializedTxBase64, 'base64'))
  assertSponsorable(tx, relayerKeypair.publicKey)
  tx.feePayer = relayerKeypair.publicKey

  const solanaKey = process.env.THEWALL_SOUL_KEY
  const connection = new Connection(`https://solana-mainnet.g.alchemy.com/v2/${solanaKey}`, 'confirmed')
  const { blockhash } = await connection.getLatestBlockhash('finalized')
  tx.recentBlockhash = blockhash

  tx.partialSign(relayerKeypair)

  return Buffer.from(tx.serialize({ requireAllSignatures: false, verifySignatures: false })).toString('base64')
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { action, chain, to, amount, from, signedTx, txId, serializedTransaction, preparedCalls, callId } = body
    if (!action) return NextResponse.json({ error: 'Action required' }, { status: 400 })

    if (chain === 'BTC') {
      return NextResponse.json({
        error: 'Bitcoin send is not available. This wallet cannot sign or broadcast a Bitcoin transaction.',
      }, { status: 400 })
    }

    if (action === 'gasless-status') {
      const target = chain || 'ETH'
      return NextResponse.json({ success: true, ...gaslessPublicStatus(target) })
    }

    if (action === 'prepare' && chain === 'SOL') {
      if (!from || !to || amount === undefined || amount === null || amount === '') {
        return NextResponse.json({ error: 'from, to, and amount required' }, { status: 400 })
      }
      const solanaKey = process.env.THEWALL_SOUL_KEY || process.env.ALCHEMY_API_KEY
      if (!solanaKey) {
        return NextResponse.json({ error: 'Solana RPC not configured' }, { status: 503 })
      }
      let lamports = 0
      try { lamports = solAmountToLamports(amount) } catch {
        return NextResponse.json({ error: 'Invalid amount' }, { status: 400 })
      }
      const rpcUrl = `https://solana-mainnet.g.alchemy.com/v2/${solanaKey}`
      const blockhashRes = await fetch(rpcUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash', params: [{ commitment: 'finalized' }] }) })
      const blockhashData = await blockhashRes.json().catch(() => ({}))
      const blockhash = blockhashData.result?.value?.blockhash
      if (!blockhash) {
        return NextResponse.json({ error: blockhashData.error?.message || 'Failed to fetch Solana blockhash' }, { status: 502 })
      }
      const usdValue = await getUsdValue('SOL', amount)
      const { feePercent, isPremium } = await getFeeTier(from, usdValue)
      const feeLamports = Math.floor(lamports * (feePercent / 100))
      return NextResponse.json({
        success: true, action: 'prepare', chain: 'SOL',
        tx: { from, to, amount, lamports, blockhash },
        fee: { lamports: feeLamports, amount: (feeLamports / 1e9).toFixed(8), treasury: 'HkQNve2SA7jwvrRUrAty4EnpYo4VHzPb1pBVq2FdGTQo', feePercent, isPremium, note: 'Send this as a second transaction after the main transfer confirms' },
        gasless: gaslessPublicStatus('SOL'),
      })
    }

    // Sponsor: keep the self-hosted fee-payer relayer, then try Alchemy Gas Manager,
    // then tell the client to fall back to user-paid SOL fees.
    if (action === 'sponsor' && chain === 'SOL') {
      if (!serializedTransaction) {
        return NextResponse.json({ success: false, fallback: true, error: 'serializedTransaction required' })
      }
      const sponsorWallet = requireGasSponsorWallet(req, from)
      const txSigner = await solanaSponsorSigner(serializedTransaction)
      if (!sponsorWallet || !txSigner || !walletsMatch(sponsorWallet, txSigner)) {
        return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
      }
      try {
        await assertSolanaPlatformFee(serializedTransaction, sponsorWallet)
      } catch (e: any) {
        return NextResponse.json({ error: e.message || 'Platform fee is required' }, { status: 400 })
      }
      if (await gasSponsorRateLimited(req, sponsorWallet, 'sponsor')) {
        return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
      }

      if (solanaRelayerConfigured()) {
        try {
          const sponsoredTx = await requestSolFeePayer(serializedTransaction)
          return NextResponse.json({
            success: true,
            serializedTransaction: sponsoredTx,
            gasless: true,
            provider: 'solana-relayer',
          })
        } catch {
          // Relayer missing funds, rejected the tx, or RPC failed — try Alchemy next.
        }
      }

      const alchemySponsored = await requestAlchemySolFeePayer(serializedTransaction)
      if (alchemySponsored.ok) {
        return NextResponse.json({
          success: true,
          serializedTransaction: alchemySponsored.serializedTransaction,
          gasless: true,
          provider: 'alchemy-solana',
        })
      }

      return NextResponse.json({
        success: false,
        fallback: true,
        gasless: false,
        error: alchemySponsored.reason || 'Solana sponsorship unavailable',
      })
    }

    if (action === 'prepare-gasless' && chain !== 'SOL') {
      if (!from || !to || amount === undefined || amount === null || amount === '') {
        return NextResponse.json({ success: false, fallback: true, error: 'from, to, and amount required' })
      }
      if (!/^0x[a-fA-F0-9]{40}$/.test(from) || !/^0x[a-fA-F0-9]{40}$/.test(to)) {
        return NextResponse.json({ success: false, fallback: true, error: 'Invalid EVM address' })
      }
      const sponsorWallet = requireGasSponsorWallet(req, from)
      if (!sponsorWallet) {
        return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
      }
      if (await gasSponsorRateLimited(req, sponsorWallet, 'prepare-gasless')) {
        return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
      }
      if (!isGaslessChain(chain)) {
        return NextResponse.json({
          success: false,
          gasless: false,
          error: 'Chain is not eligible for gas sponsorship',
          ...gaslessPublicStatus(chain),
        })
      }
      let amountWei: bigint
      try { amountWei = amountToWeiBigInt(amount) } catch {
        return NextResponse.json({ success: false, fallback: true, error: 'Invalid amount' })
      }
      const feeTier = await getFeeTier(from, await getUsdValue(getChain(chain)?.symbol || 'ETH', String(amount)))
      const feeWei = '0x' + calcFeeWei(amountWei, feeTier.feePercent).toString(16)
      const prepared = await prepareSponsoredEvmCalls({ chain, from, to, amount: String(amount), feeWei })
      if (!prepared.ok) {
        return NextResponse.json({
          success: false,
          gasless: false,
          error: prepared.reason,
          ...gaslessPublicStatus(chain),
          fallback: true,
        })
      }
      return NextResponse.json({
        success: true,
        gasless: true,
        preparedCalls: prepared.prepared,
        ...gaslessPublicStatus(chain),
        provider: prepared.provider,
      })
    }

    if (action === 'send-gasless' && chain !== 'SOL') {
      if (!preparedCalls) {
        return NextResponse.json({ success: false, fallback: true, error: 'preparedCalls required' })
      }
      const sponsorWallet = requireGasSponsorWallet(req, from)
      const preparedFrom = preparedCallsFrom(preparedCalls)
      if (!sponsorWallet || (preparedFrom && !walletsMatch(sponsorWallet, preparedFrom))) {
        return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 })
      }
      if (await gasSponsorRateLimited(req, sponsorWallet, 'send-gasless')) {
        return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
      }
      if (!isGaslessChain(chain)) {
        return NextResponse.json({ success: false, fallback: true, error: 'Chain is not eligible for gas sponsorship' })
      }
      const sent = await sendSponsoredPreparedCalls(preparedCalls)
      if (!sent.ok) {
        return NextResponse.json({
          success: false,
          fallback: true,
          gasless: false,
          error: sent.reason,
        })
      }
      const status = await getCallsStatus(sent.result.id)
      const txHash = status?.receipts?.[0]?.transactionHash || status?.details?.data?.hash || sent.result?.details?.data?.hash || null
      return NextResponse.json({
        success: true,
        gasless: true,
        chain,
        callId: sent.result.id,
        txHash,
        explorerUrl: txHash ? explorerFor(chain, txHash) : null,
      })
    }

    if (action === 'gasless-call-status') {
      if (!callId) return NextResponse.json({ error: 'callId required' }, { status: 400 })
      const status = await getCallsStatus(callId)
      const txHash = status?.receipts?.[0]?.transactionHash || status?.details?.data?.hash || null
      return NextResponse.json({ success: true, status, txHash, explorerUrl: txHash && chain ? explorerFor(chain, txHash) : null })
    }

    // Generic EVM prepare — works for ETH, ARB, OP, BASE, MATIC, and every chain in evmChains.ts
    if (action === 'prepare' && chain !== 'SOL') {
      const chainCfg = getChain(chain)
      if (!chainCfg) return NextResponse.json({ error: 'Unsupported chain' }, { status: 400 })
      if (!from || !to || amount === undefined || amount === null || amount === '') {
        return NextResponse.json({ error: 'from, to, and amount required' }, { status: 400 })
      }
      if (!/^0x[a-fA-F0-9]{40}$/.test(from) || !/^0x[a-fA-F0-9]{40}$/.test(to)) {
        return NextResponse.json({ error: 'Invalid EVM address' }, { status: 400 })
      }
      let amountWei: bigint
      try { amountWei = amountToWeiBigInt(amount) } catch {
        return NextResponse.json({ error: 'Invalid amount' }, { status: 400 })
      }
      const valueHex = '0x' + amountWei.toString(16)
      const symbol = chainCfg?.symbol || 'ETH'
      const candidates = evmRpcCandidates(chain)
      if (!candidates.length) return NextResponse.json({ error: 'No EVM RPC configured' }, { status: 503 })

      let nonceResult: string | null = null
      let gasPriceResult: string | null = null
      let gasLimitResult: string | null = null
      let lastRpcError = 'Failed to prepare transaction'

      for (const rpcUrl of candidates) {
        try {
          const [nonceData, gasPriceData, gasLimitData] = await Promise.all([
            rpcCall(rpcUrl, 'eth_getTransactionCount', [from, 'pending']),
            rpcCall(rpcUrl, 'eth_gasPrice', []),
            rpcCall(rpcUrl, 'eth_estimateGas', [{ from, to, value: valueHex }]),
          ])
          const errMsg = nonceData.error?.message || gasPriceData.error?.message || gasLimitData.error?.message
          if (errMsg) {
            lastRpcError = errMsg
            if (isAuthRpcError(errMsg)) continue
            throw new Error(errMsg)
          }
          nonceResult = nonceData.result
          gasPriceResult = gasPriceData.result
          gasLimitResult = gasLimitData.result
          break
        } catch (e: any) {
          lastRpcError = e?.message || lastRpcError
          if (!isAuthRpcError(lastRpcError)) throw e
        }
      }
      if (!nonceResult || !gasPriceResult || !gasLimitResult) {
        throw new Error(lastRpcError)
      }

      const usdValue = await getUsdValue(symbol, String(amount))
      const { feePercent, isPremium } = await getFeeTier(from, usdValue)
      const feeWeiBigInt = calcFeeWei(amountWei, feePercent)
      const feeWei = '0x' + feeWeiBigInt.toString(16)
      const feeAmountStr = Number(formatEther(feeWeiBigInt)).toFixed(8)

      return NextResponse.json({
        success: true, action: 'prepare', chain,
        tx: { from, to, value: valueHex, nonce: nonceResult, gasPrice: gasPriceResult, gasLimit: gasLimitResult },
        fee: { amount: feeAmountStr, feeWei, treasury: EVM_TREASURY, feePercent, isPremium, note: 'Send this as a second transaction after the main transfer confirms' },
        gasless: gaslessPublicStatus(chain),
      })
    }

    // Generic EVM simulate
    if (action === 'simulate' && chain !== 'SOL') {
      if (!from || !to || amount === undefined || amount === null || amount === '') {
        return NextResponse.json({ error: 'from, to, and amount required' }, { status: 400 })
      }
      if (!/^0x[a-fA-F0-9]{40}$/.test(from) || !/^0x[a-fA-F0-9]{40}$/.test(to)) {
        return NextResponse.json({ error: 'Invalid EVM address' }, { status: 400 })
      }
      if (!Number.isFinite(Number(amount)) || Number(amount) < 0) {
        return NextResponse.json({ error: 'Invalid amount' }, { status: 400 })
      }
      const symbol = getChain(chain)?.symbol || 'ETH'
      const result = await simulateEvmTxFrom(chain, from, to, String(amount))
      const changes = (result?.changes || []).map((ch: any) => ({
        type: ch.assetType === 'NATIVE' ? (ch.from?.toLowerCase() === from?.toLowerCase() ? 'SEND' : 'RECEIVE') : ch.assetType,
        amount: ch.amount ? `${(parseInt(ch.amount, 16) / 1e18).toFixed(6)} ${symbol}` : amount,
      }))
      return NextResponse.json({ success: true, changes, gasEstimate: { gasUsed: result?.gasUsed } })
    }

    if (action === 'broadcast') {
      if (!signedTx) throw new Error('signedTx required')
      // — Require an approved transaction-approvals record before broadcasting —
      if (!txId) throw new Error('txId required - transaction must be approved before broadcast')
      const supabase = getSupabaseAdmin()
      const { data: approval, error: approvalErr } = await supabase
        .from('transaction_approvals')
        .select('status, expires_at, wallet_address, chain, recipient_address, amount, token, transaction_type, raw_tx_data')
        .eq('id', txId)
        .single()

      if (approvalErr || !approval) throw new Error('Approval record not found')
      if (approval.status !== 'approved') throw new Error(`Transaction not approved (status: ${approval.status})`)
      if (new Date(approval.expires_at).getTime() < Date.now()) throw new Error('Approval expired')

      const payload = payloadFromApprovalRow(approval)
      if (!payload) throw new Error('Approval payload is incomplete')
      const payloadHash = approval.raw_tx_data?.payloadHash || await hashApprovalPayload(payload)
      await assertSignedTxMatchesApproval({
        signedTx,
        chain: chain || payload.chain,
        payload,
        payloadHash,
      })

      // Consume the approval before sending so it cannot be replayed.
      const { data: consumed, error: consumeErr } = await supabase
        .from('transaction_approvals')
        .update({ status: 'broadcasted', responded_at: new Date().toISOString() })
        .eq('id', txId)
        .eq('status', 'approved')
        .select('id')
      if (consumeErr || !consumed?.length) throw new Error('Approval already used')

      const txHash = (chain === 'SOL') ? await broadcastSolTx(signedTx) : await broadcastEvmTx(chain, signedTx)

      return NextResponse.json({ success: true, chain, txHash, explorerUrl: explorerFor(chain, txHash) })
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
