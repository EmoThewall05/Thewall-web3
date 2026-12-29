const hits = new Map<string, number[]>()
const WINDOW_MS = 60_000
const LIMIT = 40

export function readRateLimited(request: Request): boolean {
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
