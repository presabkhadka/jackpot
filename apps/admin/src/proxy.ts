import { NextResponse, type NextRequest } from 'next/server';

/**
 * Optimistic gate: no session cookie, no admin pages. The API checks the
 * session and the ADMIN role on every /admin request.
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has('jackpot_session')) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!login|api|_next|favicon.ico).*)'],
};
