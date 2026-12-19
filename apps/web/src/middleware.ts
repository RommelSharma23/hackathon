import { NextResponse, type NextRequest } from 'next/server';
import { authMode, readSession, SESSION_COOKIE, sessionSecret } from '@/lib/session-token';

/**
 * Everything except the login page and the machine upload endpoint needs a valid session.
 * /api/inbox/upload has its own bearer secret and is called by scripts that cannot sign in.
 */
export async function middleware(req: NextRequest) {
  const mode = authMode();
  const { pathname } = req.nextUrl;
  if (mode === 'off') return NextResponse.next();
  if (pathname === '/login' || pathname === '/api/inbox/upload') return NextResponse.next();

  if (mode === 'on' && (await readSession(req.cookies.get(SESSION_COOKIE)?.value, sessionSecret()))) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = pathname === '/' || pathname === '/dashboard' ? '' : `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
