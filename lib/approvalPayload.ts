import { Transaction as EthersTransaction, parseEther } from 'ethers'
import { getChain } from '@/lib/evmChains'
import { Transaction } from '@solana/web3.js'

export const APPROVAL_TTL_MS = 2 * 60 * 1000

export type ApprovalPayload = {
  wallet: string
  chain: string
  to: string
  amount: string
  token: string
  transactionType: string
}

export function normalizeApprovalWallet(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const wallet = value.trim()
  if (/^0x[a-fA-F0-9]{40}$/.test(wallet)) return wallet.toLowerCase()
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return wallet
  return null
}

export function buildApprovalPayload(input: {
  walletAddress: unknown
  chain?: unknown
  to?: unknown
  amount?: unknown
  token?: unknown
  transactionType?: unknown
}): ApprovalPayload | null {
  const wallet = normalizeApprovalWallet(input.walletAddress)
  if (!wallet) return null
  const chain = typeof input.chain === 'string' && input.chain.trim() ? input.chain.trim() : 'ETH'
  const to = typeof input.to === 'string' ? input.to.trim() : ''
  const amount = input.amount === undefined || input.amount === null ? '' : String(input.amount).trim()
  const token = typeof input.token === 'string' && input.token.trim() ? input.token.trim() : 'ETH'
  const transactionType = typeof input.transactionType === 'string' && input.transactionType.trim()
    ? input.transactionType.trim()
    : 'send'
  if (!to || !amount) return null
  return { wallet, chain, to, amount, token, transactionType }
}

export function canonicalApprovalPayload(payload: ApprovalPayload): string {
  return JSON.stringify({
    wallet: payload.wallet,
    chain: payload.chain,
    to: payload.wallet.startsWith('0x') ? payload.to.toLowerCase() : payload.to,
    amount: payload.amount,
    token: payload.token,
    transactionType: payload.transactionType,
  })
}

export async function hashApprovalPayload(payload: ApprovalPayload): Promise<string> {
  const encoded = new TextEncoder().encode(canonicalApprovalPayload(payload))
  const bytes = new Uint8Array(encoded.byteLength)
  bytes.set(encoded)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function payloadFromApprovalRow(row: {
  wallet_address?: string | null
  chain?: string | null
  recipient_address?: string | null
  amount?: string | null
  token?: string | null
  transaction_type?: string | null
}): ApprovalPayload | null {
  return buildApprovalPayload({
    walletAddress: row.wallet_address,
    chain: row.chain,
    to: row.recipient_address,
    amount: row.amount,
    token: row.token,
    transactionType: row.transaction_type,
  })
}

export async function assertSignedTxMatchesApproval(opts: {
  signedTx: string
  chain: string
  payload: ApprovalPayload
  payloadHash: string
}): Promise<void> {
  const recomputed = await hashApprovalPayload(opts.payload)
  if (recomputed !== opts.payloadHash) {
    throw new Error('Approved payload hash mismatch')
  }

  if (opts.chain === 'SOL' || opts.payload.chain === 'SOL') {
    const raw = Buffer.from(opts.signedTx, 'base64')
    const tx = Transaction.from(raw)
    const from = tx.feePayer?.toBase58() || tx.signatures[0]?.publicKey?.toBase58()
    if (!from || from !== opts.payload.wallet) {
      throw new Error('Signed transaction wallet does not match the approved wallet')
    }
    const transfer = tx.instructions.find((ix) => ix.keys.length >= 2)
    const to = transfer?.keys[1]?.pubkey?.toBase58()
    if (!to || to !== opts.payload.to) {
      throw new Error('Signed transaction recipient does not match the approved recipient')
    }
    return
  }

  const parsed = EthersTransaction.from(opts.signedTx)
  if (!parsed.from || parsed.from.toLowerCase() !== opts.payload.wallet) {
    throw new Error('Signed transaction wallet does not match the approved wallet')
  }
  if (!parsed.to || parsed.to.toLowerCase() !== opts.payload.to.toLowerCase()) {
    throw new Error('Signed transaction recipient does not match the approved recipient')
  }
  const expectedChainId = getChain(opts.payload.chain)?.chainId
  if (expectedChainId && parsed.chainId !== BigInt(expectedChainId)) {
    throw new Error('Signed transaction chain does not match the approved chain')
  }
  if (parsed.value !== parseEther(opts.payload.amount)) {
    throw new Error('Signed transaction amount does not match the approved amount')
  }
}
