import { NextRequest, NextResponse } from 'next/server'

const ALLOWED_ORIGINS = new Set([
  'https://thewall-web3.emothewall.online',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
])

export function middleware(request: NextRequest) {
  const origin = request.headers.get('origin') || ''
  const response = NextResponse.next()
  if (ALLOWED_ORIGINS.has(origin)) {
    response.headers.set('Access-Control-Allow-Origin', origin)
    response.headers.set('Vary', 'Origin')
    response.headers.set('Access-Control-Allow-Credentials', 'true')
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    response.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  }
  if (request.method === 'OPTIONS') {
    return new NextResponse(null, { status: 204, headers: response.headers })
  }
  return response
}

export const config = {
  matcher: '/:path*',
}
