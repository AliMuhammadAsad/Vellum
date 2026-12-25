'use client'

import React, { useEffect, useRef, useState } from 'react'

interface SmoothColorPickerProps {
  value: string
  onChange: (hex: string) => void
  title?: string
  className?: string
}

const QUICK_COLORS = [
  '#0f172a',
  '#334155',
  '#64748b',
  '#ffffff',
  '#dc2626',
  '#ea580c',
  '#f59e0b',
  '#facc15',
  '#16a34a',
  '#0d9488',
  '#0284c7',
  '#1e64b4',
  '#2563eb',
  '#4f46e5',
  '#7c3aed',
  '#db2777',
]

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6)
  const r = parseInt(full.slice(0, 2), 16) / 255 || 0
  const g = parseInt(full.slice(2, 4), 16) / 255 || 0
  const b = parseInt(full.slice(4, 6), 16) / 255 || 0
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h = Math.round(h * 60)
    if (h < 0) h += 360
  }
  const s = max === 0 ? 0 : d / max
  return { h, s, v: max }
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  let r = 0
  let g = 0
  let b = 0
  if (h < 60) {
    r = c
    g = x
  } else if (h < 120) {
    r = x
    g = c
  } else if (h < 180) {
    g = c
    b = x
  } else if (h < 240) {
    g = x
    b = c
  } else if (h < 300) {
    r = x
    b = c
  } else {
    r = c
    b = x
  }
  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

/**
 * Custom zero-lag Apple-style Popover Color Picker.
 * Eliminates the ugly native double-rectangle swatch and OS color dialog lag.
 */
export const SmoothColorPicker: React.FC<SmoothColorPickerProps> = ({
  value,
  onChange,
  title = 'Pick color',
  className = 'h-8 w-8 rounded-lg',
}) => {
  const [open, setOpen] = useState(false)
  const [hsv, setHsv] = useState(() => hexToHsv(value))
  const [hexInput, setHexInput] = useState(value)
  const [prevProp, setPrevProp] = useState(value)
  const rootRef = useRef<HTMLDivElement>(null)
  const padRef = useRef<HTMLDivElement>(null)
  const draggingPadRef = useRef(false)
  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingHexRef = useRef(value)

  if (value !== prevProp) {
    setPrevProp(value)
    setHsv(hexToHsv(value))
    setHexInput(value)
  }

  useEffect(() => {
    if (!open) return
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onOutside)
    window.addEventListener('keydown', onEsc)
    return () => {
      window.removeEventListener('mousedown', onOutside)
      window.removeEventListener('keydown', onEsc)
    }
  }, [open])

  useEffect(() => {
    return () => {
      if (throttleRef.current) clearTimeout(throttleRef.current)
    }
  }, [])

  const emitColor = (hex: string, immediate = false) => {
    setHexInput(hex)
    pendingHexRef.current = hex
    if (immediate) {
      if (throttleRef.current) {
        clearTimeout(throttleRef.current)
        throttleRef.current = null
      }
      onChange(hex)
      return
    }
    if (!throttleRef.current) {
      throttleRef.current = setTimeout(() => {
        throttleRef.current = null
        onChange(pendingHexRef.current)
      }, 40)
    }
  }

  const updateFromPad = (clientX: number, clientY: number) => {
    if (!padRef.current) return
    const rect = padRef.current.getBoundingClientRect()
    const s = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    const v = Math.min(1, Math.max(0, 1 - (clientY - rect.top) / rect.height))
    const next = { ...hsv, s, v }
    setHsv(next)
    emitColor(hsvToHex(next.h, next.s, next.v))
  }

  const currentHex = hsvToHex(hsv.h, hsv.s, hsv.v)
  const pureHueHex = hsvToHex(hsv.h, 1, 1)

  const isFullWidth = className.includes('w-full')

  return (
    <div
      ref={rootRef}
      className={`relative inline-flex items-center ${isFullWidth ? 'w-full' : 'shrink-0'}`}
    >
      <button
        type="button"
        title={title}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((o) => !o)
        }}
        style={{ backgroundColor: currentHex }}
        className={`${className} relative block overflow-hidden border border-slate-300/90 shadow-2xs transition hover:scale-[1.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 dark:border-slate-600`}
      />

      {open && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute left-0 top-full z-50 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          {/* 2D Saturation / Brightness Drag Pad */}
          <div
            ref={padRef}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              draggingPadRef.current = true
              updateFromPad(e.clientX, e.clientY)
            }}
            onPointerMove={(e) => {
              if (draggingPadRef.current) updateFromPad(e.clientX, e.clientY)
            }}
            onPointerUp={() => {
              if (draggingPadRef.current) {
                draggingPadRef.current = false
                emitColor(hsvToHex(hsv.h, hsv.s, hsv.v), true)
              }
            }}
            style={{
              backgroundColor: pureHueHex,
              backgroundImage:
                'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
            }}
            className="relative h-32 w-full cursor-crosshair touch-none rounded-xl shadow-inner"
          >
            <span
              style={{
                left: `${hsv.s * 100}%`,
                top: `${(1 - hsv.v) * 100}%`,
                backgroundColor: currentHex,
              }}
              className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md ring-1 ring-black/30"
            />
          </div>

          {/* Smooth Hue Bar */}
          <div className="mt-3">
            <input
              type="range"
              min={0}
              max={359}
              value={hsv.h}
              onChange={(e) => {
                const h = Number(e.target.value)
                const next = { ...hsv, h }
                setHsv(next)
                emitColor(hsvToHex(next.h, next.s, next.v))
              }}
              onPointerUp={() => emitColor(hsvToHex(hsv.h, hsv.s, hsv.v), true)}
              style={{
                background:
                  'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)',
              }}
              className="h-2.5 w-full rounded-full"
            />
          </div>

          {/* Quick Swatches */}
          <div className="mt-3 grid grid-cols-8 gap-1.5">
            {QUICK_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setHsv(hexToHsv(c))
                  emitColor(c, true)
                }}
                style={{ backgroundColor: c }}
                className={`h-5 w-5 rounded-full border transition hover:scale-110 ${
                  currentHex.toLowerCase() === c.toLowerCase()
                    ? 'border-indigo-500 ring-2 ring-indigo-500/30'
                    : 'border-slate-300 dark:border-slate-600'
                }`}
              />
            ))}
          </div>

          {/* Hex Input */}
          <div className="mt-3 flex items-center gap-2">
            <span
              style={{ backgroundColor: currentHex }}
              className="h-7 w-7 shrink-0 rounded-lg border border-slate-200 dark:border-slate-700"
            />
            <input
              type="text"
              value={hexInput}
              onChange={(e) => {
                const v = e.target.value
                setHexInput(v)
                if (/^#[0-9a-fA-F]{6}$/.test(v)) {
                  setHsv(hexToHsv(v))
                  emitColor(v, true)
                }
              }}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  )
}
