import type { NextConfig } from 'next';

// The Nest API. Browser calls go to same-origin /api/v1/* and are proxied, so the
// httpOnly session cookie set by the API works here too (cookies ignore ports).
const API_URL = process.env.API_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@jackpot/shared'],
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${API_URL}/api/v1/:path*` }];
  },
};

export default nextConfig;
