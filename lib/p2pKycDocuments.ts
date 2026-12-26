export const P2P_KYC_BUCKET = 'p2p-kyc-documents'

export const P2P_KYC_MAX_BYTES = 5 * 1024 * 1024

export const P2P_KYC_SIGNED_READ_TTL_SECONDS = 120

export const P2P_KYC_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
] as const

export type P2pKycMimeType = (typeof P2P_KYC_ALLOWED_MIME_TYPES)[number]

export type P2pKycDocumentKind = 'id' | 'selfie'

const MIME_TO_EXT: Record<P2pKycMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
}

const EXT_TO_MIME: Record<string, P2pKycMimeType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
}

const ETH_ADDRESS = /^0x[a-fA-F0-9]{40}$/
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

export function isP2pKycDocumentKind(value: unknown): value is P2pKycDocumentKind {
  return value === 'id' || value === 'selfie'
}

export function normalizeWalletAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const wallet = value.trim()
  if (ETH_ADDRESS.test(wallet)) return wallet.toLowerCase()
  if (SOLANA_ADDRESS.test(wallet)) return wallet
  return null
}

export function isAllowedKycMimeType(value: unknown): value is P2pKycMimeType {
  return typeof value === 'string' && (P2P_KYC_ALLOWED_MIME_TYPES as readonly string[]).includes(value)
}

export function extensionForMime(mime: P2pKycMimeType): string {
  return MIME_TO_EXT[mime]
}

export function resolveKycMimeType(file: { type?: string; name?: string }): P2pKycMimeType | null {
  const declared = (file.type || '').toLowerCase().trim()
  if (isAllowedKycMimeType(declared)) return declared

  const ext = (file.name || '').split('.').pop()?.toLowerCase() || ''
  return EXT_TO_MIME[ext] || null
}

export function validateKycFileMeta(input: {
  mimeType: unknown
  fileSize: unknown
  fileName?: unknown
}): { mimeType: P2pKycMimeType; fileSize: number } | { error: string } {
  const mimeType = isAllowedKycMimeType(input.mimeType)
    ? input.mimeType
    : resolveKycMimeType({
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
  if (fileSize > P2P_KYC_MAX_BYTES) {
    return { error: 'Each KYC image must be 5 MB or smaller' }
  }

  return { mimeType, fileSize }
}

export function buildKycObjectPath(
  kind: P2pKycDocumentKind,
  walletAddress: string,
  mimeType: P2pKycMimeType,
  objectId: string
): string {
  return `${kind}/${walletAddress}/${objectId}.${extensionForMime(mimeType)}`
}

export function isSafeStoragePath(path: string): boolean {
  if (!path || path.length > 512) return false
  if (path.startsWith('/') || path.includes('\\') || path.includes('..')) return false
  if (path.split('/').some((segment) => segment.length === 0)) return false
  return /^[A-Za-z0-9/_\-.]+$/.test(path)
}

export function extractKycObjectPath(stored: unknown): string | null {
  if (typeof stored !== 'string') return null
  const value = stored.trim()
  if (!value) return null

  const markers = [
    `/storage/v1/object/public/${P2P_KYC_BUCKET}/`,
    `/storage/v1/object/sign/${P2P_KYC_BUCKET}/`,
    `/storage/v1/object/authenticated/${P2P_KYC_BUCKET}/`,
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

export function kycPathBelongsToWallet(path: string, walletAddress: string): boolean {
  if (!isSafeStoragePath(path)) return false

  const newPath = new RegExp(`^(id|selfie)/${escapeRegExp(walletAddress)}/[A-Za-z0-9._-]+$`)
  if (newPath.test(path)) return true

  // Legacy objects were stored as `${prefix}-${address}-${timestamp}.${ext}` at the bucket root.
  const walletNeedle = walletAddress.toLowerCase()
  return path.toLowerCase().includes(walletNeedle) && !path.includes('/')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function detectImageMimeFromBytes(bytes: Uint8Array): P2pKycMimeType | null {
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
