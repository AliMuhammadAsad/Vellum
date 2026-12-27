import type { NextConfig } from 'next'

const CDN_IMGLY_JSDELIVR = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal-data@1.7.0/'
const CDN_IMGLY_UNPKG = 'https://unpkg.com/@imgly/background-removal-data@1.7.0/'
const CDN_TESSERACT_WORKER = 'https://cdn.jsdelivr.net/npm/tesseract.js@v7.0.0/'
const CDN_TESSERACT_CORE = 'https://cdn.jsdelivr.net/npm/tesseract.js-core@v7.0.0/'
const CDN_TESSERACT_DATA = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/'
const CDN_NOTO_FONTS = 'https://cdn.jsdelivr.net/gh/notofonts/'

const isDev = process.env.NODE_ENV !== 'production'
const devScriptExtras = isDev ? " 'unsafe-eval' https://va.vercel-scripts.com" : ''

const cspHeader = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${CDN_TESSERACT_WORKER} ${CDN_TESSERACT_CORE}${devScriptExtras}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  `worker-src 'self' blob: ${CDN_TESSERACT_WORKER} ${CDN_TESSERACT_CORE} ${CDN_IMGLY_JSDELIVR} ${CDN_IMGLY_UNPKG}`,
  `connect-src 'self' blob: data: ${CDN_IMGLY_JSDELIVR} ${CDN_IMGLY_UNPKG} ${CDN_TESSERACT_WORKER} ${CDN_TESSERACT_CORE} ${CDN_TESSERACT_DATA} ${CDN_NOTO_FONTS} https://tessdata.projectnaptha.com https://vitals.vercel-insights.com`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  images: {
    unoptimized: true,
  },
  turbopack: {},
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        ],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: cspHeader },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ]
  },
}

export default nextConfig
