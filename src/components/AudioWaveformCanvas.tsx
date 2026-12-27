'use client'

import React, { useEffect, useRef, useState } from 'react'
import { formatAudioTime } from '../utils/audioEngine'

interface AudioWaveformCanvasProps {
  peaks: number[]
  duration: number
  currentTime: number
  startSec: number
  endSec: number
  onChangeRange: (start: number, end: number) => void
  onSeek: (sec: number) => void
  onSeekCommit?: (sec: number) => void
}

export const AudioWaveformCanvas: React.FC<AudioWaveformCanvasProps> = ({
  peaks,
  duration,
  currentTime,
  startSec,
  endSec,
  onChangeRange,
  onSeek,
  onSeekCommit,
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [dragging, setDragging] = useState<'start' | 'end' | 'playhead' | null>(null)
  const lastScrubSecRef = useRef<number>(currentTime)

  const startPct = duration > 0 ? Math.max(0, Math.min(100, (startSec / duration) * 100)) : 0
  const endPct = duration > 0 ? Math.max(0, Math.min(100, (endSec / duration) * 100)) : 100
  const playheadPct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !peaks.length) return
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    const rect = canvas.getBoundingClientRect()
    const w = Math.max(300, Math.floor(rect.width))
    const h = Math.max(120, Math.floor(rect.height))
    canvas.width = Math.floor(w * dpr)
    canvas.height = Math.floor(h * dpr)

    const ctx = canvas.getContext('2d')!
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, w, h)

    const barCount = peaks.length
    const gap = 2
    const barW = Math.max(1.5, (w - gap * (barCount - 1)) / barCount)
    const midY = h / 2

    const sRatio = duration > 0 ? startSec / duration : 0
    const eRatio = duration > 0 ? endSec / duration : 1
    const pRatio = duration > 0 ? currentTime / duration : 0

    for (let i = 0; i < barCount; i++) {
      const ratio = i / barCount
      const amp = Math.max(0.06, peaks[i])
      const barH = amp * (h * 0.82)
      const x = i * (barW + gap)
      const y = midY - barH / 2
      const inSelection = ratio >= sRatio && ratio <= eRatio

      if (!inSelection) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.32)'
      } else if (ratio <= pRatio) {
        ctx.fillStyle = '#0ea5e9'
      } else {
        ctx.fillStyle = '#6366f1'
      }

      ctx.beginPath()
      ctx.roundRect(x, y, barW, barH, 2)
      ctx.fill()
    }
  }, [peaks, duration, currentTime, startSec, endSec])

  const clientXToSec = (clientX: number): number => {
    const el = containerRef.current
    if (!el || duration <= 0) return 0
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return 0
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return ratio * duration
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || duration <= 0) return
    const sec = clientXToSec(e.clientX)
    const minGap = Math.min(0.2, duration * 0.05)
    if (dragging === 'start') {
      onChangeRange(Math.max(0, Math.min(endSec - minGap, sec)), endSec)
    } else if (dragging === 'end') {
      onChangeRange(startSec, Math.min(duration, Math.max(startSec + minGap, sec)))
    } else if (dragging === 'playhead') {
      lastScrubSecRef.current = sec
      onSeek(sec)
    }
  }

  const handlePointerUp = () => {
    if (dragging === 'playhead') {
      onSeekCommit?.(lastScrubSecRef.current)
    }
    setDragging(null)
  }

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // ignore
    }
    const sec = clientXToSec(e.clientX)
    lastScrubSecRef.current = sec
    setDragging('playhead')
    onSeek(sec)
  }

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerDown={handleStagePointerDown}
        className="relative h-40 w-full cursor-pointer select-none overflow-hidden rounded-2xl border border-slate-200 bg-slate-950/[0.03] touch-none dark:border-slate-800 dark:bg-slate-950/80 sm:h-48"
      >
        {/* Dimmed outside-selection masks */}
        <div
          className="pointer-events-none absolute inset-y-0 left-0 bg-slate-900/15 dark:bg-slate-950/60"
          style={{ width: `${startPct}%` }}
        />
        <div
          className="pointer-events-none absolute inset-y-0 right-0 bg-slate-900/15 dark:bg-slate-950/60"
          style={{ width: `${Math.max(0, 100 - endPct)}%` }}
        />

        {/* Selected region tint */}
        <div
          className="pointer-events-none absolute inset-y-0 border-y-2 border-indigo-500/40 bg-indigo-500/[0.07]"
          style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
        />

        {/* Waveform canvas */}
        <canvas ref={canvasRef} className="h-full w-full" />

        {/* Live Draggable Playhead Needle */}
        <div
          onPointerDown={(e) => {
            e.stopPropagation()
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // ignore
            }
            lastScrubSecRef.current = currentTime
            setDragging('playhead')
          }}
          style={{ left: `${playheadPct}%` }}
          title="Drag playhead needle to scrub"
          className="absolute inset-y-0 z-30 -ml-2.5 flex w-5 cursor-grab items-center justify-center touch-none active:cursor-grabbing"
        >
          <div className="h-full w-0.5 bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.9)]" />
          <div className="absolute top-1/2 -translate-y-1/2 flex h-5 w-3 items-center justify-center rounded-full border border-white bg-sky-500 shadow-md dark:border-slate-950">
            <div className="h-2.5 w-0.5 rounded-full bg-white/90" />
          </div>
          <div
            className={`pointer-events-none absolute top-1.5 whitespace-nowrap rounded-md bg-sky-600 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white shadow-sm ${
              playheadPct > 84 ? 'right-3' : playheadPct < 16 ? 'left-3' : ''
            }`}
          >
            {formatAudioTime(currentTime)}
          </div>
        </div>

        {/* Start Trim Handle (IN + Live Timestamp) */}
        <div
          onPointerDown={(e) => {
            e.stopPropagation()
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // ignore
            }
            setDragging('start')
          }}
          style={{ left: `${startPct}%` }}
          title="Drag to set start (IN) point"
          className="absolute inset-y-0 z-20 -ml-2.5 flex w-5 cursor-ew-resize items-center justify-center touch-none"
        >
          <div className="h-full w-1 bg-indigo-600" />
          <div
            className={`absolute top-1.5 whitespace-nowrap rounded-md bg-indigo-600 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white shadow-sm ${
              startPct > 82 ? 'right-3' : 'left-3'
            }`}
          >
            IN {formatAudioTime(startSec)}
          </div>
        </div>

        {/* End Trim Handle (OUT + Live Timestamp) */}
        <div
          onPointerDown={(e) => {
            e.stopPropagation()
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // ignore
            }
            setDragging('end')
          }}
          style={{ left: `${endPct}%` }}
          title="Drag to set end (OUT) point"
          className="absolute inset-y-0 z-20 -ml-2.5 flex w-5 cursor-ew-resize items-center justify-center touch-none"
        >
          <div className="h-full w-1 bg-rose-600" />
          <div
            className={`absolute bottom-1.5 whitespace-nowrap rounded-md bg-rose-600 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white shadow-sm ${
              endPct < 18 ? 'left-3' : 'right-3'
            }`}
          >
            OUT {formatAudioTime(endSec)}
          </div>
        </div>
      </div>

      {/* Friendly Selection Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-3 font-mono">
          <span>
            Playhead: <strong className="text-sky-600 dark:text-sky-400">{formatAudioTime(currentTime)}</strong>
          </span>
          <span>
            Total: <strong className="text-slate-800 dark:text-slate-200">{formatAudioTime(duration)}</strong>
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono">
          <span className="rounded-lg bg-indigo-50 px-2 py-0.5 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            Start: {formatAudioTime(startSec)}
          </span>
          <span className="rounded-lg bg-rose-50 px-2 py-0.5 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
            End: {formatAudioTime(endSec)}
          </span>
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            ({formatAudioTime(Math.max(0, endSec - startSec))} selected)
          </span>
        </div>
      </div>
    </div>
  )
}
