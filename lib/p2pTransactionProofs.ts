export const P2P_TRANSACTION_PROOFS_BUCKET = 'p2p-transaction-proofs'

export const P2P_TRANSACTION_PROOF_MAX_BYTES = 5 * 1024 * 1024

export const P2P_TRANSACTION_PROOF_SIGNED_READ_TTL_SECONDS = 120

export const P2P_TRANSACTION_PROOF_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
] as const

export type P2pTransactionProofMimeType = (typeof P2P_TRANSACTION_PROOF_ALLOWED_MIME_TYPES)[number]

const MIME_TO_EXT: Record<P2pTransactionProofMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
}

const EXT_TO_MIME: Record<string, P2pTransactionProofMimeType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
}

const ETH_ADDRESS = /^0x[a-fA-F0-9]{40}$/
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function normalizeWalletAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const wallet = value.trim()
  if (ETH_ADDRESS.test(wallet)) return wallet.toLowerCase()
  if (SOLANA_ADDRESS.test(wallet)) return wallet
  return null
}

export function walletsMatch(left: unknown, right: unknown): boolean {
  const a = typeof left === 'string' ? left.trim() : ''
  const b = typeof right === 'string' ? right.trim() : ''
  if (!a || !b) return false

  const normalizedLeft = normalizeWalletAddress(a)
  const normalizedRight = normalizeWalletAddress(b)
  if (normalizedLeft && normalizedRight) return normalizedLeft === normalizedRight

  return a.toLowerCase() === b.toLowerCase()
}

export function isTransactionId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value.trim())
}

export function isAllowedProofMimeType(value: unknown): value is P2pTransactionProofMimeType {
  return typeof value === 'string' && (P2P_TRANSACTION_PROOF_ALLOWED_MIME_TYPES as readonly string[]).includes(value)
}

export function extensionForMime(mime: P2pTransactionProofMimeType): string {
  return MIME_TO_EXT[mime]
}

export function resolveProofMimeType(file: { type?: string; name?: string }): P2pTransactionProofMimeType | null {
  const declared = (file.type || '').toLowerCase().trim()
  if (isAllowedProofMimeType(declared)) return declared

  const ext = (file.name || '').split('.').pop()?.toLowerCase() || ''
  return EXT_TO_MIME[ext] || null
}

export function validateProofFileMeta(input: {
  mimeType: unknown
  fileSize: unknown
  fileName?: unknown
}): { mimeType: P2pTransactionProofMimeType; fileSize: number } | { error: string } {
  const mimeType = isAllowedProofMimeType(input.mimeType)
    ? input.mimeType
    : resolveProofMimeType({
        type: typeof input.mimeType === 'string' ? input.mimeType : '',
        name: typeof input.fileName === 'string' ? input.fileName : '',
      })

  if (!mimeType) {
    return { error: 'Only JPEG, PNG, WebP, HEIC, and HEIF images are allowed' }
  }

  const fileSize = typeof input.fileSize === 'number' ? input.fileSize : Number(input.fileSize)
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    return { error: 'File size is required' }
  }
  if (fileSize > P2P_TRANSACTION_PROOF_MAX_BYTES) {
    return { error: 'Each proof image must be 5 MB or smaller' }
  }

  return { mimeType, fileSize }
}

export function buildProofObjectPath(
  transactionId: string,
  walletAddress: string,
  mimeType: P2pTransactionProofMimeType,
  objectId: string
): string {
  return `${transactionId}/${walletAddress}/${objectId}.${extensionForMime(mimeType)}`
}

export function isSafeStoragePath(path: string): boolean {
  if (!path || path.length > 512) return false
  if (path.startsWith('/') || path.includes('\\') || path.includes('..')) return false
  if (path.split('/').some((segment) => segment.length === 0)) return false
  return /^[A-Za-z0-9/_\-.]+$/.test(path)
}

export function extractProofObjectPath(stored: unknown): string | null {
  if (typeof stored !== 'string') return null
  const value = stored.trim()
  if (!value) return null

  const markers = [
    `/storage/v1/object/public/${P2P_TRANSACTION_PROOFS_BUCKET}/`,
    `/storage/v1/object/sign/${P2P_TRANSACTION_PROOFS_BUCKET}/`,
    `/storage/v1/object/authenticated/${P2P_TRANSACTION_PROOFS_BUCKET}/`,
  ]

  for (const marker of markers) {
    const index = value.indexOf(marker)
    if (index >= 0) {
      const raw = value.slice(index + marker.length).split('?')[0]
      try {
        const decoded = decodeURIComponent(raw)
        return isSafeStoragePath(decoded) ? decoded : null
      } catch {
        return null
      }
    }
  }

  if (value.includes('://')) return null
  return isSafeStoragePath(value) ? value : null
}

export function proofPathBelongsToTransaction(
  path: string,
  transactionId: string,
  buyerWallet: string,
  sellerWallet: string
): boolean {
  if (!isSafeStoragePath(path) || !isTransactionId(transactionId)) return false

  const buyer = normalizeWalletAddress(buyerWallet) || buyerWallet.trim()
  const seller = normalizeWalletAddress(sellerWallet) || sellerWallet.trim()
  const newPath = new RegExp(
    `^${escapeRegExp(transactionId)}/(${escapeRegExp(buyer)}|${escapeRegExp(seller)})/[A-Za-z0-9._-]+$`,
    'i'
  )
  if (newPath.test(path)) return true

  // Legacy objects were stored as `${txId}-${address}-${timestamp}.${ext}` at the bucket root.
  // The signed-read route also requires the path to match a proof stored on this transaction.
  if (path.includes('/')) return false
  return path.toLowerCase().startsWith(`${transactionId.toLowerCase()}-`)
}

export function proofPathBelongsToWallet(
  path: string,
  transactionId: string,
  walletAddress: string
): boolean {
  if (!isSafeStoragePath(path) || !isTransactionId(transactionId)) return false

  const wallet = normalizeWalletAddress(walletAddress) || walletAddress.trim()
  const newPath = new RegExp(
    `^${escapeRegExp(transactionId)}/${escapeRegExp(wallet)}/[A-Za-z0-9._-]+$`,
    'i'
  )
  if (newPath.test(path)) return true

  if (path.includes('/')) return false
  const lower = path.toLowerCase()
  return lower.startsWith(`${transactionId.toLowerCase()}-`) && lower.includes(wallet.toLowerCase())
}

export function storedProofMatchesPath(stored: unknown, path: string): boolean {
  const extracted = extractProofObjectPath(stored)
  return Boolean(extracted && extracted === path)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function detectImageMimeFromBytes(bytes: Uint8Array): P2pTransactionProofMimeType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  if (bytes.length >= 12) {
    const brand = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7])
    if (brand === 'ftyp') {
      const major = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase()
      if (major === 'heic' || major === 'heix' || major === 'hevc' || major === 'hevx') {
        return 'image/heic'
      }
      if (major === 'mif1' || major === 'msf1' || major === 'heif') {
        return 'image/heif'
      }
    }
  }
  return null
}
