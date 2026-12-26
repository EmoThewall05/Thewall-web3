'use client'

export interface PreparedSignature {
  type: 'secp256k1'
  data: string | { r: string; s: string; yParity: string }
}

export interface GaslessSigners {
  address: string
  signPersonal: (rawHex: string) => Promise<string>
  signTypedData?: (payload: unknown) => Promise<string>
  sign7702: (input: { contractAddress: string; chainId: number; nonce: number }) => Promise<{ r: string; s: string; yParity: number | string }>
}

function hexChainId(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'string') return Number.parseInt(value, value.startsWith('0x') ? 16 : 10)
  return 0
}

function hexNonce(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'string') return Number.parseInt(value, value.startsWith('0x') ? 16 : 10)
  return 0
}

function personalSignPayload(item: any): string | null {
  const req = item?.signatureRequest
  if (!req) return null
  if (typeof req.data === 'string') return req.data
  if (req.data?.raw) return req.data.raw
  if (req.rawPayload) return req.rawPayload
  return null
}

async function signPreparedItem(item: any, signers: GaslessSigners): Promise<any> {
  const type = String(item?.type || '')
  if (type === 'authorization' || type === 'eip-7702-authorization') {
    const contractAddress = item?.data?.address || item?.data?.contractAddress
    const chainId = hexChainId(item?.chainId ?? item?.data?.chainId)
    const nonce = hexNonce(item?.data?.nonce)
    if (!contractAddress) throw new Error('Missing EIP-7702 delegation address')
    const signed = await signers.sign7702({ contractAddress, chainId, nonce })
    const yParity = typeof signed.yParity === 'number'
      ? '0x' + signed.yParity.toString(16)
      : String(signed.yParity)
    const { signatureRequest, feePayment, ...rest } = item
    return {
      ...rest,
      signature: {
        type: 'secp256k1',
        data: { r: signed.r, s: signed.s, yParity },
      },
    }
  }

  if (item?.signatureRequest?.type === 'eth_signTypedData_v4' && signers.signTypedData) {
    const signature = await signers.signTypedData(item.signatureRequest.data)
    const { signatureRequest, feePayment, ...rest } = item
    return { ...rest, signature: { type: 'secp256k1', data: signature } }
  }

  const raw = personalSignPayload(item)
  if (!raw) throw new Error('Prepared call is missing a signature request')
  const signature = await signers.signPersonal(raw)
  const { signatureRequest, feePayment, ...rest } = item
  return { ...rest, signature: { type: 'secp256k1', data: signature } }
}

export async function signPreparedCalls(prepared: any, signers: GaslessSigners): Promise<any> {
  if (prepared?.type === 'array' && Array.isArray(prepared.data)) {
    const data = []
    for (const item of prepared.data) {
      data.push(await signPreparedItem(item, signers))
    }
    const { signatureRequest, ...rest } = prepared
    return { ...rest, data }
  }
  return signPreparedItem(prepared, signers)
}

export function isUserRejected(error: unknown): boolean {
  const message = String((error as any)?.message || error || '').toLowerCase()
  const code = (error as any)?.code
  return code === 4001 || code === 'ACTION_REJECTED' || message.includes('user rejected') || message.includes('rejected the request') || message.includes('denied')
}

export async function getEvmEip1193Provider(opts: {
  walletType?: 'smart' | 'external'
  privyWallet?: { getEthereumProvider: () => Promise<any>; switchChain?: (chainId: number | `0x${string}`) => Promise<void> } | null
  chainId?: number
}): Promise<any> {
  if (opts.privyWallet) {
    if (opts.chainId && opts.privyWallet.switchChain) {
      try { await opts.privyWallet.switchChain(opts.chainId) } catch {}
    }
    return opts.privyWallet.getEthereumProvider()
  }

  try {
    const { initAppKit } = await import('@/app/context/wallet')
    const modal = await initAppKit()
    const provider = modal?.getWalletProvider?.() || modal?.getProviders?.()?.eip155
    if (provider) {
      if (opts.chainId && provider.request) {
        try {
          await provider.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: '0x' + opts.chainId.toString(16) }],
          })
        } catch {}
      }
      return provider
    }
  } catch {}

  if (typeof window !== 'undefined' && (window as any).ethereum) {
    return (window as any).ethereum
  }
  throw new Error('No EVM wallet available to sign this transaction')
}
