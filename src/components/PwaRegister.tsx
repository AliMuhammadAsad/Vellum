'use client'

import { useEffect } from 'react'

export function PwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return

    // In development, unregister any stale SW & clear caches so next dev never serves stale chunks
    if (process.env.NODE_ENV !== 'production') {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {})
      if ('caches' in window) {
        caches
          .keys()
          .then((keys) =>
            Promise.all(keys.filter((k) => k.startsWith('vellum-')).map((k) => caches.delete(k))),
          )
          .catch(() => {})
      }
      return
    }

    const isSecure =
      window.location.protocol === 'https:' || window.location.hostname === 'localhost'
    if (!isSecure) return

    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore registration failures in restricted browser environments
    })
  }, [])

  return null
}
