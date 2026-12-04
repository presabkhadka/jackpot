import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE = 'jackpot_session';

/**
 * Optimistic gate only: no session cookie, no game screen. Real validation
 * happens in the API on every request (a stale cookie gets a 401, and the
 * client then clears it and shows /login).
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/'],
};
