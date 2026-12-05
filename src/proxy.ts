import { NextResponse, type NextRequest } from 'next/server';
import { LOCALE_COOKIE_NAME } from '@/i18n/locale';
import { SESSION_COOKIE_NAME } from '@/server/security/session';

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/admin') && pathname !== '/admin/login') {
    const hasSession = request.cookies.has(SESSION_COOKIE_NAME);
    if (!hasSession) {
      const loginUrl = new URL('/admin/login', request.url);
      loginUrl.searchParams.set('returnTo', pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  const res = NextResponse.next();
  if (!request.cookies.has(LOCALE_COOKIE_NAME)) {
    res.cookies.set(LOCALE_COOKIE_NAME, 'ko', {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|api/).*)'],
};
