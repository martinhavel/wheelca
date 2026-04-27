import { NextResponse } from 'next/server';

// Server-side gate for /admin/* — if no auth cookie is present at all,
// redirect to /login before any admin code is shipped to the client.
// Real role check still happens server-side at /api/admin/* (requireAdmin),
// but this avoids flashing the admin UI to anonymous visitors.

export function middleware(request) {
  const token = request.cookies.get('wc_token');
  if (!token) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*'],
};
