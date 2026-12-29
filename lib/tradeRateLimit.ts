const hits = new Map<string, number[]>()
const WINDOW_MS = 60_000
const LIMIT = 30

export function tradeRateLimited(request: Request): boolean {
  const realIp = request.headers.get('x-real-ip')?.trim()
  const ip = realIp || (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()
  const now = Date.now()
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS)
  if (recent.length >= LIMIT) {
    hits.set(ip, recent)
    return true
  }
  recent.push(now)
  hits.set(ip, recent)
  return false
}

export function clampSlippage(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return 0.5
  return Math.min(3, Math.max(0.1, parsed))
}

export function toBaseUnits(amount: string, decimals: number): string {
  const raw = amount.trim()
  if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error('Invalid amount')
  const [whole, fraction = ''] = raw.split('.')
  if (fraction.length > decimals) throw new Error('Invalid amount')
  let scale = BigInt(1)
  for (let i = 0; i < decimals; i++) scale *= BigInt(10)
  const units = BigInt(whole) * scale + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0')
  if (units <= BigInt(0)) throw new Error('Invalid amount')
  return units.toString()
}

export function fromBaseUnits(amount: string, decimals: number): string {
  const value = BigInt(amount)
  let base = BigInt(1)
  for (let i = 0; i < decimals; i++) base *= BigInt(10)
  const whole = value / base
  const fraction = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole.toString()
}
