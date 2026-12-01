// Lokasi: src/proxy.ts
// Layer 1: Request Boundary Layer (Next.js 16+ Proxy Convention)

import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_ROUTES = ['/login', '/auth/callback'];

function markPrivate(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', 'private, no-store, max-age=0, must-revalidate');
  const vary = response.headers.get('Vary');
  response.headers.set('Vary', vary ? `${vary}, Cookie` : 'Cookie');
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. Pengamanan Endpoint Cron (PD-05): Wajib memiliki Bearer CRON_SECRET yang sah
  if (pathname.startsWith('/api/cron/')) {
    const authHeader = request.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;

    if (!cronSecret || cronSecret.length < 32 || authHeader !== `Bearer ${cronSecret}`) {
      return markPrivate(NextResponse.json(
        {
          success: false,
          error: 'UNAUTHORIZED_CRON_ACCESS',
          message: 'Token otorisasi Cron tidak valid atau tidak ditemukan.',
        },
        { status: 401 }
      ));
    }

    return markPrivate(NextResponse.next());
  }

  // 2. Pemeriksaan awal cookie session lokal.
  // Validasi authoritative dilakukan oleh requirePageAuth/requireActionAuth di server.
  const sessionCookieName = process.env.AUTH_COOKIE_NAME ?? 'fim_session';
  const hasSessionCookie = Boolean(request.cookies.get(sessionCookieName)?.value);
  const response = NextResponse.next({
    request,
  });

  const isPublicRoute = PUBLIC_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );

  // 3. Redirect pengguna yang belum terautentikasi ke /login
  if (!hasSessionCookie && !isPublicRoute) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    if (pathname !== '/') {
      loginUrl.searchParams.set('redirectTo', pathname);
    }
    return markPrivate(NextResponse.redirect(loginUrl));
  }

  // 4. Jangan memutuskan validitas session dari proxy; cookie bisa kedaluwarsa.
  // Server guard akan mengarahkan cookie invalid/nonaktif ke login.
  return markPrivate(response);
}

export const config = {
  matcher: [
    /*
     * Cocokkan seluruh request path kecuali file statis internal Next.js dan aset gambar:
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|mjs|map|txt|xml|json|webmanifest|woff|woff2|ttf|otf)$).*)',
  ],
};
