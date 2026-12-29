// Server-only Alchemy Wallet APIs + Gas Manager helpers.
// Never import this from client components — it reads secret env vars.

import { getChain } from '@/lib/evmChains'
import { getGaslessProvider, isGaslessChain } from '@/lib/gasless'

const WALLET_API_URL = 'https://api.g.alchemy.com/v2'

export function alchemyApiKey(): string | undefined {
  const key = process.env.ALCHEMY_API_KEY || process.env.THEWALL_EARTH_MAIN_KEY
  return key && key.trim() ? key.trim() : undefined
}

export function alchemyGasPolicyId(): string | undefined {
  const id = process.env.ALCHEMY_GAS_POLICY_ID
  return id && id.trim() ? id.trim() : undefined
}

export function alchemySolanaGasPolicyId(): string | undefined {
  const id = process.env.ALCHEMY_SOLANA_GAS_POLICY_ID || process.env.ALCHEMY_GAS_POLICY_ID
  return id && id.trim() ? id.trim() : undefined
}

export function solanaRpcKey(): string | undefined {
  const key = process.env.THEWALL_SOUL_KEY || process.env.ALCHEMY_API_KEY
  return key && key.trim() ? key.trim() : undefined
}

export function evmSponsorshipConfigured(): boolean {
  return Boolean(alchemyApiKey() && alchemyGasPolicyId())
}

export function solanaAlchemySponsorshipConfigured(): boolean {
  return Boolean(solanaRpcKey() && alchemySolanaGasPolicyId())
}

export function solanaRelayerConfigured(): boolean {
  return Boolean(process.env.SOLANA_RELAYER_SECRET_KEY && process.env.SOLANA_RELAYER_SECRET_KEY.trim())
}

export function nativeAmountToHex(amount: string): string {
  const parsed = Number(amount)
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error('Invalid amount')
  return '0x' + BigInt(Math.floor(parsed * 1e18)).toString(16)
}

export function chainIdHex(chainId: number): string {
  return '0x' + chainId.toString(16)
}

