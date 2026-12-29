export async function getSolanaLatestBlockhash(): Promise<string> {
  const res = await fetch('/api/solana', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getLatestBlockhash',
      params: [{ commitment: 'confirmed' }],
    }),
  })
  const data = await res.json()
  const blockhash = data?.result?.value?.blockhash
  if (!res.ok || typeof blockhash !== 'string' || !blockhash) {
    throw new Error(data?.error?.message || 'Failed to fetch Solana blockhash')
  }
  return blockhash
}
