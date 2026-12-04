import type { NextConfig } from 'next';

// The Nest API. Browser calls go to same-origin /api/v1/* and are proxied, so the
// httpOnly session cookie set by the API works here too (cookies ignore ports).
const API_URL = process.env.API_URL ?? 'http://localhost:4000';

// Security headers on every page. frame-ancestors / X-Frame-Options stop other sites from
// loading the app in a (hidden) frame and tricking players into clicking SPIN or BUY.
// HSTS only in production: browsers ignore it over plain http anyway.
const securityHeaders = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), usb=(), interest-cohort=()' },
  ...(process.env.NODE_ENV === 'production'
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@jackpot/shared'],
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${API_URL}/api/v1/:path*` }];
  },
};

export default nextConfig;