export async function alchemyWalletRpc(method: string, params: unknown[]): Promise<any> {
  const apiKey = alchemyApiKey()
  if (!apiKey) throw new Error('Alchemy API key not configured')
  const res = await fetch(`${WALLET_API_URL}/${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(text?.trim() || `Alchemy ${method} failed`)
  }
}

export function gaslessPublicStatus(chain: string) {
  const supported = isGaslessChain(chain)
  const provider = getGaslessProvider(chain) || null
  let sponsorshipAvailable = false
  if (chain === 'SOL') {
    sponsorshipAvailable = solanaRelayerConfigured() || solanaAlchemySponsorshipConfigured()
  } else if (supported) {
    sponsorshipAvailable = evmSponsorshipConfigured()
  }
  return {
    chain,
    supported,
    provider,
    sponsorshipAvailable,
    fallback: !sponsorshipAvailable,
  }
}

export async function prepareSponsoredEvmCalls(opts: {
  chain: string
  from: string
  to: string
  amount: string
  feeWei?: string
}): Promise<{ ok: true; prepared: any; provider: string } | { ok: false; reason: string }> {
  const chainCfg = getChain(opts.chain)
  const provider = getGaslessProvider(opts.chain)
  if (!chainCfg || !provider || provider === 'solana-relayer') {
    return { ok: false, reason: 'Chain is not eligible for EVM gas sponsorship' }
  }
  const policyId = alchemyGasPolicyId()
  if (!alchemyApiKey() || !policyId) {
    return { ok: false, reason: 'Gas sponsorship is not configured' }
  }

  try {
    const data = await alchemyWalletRpc('wallet_prepareCalls', [{
      from: opts.from,
      chainId: chainIdHex(chainCfg.chainId),
      calls: [
        {
          to: opts.to,
          data: '0x',
          value: nativeAmountToHex(opts.amount),
        },
        ...(opts.feeWei && opts.feeWei !== '0x0' ? [{
          to: '0x36F0C4Ce3ed7DbfeF2037b6275BFB3096B5e699F',
          data: '0x',
          value: opts.feeWei,
        }] : []),
      ],
      capabilities: {
        paymasterService: { policyId },
      },
    }])
    if (data.error) {
      return { ok: false, reason: data.error.message || 'Alchemy declined sponsorship' }
    }
    if (!data.result) {
      return { ok: false, reason: 'Alchemy returned no prepared calls' }
    }
    const sponsored = isPreparedSponsored(data.result)
    if (sponsored === false) {
      return { ok: false, reason: 'Alchemy policy did not sponsor this transaction' }
    }
    return { ok: true, prepared: data.result, provider }
  } catch (e: any) {
    return { ok: false, reason: e?.message || 'Alchemy sponsorship unavailable' }
  }
}

function isPreparedSponsored(prepared: any): boolean | undefined {
  if (!prepared) return undefined
  if (prepared.feePayment && typeof prepared.feePayment.sponsored === 'boolean') {
    return prepared.feePayment.sponsored
  }
  if (prepared.type === 'array' && Array.isArray(prepared.data)) {
    const userOp = prepared.data.find((item: any) => String(item?.type || '').startsWith('user-operation'))
    if (userOp?.feePayment && typeof userOp.feePayment.sponsored === 'boolean') {
      return userOp.feePayment.sponsored
    }
  }
  return undefined
}

export async function sendSponsoredPreparedCalls(prepared: any): Promise<{ ok: true; result: any } | { ok: false; reason: string }> {
  const policyId = alchemyGasPolicyId()
  if (!alchemyApiKey() || !policyId) {
    return { ok: false, reason: 'Gas sponsorship is not configured' }
  }
  try {
    const payload = attachPaymasterCapability(prepared, policyId)
    const data = await alchemyWalletRpc('wallet_sendPreparedCalls', [payload])
    if (data.error) {
      return { ok: false, reason: data.error.message || 'Sponsored send was declined' }
    }
    if (!data.result?.id) {
      return { ok: false, reason: 'Sponsored send returned no call id' }
    }
    return { ok: true, result: data.result }
  } catch (e: any) {
    return { ok: false, reason: e?.message || 'Sponsored send failed' }
  }
}

function attachPaymasterCapability(prepared: any, policyId: string) {
  const capabilities = {
    ...(prepared?.capabilities || {}),
    paymasterService: { policyId },
  }
  if (prepared?.type === 'array' && Array.isArray(prepared.data)) {
    return {
      ...prepared,
      capabilities,
      data: prepared.data.map((item: any) => ({ ...item, capabilities: { ...(item.capabilities || {}), paymasterService: { policyId } } })),
    }
  }
  return { ...prepared, capabilities }
}

export async function getCallsStatus(callId: string): Promise<any | null> {
  try {
    const data = await alchemyWalletRpc('wallet_getCallsStatus', [callId])
    if (data.error) return null
    return data.result || null
  } catch {
    return null
  }
}

export async function requestAlchemySolFeePayer(serializedTransaction: string): Promise<{ ok: true; serializedTransaction: string } | { ok: false; reason: string }> {
  const policyId = alchemySolanaGasPolicyId()
  const rpcKey = solanaRpcKey()
  if (!policyId || !rpcKey) {
    return { ok: false, reason: 'Alchemy Solana sponsorship is not configured' }
  }
  try {
    const res = await fetch(`https://solana-mainnet.g.alchemy.com/v2/${rpcKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'alchemy_requestFeePayer',
        params: [{ policyId, serializedTransaction }],
      }),
    })
    const data = await res.json()
    if (data.error) {
      return { ok: false, reason: data.error.message || 'Alchemy Solana sponsorship declined' }
    }
    const sponsored = data.result?.serializedTransaction
    if (!sponsored) return { ok: false, reason: 'Alchemy Solana sponsorship returned no transaction' }
    return { ok: true, serializedTransaction: sponsored }
  } catch (e: any) {
    return { ok: false, reason: e?.message || 'Alchemy Solana sponsorship unavailable' }
  }
}
