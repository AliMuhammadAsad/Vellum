'use client'

import { useEffect } from 'react'

export function PwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
    const isSecure =
      window.location.protocol === 'https:' || window.location.hostname === 'localhost'
    if (!isSecure) return

    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore registration failures in restricted browser environments
    })
  }, [])

  return null
}
