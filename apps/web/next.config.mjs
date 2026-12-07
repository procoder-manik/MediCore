const api = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3001';

/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Same origin for the browser, so the session cookie is first party and no CORS is needed.
  rewrites: async () => [{ source: '/api/v1/:path*', destination: `${api}/api/v1/:path*` }],
  headers: async () => [{ source: '/:path*', headers: [
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'same-origin' },
  ] }],
};
