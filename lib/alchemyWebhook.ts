import { createHmac, timingSafeEqual } from 'crypto'

if (typeof window !== 'undefined') {
  throw new Error('alchemyWebhook is server-only')
}

const MAX_BODY_BYTES = 256 * 1024
const MAX_ACTIVITIES = 50
const KNOWN_TYPES = new Set([
  'ADDRESS_ACTIVITY',
  'NFT_ACTIVITY',
  'MINED_TRANSACTION',
  'DROPPED_TRANSACTION',
  'GRAPHQL',
])

export type AlchemyWebhookPayload = {
  type: string
  event: Record<string, unknown>
  webhookId?: string
  id?: string
}

function signaturesMatch(expected: string, received: string): boolean {
  const left = Buffer.from(expected, 'utf8')
  const right = Buffer.from(received, 'utf8')
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

export function verifyAlchemyWebhookSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!secret || !signature) return false
  const digest = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')
  return signaturesMatch(digest, signature.trim())
}

export async function readVerifiedAlchemyWebhook(
  request: Request,
  secretEnv: 'ALCHEMY_WEBHOOK_SECRET' | 'BASE_WEBHOOK_SECRET' = 'ALCHEMY_WEBHOOK_SECRET',
): Promise<
  | { ok: true; payload: AlchemyWebhookPayload }
  | { ok: false; status: number; error: string }
> {
  const secret = process.env[secretEnv]?.trim()
  if (!secret) return { ok: false, status: 503, error: 'Webhook secret is not configured' }

  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Payload too large' }
  }

  const signature = request.headers.get('x-alchemy-signature')
  if (!verifyAlchemyWebhookSignature(rawBody, signature, secret)) {
    return { ok: false, status: 401, error: 'Invalid signature' }
  }

  let parsed: unknown
  try {
    parsed = rawBody ? JSON.parse(rawBody) : null
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON' }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: 'Invalid webhook payload' }
  }

  const body = parsed as Record<string, unknown>
  if (typeof body.type !== 'string' || !KNOWN_TYPES.has(body.type)) {
    return { ok: false, status: 400, error: 'Invalid webhook type' }
  }
  if (!body.event || typeof body.event !== 'object' || Array.isArray(body.event)) {
    return { ok: false, status: 400, error: 'Invalid webhook event' }
  }

  const event = body.event as Record<string, unknown>
  if (body.type === 'ADDRESS_ACTIVITY') {
    if (!Array.isArray(event.activity) || event.activity.length === 0 || event.activity.length > MAX_ACTIVITIES) {
      return { ok: false, status: 400, error: 'Invalid webhook activity' }
    }
    for (const item of event.activity) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return { ok: false, status: 400, error: 'Invalid webhook activity' }
      }
      const activity = item as Record<string, unknown>
      const hash = activity.hash || activity.txHash
      if (typeof hash !== 'string' || !hash.trim()) {
        return { ok: false, status: 400, error: 'Webhook activity is missing a transaction hash' }
      }
    }
  }

  return {
    ok: true,
    payload: {
      type: body.type,
      event,
      webhookId: typeof body.webhookId === 'string' ? body.webhookId : undefined,
      id: typeof body.id === 'string' ? body.id : undefined,
    },
  }
}

export function alchemyActivities(payload: AlchemyWebhookPayload): Record<string, unknown>[] {
  const activity = payload.event.activity
  return Array.isArray(activity) ? activity.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item)) : []
}
