import { createPublicKey, verify } from 'crypto'
import { verifyMessage } from 'ethers'
import { PublicKey } from '@solana/web3.js'

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

function decodeBase58(value: string): Buffer | null {
  if (!value) return null
  const bytes: number[] = [0]
  for (const char of value) {
    const digit = BASE58_ALPHABET.indexOf(char)
    if (digit < 0) return null
    let carry = digit
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58
      bytes[i] = carry & 0xff
      carry >>= 8
    }
    while (carry > 0) {
      bytes.push(carry & 0xff)
      carry >>= 8
    }
  }
  for (const char of value) {
    if (char !== '1') break
    bytes.push(0)
  }
  return Buffer.from(bytes.reverse())
}

export async function verifyWalletSignature(opts: {
  wallet: string
  message: string
  signature: unknown
}): Promise<boolean> {
  if (typeof opts.signature !== 'string' || !opts.signature.trim()) return false
  const signature = opts.signature.trim()

  if (opts.wallet.startsWith('0x')) {
    try {
      const recovered = verifyMessage(opts.message, signature)
      return recovered.toLowerCase() === opts.wallet.toLowerCase()
    } catch {
      return false
    }
  }

  try {
    const publicKey = new PublicKey(opts.wallet)
    const signatureBytes = signature.startsWith('0x')
      ? Buffer.from(signature.slice(2), 'hex')
      : decodeBase58(signature) || (Buffer.from(signature, 'base64').length === 64 ? Buffer.from(signature, 'base64') : null)
    if (!signatureBytes || signatureBytes.length !== 64) return false
    const key = createPublicKey({
      key: Buffer.concat([
        Buffer.from('302a300506032b6570032100', 'hex'),
        Buffer.from(publicKey.toBytes()),
      ]),
      format: 'der',
      type: 'spki',
    })
    return verify(null, Buffer.from(opts.message, 'utf8'), key, signatureBytes)
  } catch {
    return false
  }
}
