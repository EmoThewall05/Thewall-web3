import { getEvmEip1193Provider } from '@/lib/clientGaslessSend'

const EXPLORERS: Record<number, string> = {
  1: 'https://etherscan.io/tx/',
  10: 'https://optimistic.etherscan.io/tx/',
  56: 'https://bscscan.com/tx/',
  137: 'https://polygonscan.com/tx/',
  8453: 'https://basescan.org/tx/',
  42161: 'https://arbiscan.io/tx/',
}

const ERC20_ABI_ALLOWANCE = '0xdd62ed3e'
const ERC20_ABI_APPROVE = '0x095ea7b3'

function padAddress(address: string): string {
  return address.toLowerCase().replace(/^0x/, '').padStart(64, '0')
}

function padUint(value: bigint): string {
  return value.toString(16).padStart(64, '0')
}

export function explorerTxUrl(chainId: number, hash: string): string {
  return `${EXPLORERS[chainId] || 'https://etherscan.io/tx/'}${hash}`
}

export async function getTradeProvider(opts: {
  address: string
  walletType?: 'smart' | 'external'
  privyWallet?: { getEthereumProvider: () => Promise<any>; switchChain?: (chainId: number | `0x${string}`) => Promise<void> } | null
  chainId: number
}) {
  const provider = await getEvmEip1193Provider({
    walletType: opts.walletType,
    privyWallet: opts.privyWallet,
    chainId: opts.chainId,
  })
  const current = await provider.request({ method: 'eth_chainId' })
  const currentId = typeof current === 'string' ? Number.parseInt(current, 16) : Number(current)
  if (currentId !== opts.chainId) {
    throw new Error('Switch the wallet to the required network and try again')
  }
  return provider
}

async function readAllowance(provider: any, token: string, owner: string, spender: string): Promise<bigint> {
  const data = ERC20_ABI_ALLOWANCE + padAddress(owner) + padAddress(spender)
  const result = await provider.request({ method: 'eth_call', params: [{ to: token, data }, 'latest'] })
  return BigInt(result || '0x0')
}

async function waitForReceipt(provider: any, hash: string) {
  for (let i = 0; i < 40; i++) {
    const receipt = await provider.request({ method: 'eth_getTransactionReceipt', params: [hash] })
    if (receipt) {
      if (receipt.status === '0x0' || receipt.status === 0) throw new Error('Approval transaction failed')
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
  throw new Error('Approval is still pending. Try again after it confirms.')
}

async function sendApprove(provider: any, token: string, spender: string, amount: bigint, from: string): Promise<string> {
  const data = ERC20_ABI_APPROVE + padAddress(spender) + padUint(amount)
  const hash = await provider.request({
    method: 'eth_sendTransaction',
    params: [{ from, to: token, data, value: '0x0' }],
  })
  await waitForReceipt(provider, hash)
  return hash
}

export async function ensureExactApproval(opts: {
  provider: any
  token: string
  owner: string
  spender: string
  amount: string
}) {
  const needed = BigInt(opts.amount)
  const current = await readAllowance(opts.provider, opts.token, opts.owner, opts.spender)
  if (current >= needed) return
  if (current > BigInt(0)) {
    await sendApprove(opts.provider, opts.token, opts.spender, BigInt(0), opts.owner)
  }
  await sendApprove(opts.provider, opts.token, opts.spender, needed, opts.owner)
}

export async function sendTradeTransaction(provider: any, tx: { from: string; to: string; data: string; value?: string; gas?: string; gasLimit?: string; gasPrice?: string }) {
  const payload: Record<string, string> = {
    from: tx.from,
    to: tx.to,
    data: tx.data || '0x',
    value: tx.value && tx.value !== '0' ? (String(tx.value).startsWith('0x') ? String(tx.value) : '0x' + BigInt(tx.value).toString(16)) : '0x0',
  }
  const gas = tx.gas || tx.gasLimit
  if (gas) payload.gas = String(gas).startsWith('0x') ? String(gas) : '0x' + BigInt(gas).toString(16)
  return provider.request({ method: 'eth_sendTransaction', params: [payload] }) as Promise<string>
}
