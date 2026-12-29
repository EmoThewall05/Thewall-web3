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
    if (signature.length > 200) return false
    try {
      const recovered = verifyMessage(opts.message, signature)
      return recovered.toLowerCase() === opts.wallet.toLowerCase()
    } catch {
      return false
    }
  }

  if (signature.length > 130) return false

  try {
    const publicKey = new PublicKey(opts.wallet)
    let signatureBytes: Buffer | null = null
    if (/^0x[0-9a-fA-F]+$/.test(signature) && signature.length % 2 === 0) {
      signatureBytes = Buffer.from(signature.slice(2), 'hex')
    } else {
      const base64Bytes = Buffer.from(signature, 'base64')
      signatureBytes = base64Bytes.length === 64 ? base64Bytes : decodeBase58(signature)
    }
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
