// Shared gasless source of truth for backend + UI.
// 25 networks: Solana + 23 Alchemy BSO EVM chains + MegaETH (onchain paymaster).

import { EVM_CHAINS, getChain, type EvmGaslessProvider } from '@/lib/evmChains'

export type GaslessProvider = EvmGaslessProvider | 'solana-relayer'

export interface GaslessChain {
  id: string
  label: string
  symbol: string
  emoji: string
  color: string
  gaslessSupported: true
  gaslessProvider: GaslessProvider
}

export const SOLANA_GASLESS_CHAIN: GaslessChain = {
  id: 'SOL',
  label: 'Solana',
  symbol: 'SOL',
  emoji: '🌟',
  color: '#9945ff',
  gaslessSupported: true,
  gaslessProvider: 'solana-relayer',
}

export const GASLESS_EVM_CHAINS: GaslessChain[] = EVM_CHAINS
  .filter((chain): chain is typeof chain & { gaslessSupported: true; gaslessProvider: EvmGaslessProvider } =>
    Boolean(chain.gaslessSupported && chain.gaslessProvider)
  )
  .map(chain => ({
    id: chain.id,
    label: chain.label,
    symbol: chain.symbol,
    emoji: chain.emoji,
    color: chain.color,
    gaslessSupported: true as const,
    gaslessProvider: chain.gaslessProvider,
  }))

export const GASLESS_CHAINS: GaslessChain[] = [SOLANA_GASLESS_CHAIN, ...GASLESS_EVM_CHAINS]

export const GASLESS_CHAIN_COUNT = GASLESS_CHAINS.length

export const GASLESS_CONSENT_STORAGE_KEY = 'thewall.gaslessConsent.v1'

export function isGaslessChain(id: string): boolean {
  if (id === 'SOL') return true
  return Boolean(getChain(id)?.gaslessSupported)
}

export function getGaslessProvider(id: string): GaslessProvider | undefined {
  if (id === 'SOL') return 'solana-relayer'
  return getChain(id)?.gaslessProvider
}

export function getGaslessChain(id: string): GaslessChain | undefined {
  return GASLESS_CHAINS.find(chain => chain.id === id)
}
