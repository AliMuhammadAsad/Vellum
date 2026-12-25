const CACHE_NAME = 'vellum-shell-v3'
const PRECACHE_URLS = [
  '/',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/pdf.worker.min.mjs',
  '/manifest.webmanifest',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            fetch(url).then((res) => {
              if (res.ok && res.type === 'basic') {
                return cache.put(url, res)
              }
            }),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // Never cache Next.js RSC flight payloads or dev HMR streams
  if (url.searchParams.has('_rsc') || url.pathname.startsWith('/_next/webpack-hmr')) {
    return
  }

  // Network-first for HTML navigations so Vercel deploys update immediately
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone()
            event.waitUntil(
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put(req, copy))
                .catch(() => {}),
            )
          }
          return res
        })
        .catch(() =>
          caches
            .match(req)
            .then((cached) => cached || caches.match('/'))
            .then((fallback) => fallback || new Response('Offline', { status: 503 })),
        ),
    )
    return
  }

  // Only cache immutable hashed Next.js static assets and known public assets
  const isCacheableStatic =
    url.pathname.startsWith('/_next/static/') ||
    PRECACHE_URLS.includes(url.pathname)

  if (!isCacheableStatic) return

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone()
            event.waitUntil(
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put(req, copy))
                .catch(() => {}),
            )
          }
          return res
        })
        .catch(() => cached || new Response('Offline', { status: 503 }))
      return cached || network
    }),
  )
})
