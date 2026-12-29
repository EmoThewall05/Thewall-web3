const AI_CHAT_MAX_BYTES = 32 * 1024

export function fitAiChatHistory<T>(
  history: T[],
  message: string,
  wallet: string,
): T[] | null {
  const next = [...history]
  while (true) {
    const bytes = new TextEncoder().encode(JSON.stringify({
      message,
      history: next,
      wallet_address: wallet,
    })).byteLength
    if (bytes <= AI_CHAT_MAX_BYTES) return next
    if (next.length === 0) return null
    next.shift()
  }
}
